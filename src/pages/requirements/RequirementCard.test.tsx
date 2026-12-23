import { describe, expect, it, vi } from 'vitest'
import { isValidElement, type ReactNode } from 'react'
import { ReferenceCopyMenu } from '@/components/ReferenceCopyMenu'
import { RequirementCard } from './RequirementCard'

const { success, error } = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock('react', async (original) => ({
  ...await original<typeof import('react')>(),
  useState: (initial: unknown) => [initial, vi.fn()],
  useRef: () => ({ current: null }),
  useEffect: vi.fn(),
  useLayoutEffect: vi.fn(),
  useCallback: (fn: unknown) => fn,
  useContext: () => null,
}))
vi.mock('@/components/ui/flashContext', () => ({ useFlash: () => ({ success, error }) }))
vi.mock('@/hooks/RequirementCardsContext', () => ({
  useRequirementCards: () => ({ prioritization: { entries: [] } }),
}))
vi.mock('@/hooks/ConversationLauncherContext', () => ({ useConversationLauncher: () => null, useConversationOpen: () => false }))
vi.mock('@/i18n/context', () => ({ useI18n: () => ({ t: (key: string) => key, locale: 'zh-CN' }) }))
vi.mock('@/hooks/useAsync', () => ({
  useAsync: () => ({ data: {
    requirement: { id: 'req-123', title: 'Example', status: 'backlog', tracking: { kind: 'leaf' } },
  } }),
}))

function findCopyMenu(node: ReactNode): unknown {
  if (Array.isArray(node)) return node.map(findCopyMenu).find(Boolean)
  if (!isValidElement<{ headerActions?: ReactNode; children?: ReactNode }>(node)) return
  if (node.type === ReferenceCopyMenu) return node.props
  return findCopyMenu(node.props.headerActions) || findCopyMenu(node.props.children)
}

describe('RequirementCard link copy', () => {
  it('passes the canonical resource identity to the copy menu', () => {
    expect(findCopyMenu(RequirementCard({ target: { id: 'req-123' } })))
      .toEqual({ type: 'requirement', id: 'req-123' })
  })
})
