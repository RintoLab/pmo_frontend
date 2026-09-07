import { afterEach, describe, expect, it, vi } from 'vitest'
import { PiCustomAnswerBridge, piCustomAnswerOption } from '@/lib/piCustomAnswer'
import type { PiAnswerPayload, PiUiRequest } from '@/types/piSession'

const question: PiUiRequest = {
  id: 'select-1', method: 'select', title: '[Plan] Which approach?',
  options: ['1. A — First approach', '2. B — Second approach', '3. Type something.'],
}
const input: PiUiRequest = {
  id: 'input-1', method: 'input', title: '[Plan] Which approach?\n\nType your answer:',
}
const draft: PiAnswerPayload = {
  ui_id: question.id, value: '3. Type something.', customAnswer: '自己的方案\n第二行',
}
const ok = { ok: true } as const
const failed = { ok: false, reason: 'offline' } as const

async function flush() {
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()
}

function setup() {
  const send = vi.fn<(payload: PiAnswerPayload) => Promise<typeof ok | typeof failed>>()
    .mockResolvedValue(ok)
  const fallback = vi.fn()
  const bridge = new PiCustomAnswerBridge(send, fallback)
  bridge.receive(question)
  return { bridge, send, fallback }
}

afterEach(() => vi.restoreAllMocks())

describe('Pi custom-answer recognition', () => {
  it('recognizes the plugin sentinel and excludes previews from the follow-up title', () => {
    expect(piCustomAnswerOption({
      ...question, title: `${question.title}\n\n--- 1. A preview ---\nExample`,
    })).toEqual({ option: '3. Type something.', inputTitle: input.title })
  })

  it('supports the Chinese plugin locale', () => {
    expect(piCustomAnswerOption({
      ...question, options: ['1. 甲 — 第一种', '2. 乙 — 第二种', '3. 输入内容'],
    })).toEqual({ option: '3. 输入内容', inputTitle: `${question.title}\n\n输入你的回答：` })
  })

  it.each([
    ['A', 'B', 'Other'],
    ['A', 'B', 'Type something.'],
    ['1. A', '2. B', '3. Type something.'],
    ['1. A — First', '2. B — Second', '3. Other'],
  ])('does not reinterpret generic select options: %j', (...options) => {
    expect(piCustomAnswerOption({ ...question, options })).toBeNull()
  })
})

describe('Pi custom-answer bridge', () => {
  it('sends ordinary selections and cancellation unchanged', async () => {
    const { bridge, send } = setup()
    await bridge.answer({ ui_id: question.id, value: '1. A — First approach' })
    await bridge.answer({ ui_id: question.id, cancelled: true })
    expect(send.mock.calls).toEqual([
      [{ ui_id: question.id, value: '1. A — First approach' }],
      [{ ui_id: question.id, cancelled: true }],
    ])
  })

  it('submits the sentinel, then the complete text to the matching input only once', async () => {
    const { bridge, send } = setup()
    await bridge.answer(draft)
    expect(send.mock.calls).toEqual([[{ ui_id: question.id, value: draft.value }]])
    bridge.resolved(question.id)
    expect(bridge.receive(input)).toBeNull()
    expect(bridge.receive(input)).toBeNull()
    await flush()
    expect(send.mock.calls).toEqual([
      [{ ui_id: question.id, value: draft.value }],
      [{ ui_id: input.id, value: draft.customAnswer }],
    ])
  })

  it('handles input arriving before the selection acknowledgement', async () => {
    const { bridge, send } = setup()
    let acknowledge!: (result: typeof ok) => void
    send.mockImplementationOnce(() => new Promise((resolve) => { acknowledge = resolve }))
    const answering = bridge.answer(draft)
    expect(bridge.receive(input)).toBeNull()
    expect(send).toHaveBeenCalledTimes(1)
    acknowledge(ok)
    await answering
    await flush()
    expect(send).toHaveBeenLastCalledWith({ ui_id: input.id, value: draft.customAnswer })
  })

  it('does not send drafts to unrelated or previously pending input requests', async () => {
    const { bridge, send } = setup()
    bridge.receive(input)
    await bridge.answer(draft)
    expect(bridge.receive(input)).toEqual(input)
    const unrelated = { ...input, id: 'other', title: 'Another question' }
    expect(bridge.receive(unrelated)).toEqual(unrelated)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('leaves ambiguous identical questions for manual answers', async () => {
    const { bridge, send } = setup()
    bridge.receive({ ...question, id: 'select-2' })
    await bridge.answer(draft)
    await bridge.answer({ ...draft, ui_id: 'select-2' })
    expect(bridge.receive(input)).toEqual(input)
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('lets the first submission retry after failure without advancing to input', async () => {
    const { bridge, send } = setup()
    send.mockResolvedValueOnce(failed)
    expect(await bridge.answer(draft)).toEqual(failed)
    expect(await bridge.answer(draft)).toEqual(ok)
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('restores the text for manual retry if the follow-up send fails', async () => {
    const { bridge, send, fallback } = setup()
    await bridge.answer(draft)
    send.mockResolvedValueOnce(failed)
    bridge.receive(input)
    await flush()
    const restored = { ...input, prefill: draft.customAnswer }
    expect(fallback).toHaveBeenCalledWith(restored, 'offline')
    expect(bridge.receive(input)).toEqual(restored)
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('also preserves text if input arrives before a failed first acknowledgement', async () => {
    const { bridge, send, fallback } = setup()
    send.mockImplementationOnce(async () => {
      bridge.receive(input)
      return failed
    })
    expect(await bridge.answer(draft)).toEqual(failed)
    expect(fallback).toHaveBeenCalledWith({ ...input, prefill: draft.customAnswer }, 'offline')
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('does not automatically answer after disconnect/reset or after a long delay', async () => {
    const { bridge, send } = setup()
    await bridge.answer(draft)
    bridge.reset()
    expect(bridge.receive(input)).toEqual(input)
    expect(send).toHaveBeenCalledTimes(1)

    const delayed = setup()
    vi.spyOn(Date, 'now').mockReturnValue(0)
    await delayed.bridge.answer(draft)
    vi.spyOn(Date, 'now').mockReturnValue(31_000)
    expect(delayed.bridge.receive(input)).toEqual({ ...input, prefill: draft.customAnswer })
    expect(delayed.send).toHaveBeenCalledTimes(1)
  })

  it('does not resurrect a request when an in-flight send fails after teardown', async () => {
    const { bridge, send, fallback } = setup()
    await bridge.answer(draft)
    let rejectAnswer!: (result: typeof failed) => void
    send.mockImplementationOnce(() => new Promise((resolve) => { rejectAnswer = resolve }))
    bridge.receive(input)
    bridge.reset()
    rejectAnswer(failed)
    await flush()
    expect(fallback).not.toHaveBeenCalled()
  })

  it('rejects empty drafts and custom text for non-sentinel options', async () => {
    const { bridge, send } = setup()
    expect(await bridge.answer({ ...draft, customAnswer: '  \n ' })).toMatchObject({ ok: false })
    expect(await bridge.answer({ ...draft, value: '1. A — First approach' })).toMatchObject({ ok: false })
    expect(send).not.toHaveBeenCalled()
  })
})
