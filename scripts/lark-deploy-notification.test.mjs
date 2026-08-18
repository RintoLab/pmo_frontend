import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildCard } from './lark-deploy-notification.mjs'

const startedAt = '2026-08-18T12:00:00.000Z'

beforeEach(() => {
  vi.stubEnv('DEPLOY_VERSION', '1.2.3')
  vi.stubEnv('GITHUB_REF_NAME', 'main')
  vi.stubEnv('GITHUB_SHA', 'abcdef1234567890abcdef1234567890abcdef12')
  vi.stubEnv('GITHUB_REPOSITORY', 'kenton/rinto_pmo_frontend')
  vi.stubEnv('GITHUB_SERVER_URL', 'https://gitea.example.com')
  vi.stubEnv('GITHUB_RUN_ID', '42')
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('buildCard', () => {
  it('builds the requested deployment-start card format', () => {
    const card = buildCard({ phase: 'start', startedAt })

    expect(card).toEqual({
      config: { wide_screen_mode: true, update_multi: true },
      header: {
        template: 'blue',
        title: { tag: 'plain_text', content: 'Rinto PMO · 前端 · 🟡 部署中' },
      },
      elements: [
        {
          tag: 'div',
          fields: [
            {
              is_short: true,
              text: { tag: 'lark_md', content: '**状态：** 🟡 部署中' },
            },
            {
              is_short: true,
              text: { tag: 'lark_md', content: '**版本：** 1.2.3' },
            },
            {
              is_short: true,
              text: { tag: 'lark_md', content: '**Ref：** main' },
            },
            {
              is_short: true,
              text: { tag: 'lark_md', content: '**Commit：** abcdef123456' },
            },
          ],
        },
        {
          tag: 'div',
          text: { tag: 'lark_md', content: '**说明：** 生产部署任务已开始' },
        },
        {
          tag: 'action',
          actions: [
            {
              tag: 'button',
              type: 'primary',
              text: { tag: 'plain_text', content: '查看 Gitea 运行' },
              url: 'https://gitea.example.com/kenton/rinto_pmo_frontend/actions/runs/42',
            },
          ],
        },
      ],
    })
  })

  it('builds a green success card with duration in the reason', () => {
    const card = buildCard({
      phase: 'end',
      status: 'success',
      startedAt,
      finishedAt: new Date('2026-08-18T12:02:05.000Z'),
    })

    expect(card.header).toEqual({
      template: 'green',
      title: { tag: 'plain_text', content: 'Rinto PMO · 前端 · ✅ 部署成功' },
    })
    expect(card.elements[0].fields[0].text.content).toBe('**状态：** ✅ 部署成功')
    expect(card.elements[1].text.content).toBe('**说明：** 生产部署任务已完成，耗时 2 分 5 秒')
    expect(card.elements[2].actions[0].type).toBe('primary')
  })

  it('builds a red failure card in the same layout', () => {
    const card = buildCard({ phase: 'end', status: 'failure', startedAt })

    expect(card.header).toEqual({
      template: 'red',
      title: { tag: 'plain_text', content: 'Rinto PMO · 前端 · ❌ 部署失败' },
    })
    expect(card.elements[0].fields).toHaveLength(4)
    expect(card.elements[1].text.content).toContain('**说明：** 生产部署任务执行失败')
    expect(card.elements[2].actions[0].text.content).toBe('查看 Gitea 运行')
  })
})
