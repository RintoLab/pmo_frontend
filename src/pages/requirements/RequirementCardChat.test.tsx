import { afterEach, describe, expect, it, vi } from 'vitest'
import { isValidElement, useEffect, useRef, useState, type ReactNode } from 'react'
import { RequirementCard } from './RequirementCard'
import { RequirementWorkflow } from './RequirementWorkflow'
import { Modal } from '@/components/ui/modal'

const { openConversation, close, setState, flashError } = vi.hoisted(() => ({
  openConversation: vi.fn(), close: vi.fn(), setState: vi.fn(), flashError: vi.fn(),
}))
vi.mock('react', async (original) => ({
  ...await original<typeof import('react')>(),
  useState: vi.fn((initial: unknown) => [initial, setState]),
  useRef: vi.fn((initial: unknown) => ({ current: initial })),
  useEffect: vi.fn(),
}))
vi.mock('@/components/ui/flashContext', () => ({ useFlash: () => ({ success: vi.fn(), error: flashError }) }))
vi.mock('@/hooks/RequirementCardsContext', () => ({
  useRequirementCards: () => ({ prioritization: { entries: [] }, close }),
}))
vi.mock('@/hooks/ConversationLauncherContext', () => ({ useConversationLauncher: () => openConversation, useConversationOpen: () => false }))
vi.mock('@/i18n/context', () => ({ useI18n: () => ({ t: (key: string) => key, locale: 'zh-CN' }) }))
vi.mock('@/hooks/useAsync', () => ({
  useAsync: () => ({ data: {
    project: { status: 'active' },
    requirement: { id: 'req-123', title: 'Example', status: 'waiting_analysis', tracking: { kind: 'leaf' } },
  } }),
}))

afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks() })

function findWorkflow(node: ReactNode): ((prompt: string, focusKey?: string) => void) | undefined {
  if (Array.isArray(node)) {
    for (const child of node) {
      const handler = findWorkflow(child)
      if (handler) return handler
    }
  }
  if (!isValidElement<{ children?: ReactNode, onLaunch?: (prompt: string, focusKey?: string) => void }>(node)) return
  if (node.type === RequirementWorkflow) return node.props.onLaunch
  return findWorkflow(node.props.children)
}

describe('RequirementCard workflow chat', () => {
  it('restores modal mode when an open chat is closed', () => {
    vi.mocked(useState).mockReturnValueOnce([false, setState]).mockReturnValueOnce([true, setState])
    RequirementCard({ target: { slug: 'project', id: 'req-123' } })
    const chatRef = vi.mocked(useRef).mock.results[0]!.value as { current: boolean }
    chatRef.current = true
    const closeEffect = vi.mocked(useEffect).mock.calls[0]![0]
    closeEffect()
    expect(setState).toHaveBeenCalledWith(false)
    expect(chatRef.current).toBe(false)
    expect(vi.mocked(useRef).mock.results[2]!.value.current).toBe(true)
    expect(close).not.toHaveBeenCalled()
  })

  it.each(['available', 'disabled', 'removed'] as const)('restores focus to the remounted launcher, or the card when %s', (state) => {
    const tree = RequirementCard({ target: { slug: 'project', id: 'req-123' } })
    const modal = tree.props.children[0]
    vi.mocked(useRef).mock.results[1]!.value.current = 'spec'
    vi.mocked(useRef).mock.results[2]!.value.current = true
    const launcher = { dataset: { chatLaunch: 'spec' }, disabled: state === 'disabled', focus: vi.fn() }
    class Content {
      focus = vi.fn()
      querySelectorAll = vi.fn(() => state === 'removed' ? [] : [launcher])
    }
    vi.stubGlobal('HTMLElement', Content)
    const content = new Content()
    const preventDefault = vi.fn()
    modal.props.onOpenAutoFocus({ target: content, preventDefault })
    expect(preventDefault).toHaveBeenCalledOnce()
    expect(state === 'available' ? launcher.focus : content.focus).toHaveBeenCalledWith({ preventScroll: true })
    expect(vi.mocked(useRef).mock.results[2]!.value.current).toBe(false)
  })

  it.each([true, false])('keeps the card open when the launcher returns %s', async (opened) => {
    openConversation.mockResolvedValueOnce(opened)
    const handler = findWorkflow(RequirementCard({ target: { slug: 'project', id: 'req-123' } }))
    expect(handler).toBeTypeOf('function')
    handler!('Generate specification', 'spec')
    expect(vi.mocked(useRef).mock.results[1]!.value.current).toBe('spec')
    setState.mockClear()
    await vi.waitFor(() => expect(setState).toHaveBeenCalledWith(false))
    expect(openConversation).toHaveBeenCalledWith(expect.objectContaining({ id: 'req-123' }),
      'Requirement ID: req-123\n\nGenerate specification')
    expect(close).not.toHaveBeenCalled()
    expect(setState.mock.calls.some(([value]) => value === true)).toBe(opened)
  })

  it('keeps the card open and reports launch failures', async () => {
    openConversation.mockRejectedValueOnce(new Error('Unavailable'))
    findWorkflow(RequirementCard({ target: { slug: 'project', id: 'req-123' } }))!('Generate plan')
    await vi.waitFor(() => expect(flashError).toHaveBeenCalledExactlyOnceWith('common.unknownError'))
    expect(close).not.toHaveBeenCalled()
  })

  it('only releases the modal focus trap in alongside-chat mode', () => {
    for (const alongsideChat of [false, true]) {
      const modal = Modal({ open: true, title: 'Requirement', children: null, onClose: close, alongsideChat })
      expect(modal.props.modal).toBe(!alongsideChat)
      const content = modal.props.children
      const preventDefault = vi.fn()
      content.props.onInteractOutside?.({ preventDefault })
      expect(preventDefault).toHaveBeenCalledTimes(alongsideChat ? 1 : 0)
    }
  })
})
