import { afterEach, describe, expect, it, vi } from 'vitest'
import { isValidElement, type ReactNode } from 'react'
import { RequirementCard } from './RequirementCard'

const { success, error } = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock('react', async (original) => ({
  ...await original<typeof import('react')>(),
  useState: (initial: unknown) => [initial, vi.fn()],
  useRef: () => ({ current: null }),
  useEffect: vi.fn(),
}))
vi.mock('@/components/ui/flashContext', () => ({ useFlash: () => ({ success, error }) }))
vi.mock('@/hooks/RequirementCardsContext', () => ({
  useRequirementCards: () => ({ prioritization: { entries: [] } }),
}))
vi.mock('@/hooks/ConversationLauncherContext', () => ({ useConversationLauncher: () => null, useConversationOpen: () => false }))
vi.mock('@/i18n/context', () => ({ useI18n: () => ({ t: (key: string) => key, locale: 'zh-CN' }) }))
vi.mock('@/hooks/useAsync', () => ({
  useAsync: () => ({ data: {
    project: { status: 'active' },
    requirement: { id: 'req-123', title: 'Example', status: 'draft' },
  } }),
}))

function findCopyHandler(node: ReactNode): (() => Promise<void>) | undefined {
  if (Array.isArray(node)) {
    for (const child of node) {
      const handler = findCopyHandler(child)
      if (handler) return handler
    }
  }
  if (!isValidElement<{ title?: ReactNode, children?: ReactNode, onClick?: () => Promise<void> }>(node)) return
  if (node.type === 'button' && node.props.title === 'requirements.copyLink') return node.props.onClick
  return findCopyHandler(node.props.title) || findCopyHandler(node.props.children)
}

afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks() })

describe('RequirementCard title copy', () => {
  it.each([false, true])('handles clipboard failure=%s', async (fails) => {
    const writeText = fails ? vi.fn().mockRejectedValue(new Error('Denied')) : vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    const handler = findCopyHandler(RequirementCard({ target: { slug: 'project', id: 'req-123' } }))
    expect(handler).toBeTypeOf('function')
    await handler!()
    expect(writeText).toHaveBeenCalledWith('rinto://requirement/req-123')
    expect(fails ? error : success).toHaveBeenCalledWith(fails ? 'requirements.copyLinkFailed' : 'requirements.linkCopied')
    expect(fails ? success : error).not.toHaveBeenCalled()
  })
})
