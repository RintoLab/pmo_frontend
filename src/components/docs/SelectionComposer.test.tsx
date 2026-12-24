import { isValidElement, type ReactElement, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { translate } from '@/i18n'

type HookState = {
  values: unknown[]
  cursor: number
  effects: Array<() => void>
}

const hooks: HookState = { values: [], cursor: 0, effects: [] }

function resetHooks() {
  hooks.values = []
  hooks.cursor = 0
  hooks.effects = []
}

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>()
  return {
    ...actual,
    useState: (initial: unknown) => {
      const idx = hooks.cursor++
      if (!(idx in hooks.values)) {
        hooks.values[idx] = typeof initial === 'function' ? (initial as () => unknown)() : initial
      }
      const setState = (next: unknown) => {
        hooks.values[idx] =
          typeof next === 'function'
            ? (next as (prev: unknown) => unknown)(hooks.values[idx])
            : next
      }
      return [hooks.values[idx], setState]
    },
    useMemo: (factory: () => unknown) => factory(),
    useRef: (initial: unknown) => {
      const idx = hooks.cursor++
      if (!(idx in hooks.values)) {
        hooks.values[idx] = { current: initial }
      }
      return hooks.values[idx]
    },
    useEffect: (effect: () => void | (() => void)) => {
      hooks.effects.push(() => {
        effect()
      })
    },
  }
})

vi.mock('@/i18n/context', () => ({
  useT: () => (key: string, params?: Record<string, string | number>) =>
    translate('zh-CN', key as never, params),
}))

import { QuoteReview, type QuoteReviewRequest } from '@/components/docs/QuoteReview'
import { SelectionComposer } from '@/components/docs/SelectionComposer'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'

type AnyElement = ReactElement<Record<string, unknown>>

function collectElements(node: ReactNode, out: AnyElement[] = []): AnyElement[] {
  if (Array.isArray(node)) {
    for (const child of node) collectElements(child, out)
  } else if (isValidElement<Record<string, unknown>>(node)) {
    out.push(node)
    collectElements(node.props.children as ReactNode, out)
  }
  return out
}

function renderComponent<P>(fn: (props: P) => ReactNode, props: P): ReactNode {
  hooks.cursor = 0
  hooks.effects = []
  const tree = fn(props)
  const pending = hooks.effects.splice(0)
  for (const run of pending) run()
  return tree
}

function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

describe('SelectionComposer & QuoteReview read-only 409 draft preservation', () => {
  const unhandled: unknown[] = []
  const onUnhandled = (reason: unknown) => {
    unhandled.push(reason)
  }

  beforeEach(() => {
    resetHooks()
    unhandled.length = 0
    process.on('unhandledRejection', onUnhandled)
    vi.stubGlobal('window', {
      innerHeight: 900,
      innerWidth: 1440,
      matchMedia: () => ({ matches: false }),
      requestAnimationFrame: () => 1,
      cancelAnimationFrame: () => undefined,
    })
    vi.stubGlobal('document', {
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })
  })

  afterEach(() => {
    process.off('unhandledRejection', onUnhandled)
    vi.unstubAllGlobals()
  })

  it('catches 409 document_read_only rejection in SelectionComposer without unhandledRejection and preserves draft as copyable readOnly', async () => {
    let readOnly = false
    const dirtyCalls: boolean[] = []
    const onClear = vi.fn()
    const onSubmit = vi.fn(async () => {
      readOnly = true
      throw new Error('read_only')
    })

    const renderComposer = () =>
      renderComponent(SelectionComposer, {
        visible: true,
        readOnly,
        readOnlyReason: readOnly ? '此草稿本已归档' : null,
        anchorRect: { top: 100, bottom: 120, left: 200, width: 80 } as DOMRect,
        onDirtyChange: (d) => dirtyCalls.push(d),
        onSubmit,
        onClear,
      })

    // Initial mount sets pos via effect; second render produces dialog tree.
    renderComposer()
    let elements = collectElements(renderComposer())
    const textarea = elements.find((el) => el.type === Textarea)
    expect(textarea).toBeDefined()

    ;(textarea!.props.onChange as (e: { target: { value: string } }) => void)({
      target: { value: 'Unsaved 409 draft body' },
    })

    elements = collectElements(renderComposer())
    expect(dirtyCalls).toContain(true)

    const submitBtn = elements.find(
      (el) => el.type === Button && el.props.variant === 'primary',
    )
    expect(submitBtn).toBeDefined()
    expect(submitBtn!.props.disabled).toBe(false)

    // Trigger submit (which rejects after flipping readOnly to true)
    ;(submitBtn!.props.onClick as () => void)()
    await flushMicrotasks()

    expect(onSubmit).toHaveBeenCalledWith('Unsaved 409 draft body')
    expect(onClear).not.toHaveBeenCalled()
    expect(unhandled).toEqual([])

    // Re-render under readOnly=true: draft must remain intact in a copyable readOnly textarea, submit disabled.
    elements = collectElements(renderComposer())
    const preservedTextarea = elements.find((el) => el.type === Textarea)
    expect(preservedTextarea).toBeDefined()
    expect(preservedTextarea!.props.value).toBe('Unsaved 409 draft body')
    expect(preservedTextarea!.props.readOnly).toBe(true)
    expect(preservedTextarea!.props.disabled).toBe(false)

    const disabledSubmit = elements.find(
      (el) => el.type === Button && el.props.variant === 'primary',
    )
    expect(disabledSubmit!.props.disabled).toBe(true)

    const cancelBtn = elements.find(
      (el) => el.type === Button && el.props.variant === 'ghost',
    )
    expect(cancelBtn!.props.disabled).toBe(false)
  })

  it('catches 409 document_read_only rejection in QuoteReview and keeps comment draft copyable without disabling fieldset', async () => {
    let readOnly = false
    const dirtyCalls: boolean[] = []
    const onClose = vi.fn()
    const onComplete = vi.fn()
    const onCreate = vi.fn(async () => {
      readOnly = true
      throw new Error('read_only')
    })

    const request: QuoteReviewRequest = {
      revision: 'rev-1',
      action: 'comment',
      parts: [
        {
          block_id: 'blk-1',
          source: '## Heading\n\nTarget sentence for quote review.',
          selection: { start: 12, end: 27, quote: 'Target sentence' },
        },
      ],
    }

    const renderReview = () =>
      renderComponent(QuoteReview, {
        request,
        readOnly,
        onDirtyChange: (d) => dirtyCalls.push(d),
        onClose,
        onCreate,
        onComplete,
      })

    let elements = collectElements(renderReview())
    const textareas = elements.filter((el) => el.type === Textarea)
    expect(textareas).toHaveLength(2)
    const commentTextarea = textareas[1]

    ;(commentTextarea.props.onChange as (e: { target: { value: string } }) => void)({
      target: { value: 'Unsaved QuoteReview draft' },
    })

    elements = collectElements(renderReview())
    expect(dirtyCalls).toContain(true)

    const confirmBtn = elements.find((el) => el.type === Button)
    expect(confirmBtn).toBeDefined()
    expect(confirmBtn!.props.disabled).toBe(false)

    ;(confirmBtn!.props.onClick as () => void)()
    await flushMicrotasks()

    expect(onCreate).toHaveBeenCalledTimes(1)
    expect(onComplete).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    expect(unhandled).toEqual([])

    elements = collectElements(renderReview())
    const fieldset = elements.find((el) => el.type === 'fieldset')
    expect(fieldset).toBeDefined()
    expect(fieldset!.props.disabled).toBe(false)

    const preservedComment = elements.filter((el) => el.type === Textarea)[1]
    expect(preservedComment.props.value).toBe('Unsaved QuoteReview draft')
    expect(preservedComment.props.readOnly).toBe(true)

    const disabledConfirm = elements.find((el) => el.type === Button)
    expect(disabledConfirm!.props.disabled).toBe(true)

    const alert = elements.find((el) => el.type === 'p' && el.props.role === 'alert')
    expect(alert).toBeDefined()
  })
})
