#!/usr/bin/env node

import { appendFile, readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { parseEnv } from 'node:util'

const NAMESPACE_NAME = 'HOME'
const GROUP = 'PMO_FE'
const STATE_DATA_ID = '.deployment'
const REQUEST_TIMEOUT_MS = 15_000

function requiredEnv(name) {
  const value = process.env[name]?.trim()
  if (!value) {
    throw new Error(`Missing Gitea Actions configuration: ${name}`)
  }
  return value
}

export function classifyTrigger(eventName, ref) {
  if (eventName === 'workflow_dispatch') return 'manual'
  if (eventName === 'push' && ref.startsWith('refs/tags/')) return 'tag'
  if (eventName === 'push' && ref === 'refs/heads/main') return 'main'
  throw new Error(`Unsupported deployment trigger: event=${eventName}, ref=${ref}`)
}

async function fetchWithTimeout(input, init = {}) {
  return fetch(input, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
}

export function decideDeployment({ trigger, localVersion, localCommit, remoteVersion, remoteCommit }) {
  const versionSame = localVersion === remoteVersion
  const commitSame = localCommit.toLowerCase() === remoteCommit?.toLowerCase()

  if (trigger === 'manual') {
    return { shouldDeploy: true, reason: 'manual deployment always forces a release' }
  }
  if (trigger === 'main') {
    return versionSame
      ? { shouldDeploy: false, reason: `version ${localVersion} is already deployed` }
      : { shouldDeploy: true, reason: `version changed from ${remoteVersion || '(none)'} to ${localVersion}` }
  }
  if (trigger === 'tag') {
    return versionSame && commitSame
      ? { shouldDeploy: false, reason: `version ${localVersion} and commit ${localCommit} are already deployed` }
      : {
          shouldDeploy: true,
          reason: versionSame
            ? `tag forces deployment because commit changed from ${remoteCommit || '(none)'} to ${localCommit}`
            : `tag forces deployment because version changed from ${remoteVersion || '(none)'} to ${localVersion}`,
        }
  }
  throw new Error(`Unsupported deployment trigger: ${trigger}`)
}

export function validateVersionConsistency(version, packageVersion) {
  if (!/^[0-9A-Za-z][0-9A-Za-z._+-]*$/.test(version)) {
    throw new Error('VERSION must contain one non-empty version identifier without whitespace')
  }
  if (version !== packageVersion) {
    throw new Error(`VERSION (${version}) must match package.json version (${packageVersion})`)
  }
  return version
}

async function readLocalVersion() {
  const [versionFile, packageFile] = await Promise.all([
    readFile('VERSION', 'utf8'),
    readFile('package.json', 'utf8'),
  ])
  const packageVersion = JSON.parse(packageFile).version
  return validateVersionConsistency(versionFile.trim(), packageVersion)
}

function localCommit() {
  const commit = requiredEnv('DEPLOY_COMMIT')
  if (!/^[0-9a-f]{40,64}$/i.test(commit)) {
    throw new Error('DEPLOY_COMMIT must be a full Git commit SHA')
  }
  return commit.toLowerCase()
}

function apiBaseUrl() {
  const serverUrl = requiredEnv('NACOS_URL').replace(/\/+$/, '')
  return serverUrl.endsWith('/nacos') ? serverUrl : `${serverUrl}/nacos`
}

async function authenticate(baseUrl) {
  const response = await fetchWithTimeout(`${baseUrl}/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      username: requiredEnv('NACOS_USER'),
      password: requiredEnv('NACOS_PASS'),
    }),
  })
  if (!response.ok) {
    throw new Error(`R-Nacos login failed with HTTP ${response.status}`)
  }

  const result = await response.json()
  if (typeof result.accessToken !== 'string' || !result.accessToken) {
    throw new Error('R-Nacos login response does not contain accessToken')
  }
  return result.accessToken
}

async function resolveNamespaceId(baseUrl, accessToken) {
  const configured = process.env.NACOS_NAMESPACE?.trim()
  if (configured) return configured

  const url = new URL(`${baseUrl}/v1/console/namespaces`)
  url.searchParams.set('accessToken', accessToken)
  const response = await fetchWithTimeout(url)
  if (!response.ok) {
    throw new Error(`Unable to list R-Nacos namespaces: HTTP ${response.status}`)
  }

  const result = await response.json()
  const namespaces = Array.isArray(result.data) ? result.data : []
  const namespace = namespaces.find(
    (item) => item?.namespaceShowName === NAMESPACE_NAME || item?.namespace === NAMESPACE_NAME,
  )
  if (typeof namespace?.namespace !== 'string') {
    const available = namespaces
      .map((item) => `${item?.namespaceShowName ?? '?'} (${item?.namespace ?? '?'})`)
      .join(', ')
    throw new Error(
      `R-Nacos namespace ${NAMESPACE_NAME} was not found. Available namespaces: ${available || '(none)'}`,
    )
  }
  return namespace.namespace
}

function configUrl(baseUrl, accessToken, namespaceId) {
  const url = new URL(`${baseUrl}/v1/cs/configs`)
  url.searchParams.set('tenant', namespaceId)
  url.searchParams.set('dataId', STATE_DATA_ID)
  url.searchParams.set('group', GROUP)
  url.searchParams.set('accessToken', accessToken)
  return url
}

async function readRemoteState(baseUrl, accessToken, namespaceId) {
  const response = await fetchWithTimeout(configUrl(baseUrl, accessToken, namespaceId))
  const content = await response.text()
  if (response.status === 404) return { version: '', commit: '' }
  if (!response.ok) {
    throw new Error(
      `Unable to read R-Nacos deployment state ${NAMESPACE_NAME} (${namespaceId})/${GROUP}/${STATE_DATA_ID}: ` +
        `HTTP ${response.status}: ${content.slice(0, 200)}`,
    )
  }

  const state = parseEnv(content)
  return {
    version: state.VERSION?.trim() || '',
    commit: state.COMMIT?.trim() || '',
  }
}

async function publishRemoteState(baseUrl, accessToken, namespaceId, state) {
  const content = [
    `VERSION=${state.version}`,
    `COMMIT=${state.commit}`,
    `TRIGGER=${state.trigger}`,
    `UPDATED_AT=${new Date().toISOString()}`,
    '',
  ].join('\n')
  const response = await fetchWithTimeout(configUrl(baseUrl, accessToken, namespaceId), {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      tenant: namespaceId,
      dataId: STATE_DATA_ID,
      group: GROUP,
      content,
      type: 'properties',
    }),
  })
  const result = await response.text()
  if (!response.ok || result.trim() !== 'true') {
    throw new Error(
      `Unable to update R-Nacos deployment state ${NAMESPACE_NAME} (${namespaceId})/${GROUP}/${STATE_DATA_ID}: ` +
        `HTTP ${response.status}: ${result.slice(0, 200)}`,
    )
  }
}

async function connect() {
  const baseUrl = apiBaseUrl()
  const accessToken = await authenticate(baseUrl)
  const namespaceId = await resolveNamespaceId(baseUrl, accessToken)
  return { baseUrl, accessToken, namespaceId }
}

async function writeOutputs(outputs) {
  const outputFile = requiredEnv('GITHUB_OUTPUT')
  await appendFile(
    outputFile,
    Object.entries(outputs)
      .map(([name, value]) => `${name}=${value}\n`)
      .join(''),
  )
}

async function check() {
  const version = await readLocalVersion()
  const commit = localCommit()
  const trigger = classifyTrigger(requiredEnv('GITHUB_EVENT_NAME'), requiredEnv('GITHUB_REF'))

  let remoteState = { version: '', commit: '' }
  if (trigger !== 'manual') {
    const connection = await connect()
    remoteState = await readRemoteState(
      connection.baseUrl,
      connection.accessToken,
      connection.namespaceId,
    )
  }

  const decision = decideDeployment({
    trigger,
    localVersion: version,
    localCommit: commit,
    remoteVersion: remoteState.version,
    remoteCommit: remoteState.commit,
  })
  await writeOutputs({
    should_deploy: String(decision.shouldDeploy),
    trigger,
    version,
    commit,
  })
  console.log(`${decision.shouldDeploy ? 'Deploy' : 'Skip deployment'}: ${decision.reason}`)
}

async function record() {
  const version = await readLocalVersion()
  const commit = localCommit()
  const trigger = classifyTrigger(requiredEnv('GITHUB_EVENT_NAME'), requiredEnv('GITHUB_REF'))
  const connection = await connect()
  await publishRemoteState(connection.baseUrl, connection.accessToken, connection.namespaceId, {
    version,
    commit,
    trigger,
  })
  console.log(
    `Recorded deployed version ${version} (${commit}) in R-Nacos ` +
      `${NAMESPACE_NAME} (${connection.namespaceId})/${GROUP}/${STATE_DATA_ID}`,
  )
}

async function main() {
  const command = process.argv[2]
  if (command === 'check') return check()
  if (command === 'record') return record()
  throw new Error('Usage: node scripts/r-nacos-deployment.mjs <check|record>')
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href
if (isMain) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  })
}
