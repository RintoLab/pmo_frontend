#!/usr/bin/env node

import { appendFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

const FEISHU_API_BASE_URL = 'https://open.feishu.cn/open-apis'
const REQUEST_TIMEOUT_MS = 15_000

function requiredEnv(name) {
  const value = process.env[name]?.trim()
  if (!value) {
    throw new Error(`Missing Gitea Actions configuration: ${name}`)
  }
  return value
}

function normalizeStatus(value) {
  switch (value?.trim().toLowerCase()) {
    case 'success':
      return { label: '部署成功', icon: '✅', template: 'green' }
    case 'failure':
      return { label: '部署失败', icon: '❌', template: 'red' }
    case 'cancelled':
      return { label: '部署已取消', icon: '⚪', template: 'grey' }
    default:
      return { label: '部署结果未知', icon: '⚠️', template: 'orange' }
  }
}

function formatDuration(startedAt, finishedAt = new Date()) {
  const started = Date.parse(startedAt)
  if (!Number.isFinite(started)) return '未知'

  const seconds = Math.max(0, Math.round((finishedAt.getTime() - started) / 1000))
  const minutes = Math.floor(seconds / 60)
  const remainder = seconds % 60
  return minutes > 0 ? `${minutes} 分 ${remainder} 秒` : `${remainder} 秒`
}

function runUrl() {
  const serverUrl = process.env.GITHUB_SERVER_URL?.trim().replace(/\/+$/, '')
  const repository = process.env.GITHUB_REPOSITORY?.trim()
  const runId = process.env.GITHUB_RUN_ID?.trim()
  if (!serverUrl || !repository || !runId) return undefined
  return `${serverUrl}/${repository}/actions/runs/${runId}`
}

function markdownDetails(lines) {
  return lines
    .filter(([, value]) => value)
    .map(([label, value]) => `**${label}：** ${value}`)
    .join('\n')
}

export function buildCard({ phase, status, startedAt, finishedAt = new Date() }) {
  const repository = process.env.GITHUB_REPOSITORY?.trim() || 'rinto_pmo_frontend'
  const branch = process.env.GITHUB_REF_NAME?.trim() || process.env.GITHUB_REF?.trim() || 'main'
  const actor = process.env.GITHUB_ACTOR?.trim()
  const commit = process.env.GITHUB_SHA?.trim()?.slice(0, 12)
  const releaseId = process.env.RELEASE_ID?.trim()
  const details = [
    ['仓库', repository],
    ['分支', branch],
    ['提交', commit],
    ['触发人', actor],
  ]

  let title
  let template
  let summary
  if (phase === 'start') {
    title = '🚀 Rinto PMO 前端开始部署'
    template = 'blue'
    summary = '**状态：** 🟡 部署中'
  } else {
    const result = normalizeStatus(status)
    title = `${result.icon} Rinto PMO 前端${result.label}`
    template = result.template
    summary = markdownDetails([
      ['状态', `${result.icon} ${result.label}`],
      ['耗时', formatDuration(startedAt, finishedAt)],
      ['发布版本', releaseId],
    ])
  }

  const elements = [
    {
      tag: 'div',
      text: {
        tag: 'lark_md',
        content: `${summary}\n${markdownDetails(details)}`,
      },
    },
  ]
  const url = runUrl()
  if (url) {
    elements.push({
      tag: 'action',
      actions: [
        {
          tag: 'button',
          text: { tag: 'plain_text', content: '查看部署详情' },
          type: phase === 'end' && status === 'failure' ? 'danger' : 'primary',
          url,
        },
      ],
    })
  }

  return {
    config: { wide_screen_mode: true, update_multi: true },
    header: {
      template,
      title: { tag: 'plain_text', content: title },
    },
    elements,
  }
}

async function requestJson(url, options) {
  const response = await fetch(url, {
    ...options,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...options.headers },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })
  const responseText = await response.text()
  let result
  try {
    result = JSON.parse(responseText)
  } catch {
    throw new Error(`Feishu API returned HTTP ${response.status} with a non-JSON response`)
  }
  if (!response.ok || result.code !== 0) {
    throw new Error(`Feishu API request failed: HTTP ${response.status}, code ${result.code}, ${result.msg}`)
  }
  return result
}

async function getTenantAccessToken() {
  const result = await requestJson(`${FEISHU_API_BASE_URL}/auth/v3/tenant_access_token/internal`, {
    method: 'POST',
    body: JSON.stringify({
      app_id: requiredEnv('LARK_APP_ID'),
      app_secret: requiredEnv('LARK_APP_SECRET'),
    }),
  })
  if (typeof result.tenant_access_token !== 'string' || !result.tenant_access_token) {
    throw new Error('Feishu token response does not contain tenant_access_token')
  }
  return result.tenant_access_token
}

async function sendStartCard(token, startedAt) {
  const receiveId = requiredEnv('LARK_CHAT_ID')
  const result = await requestJson(
    `${FEISHU_API_BASE_URL}/im/v1/messages?receive_id_type=chat_id`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        receive_id: receiveId,
        msg_type: 'interactive',
        content: JSON.stringify(buildCard({ phase: 'start', startedAt })),
      }),
    },
  )
  const messageId = result.data?.message_id
  if (typeof messageId !== 'string' || !messageId) {
    throw new Error('Feishu send-message response does not contain message_id')
  }
  return messageId
}

async function updateResultCard(token) {
  const messageId = requiredEnv('LARK_MESSAGE_ID')
  const startedAt = requiredEnv('LARK_DEPLOY_STARTED_AT')
  const status = process.env.DEPLOY_JOB_STATUS?.trim().toLowerCase() || 'unknown'
  await requestJson(`${FEISHU_API_BASE_URL}/im/v1/messages/${encodeURIComponent(messageId)}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      content: JSON.stringify(buildCard({ phase: 'end', status, startedAt })),
    }),
  })
  return status
}

async function main() {
  const phase = process.argv[2]
  if (phase !== 'start' && phase !== 'end') {
    throw new Error('Usage: node scripts/lark-deploy-notification.mjs <start|end>')
  }

  const token = await getTenantAccessToken()
  if (phase === 'start') {
    const startedAt = new Date().toISOString()
    const messageId = await sendStartCard(token, startedAt)
    const githubEnv = requiredEnv('GITHUB_ENV')
    await appendFile(
      githubEnv,
      `LARK_MESSAGE_ID=${messageId}\nLARK_DEPLOY_STARTED_AT=${startedAt}\n`,
      { encoding: 'utf8' },
    )
    console.log(`Feishu deployment card sent: ${messageId}`)
    return
  }

  const status = await updateResultCard(token)
  console.log(`Feishu deployment card updated: ${status}`)
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href
if (isMain) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  })
}
