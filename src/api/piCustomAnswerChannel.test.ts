import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ConversationChannelClient } from '@/api/conversationChannel'
import { PiSessionClient } from '@/api/piSession'
import type { PiUiRequest } from '@/types/piSession'

const transport = vi.hoisted(() => ({
  handlers: new Map<string, (payload: unknown) => void>(),
  push: vi.fn(),
  onError: vi.fn(),
}))

vi.mock('@/api/phoenixSocket', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/api/phoenixSocket')>()
  return {
    ...original,
    acquireSocket: () => ({ channel: () => ({
      on: (event: string, callback: (payload: unknown) => void) => transport.handlers.set(event, callback),
      onError: transport.onError,
      push: transport.push,
      join: () => reply({}),
      leave: vi.fn(),
    }) }),
    releaseSocket: vi.fn(),
    waitForSocketOpen: async () => true,
  }
})

function reply(payload: unknown) {
  const result = {
    receive(status: string, callback: (payload: unknown) => void) {
      if (status === 'ok') queueMicrotask(() => callback(payload))
      return result
    },
  }
  return result
}

const question: PiUiRequest = {
  id: 'q', method: 'select', title: 'Pick one',
  options: ['1. A — First', '2. B — Second', '3. Type something.'],
}
const input: PiUiRequest = { id: 'i', method: 'input', title: 'Pick one\n\nType your answer:' }

beforeEach(() => {
  transport.handlers.clear()
  transport.push.mockReset().mockImplementation(() => reply({}))
  transport.onError.mockReset()
})

describe.each([ConversationChannelClient, PiSessionClient])('%s custom answers', (Client) => {
  it('bridges both replies and hides the intermediate input from the UI', async () => {
    const onUiRequest = vi.fn()
    const client = new Client('session', { onUiRequest })
    await client.join()
    transport.handlers.get('ui_request')!(question)
    await client.answer({ ui_id: 'q', value: '3. Type something.', customAnswer: '自己的方案' })
    transport.handlers.get('ui_resolved')!({ ui_id: 'q' })
    transport.handlers.get('ui_request')!(input)
    await vi.waitFor(() => expect(transport.push).toHaveBeenCalledTimes(2))
    expect(transport.push.mock.calls).toEqual([
      ['answer', { ui_id: 'q', value: '3. Type something.' }],
      ['answer', { ui_id: 'i', value: '自己的方案' }],
    ])
    expect(onUiRequest.mock.calls).toEqual([[question]])
    client.detach()
  })

  it('also handles restored requests from snapshots and fetchPendingUi', async () => {
    const onPendingUi = vi.fn()
    const client = new Client('session', { onPendingUi })
    await client.join()
    transport.handlers.get('pending_ui')!({ pending_ui: [question] })
    expect(onPendingUi).toHaveBeenCalledWith([question])
    await client.answer({ ui_id: 'q', value: '3. Type something.', customAnswer: 'Custom' })
    transport.push.mockImplementation((event) => reply(event === 'pending_ui' ? { pending_ui: [input] } : {}))
    expect(await client.fetchPendingUi()).toEqual([])
    await vi.waitFor(() => expect(transport.push).toHaveBeenCalledWith('answer', { ui_id: 'i', value: 'Custom' }))
    client.detach()
  })

  it('forgets automatic submission when the channel disconnects', async () => {
    const onUiRequest = vi.fn()
    const client = new Client('session', { onUiRequest })
    await client.join()
    transport.handlers.get('ui_request')!(question)
    await client.answer({ ui_id: 'q', value: '3. Type something.', customAnswer: 'Custom' })
    transport.onError.mock.calls[0][0]()
    transport.handlers.get('ui_request')!(input)
    expect(onUiRequest).toHaveBeenLastCalledWith(input)
    expect(transport.push).toHaveBeenCalledTimes(1)
    client.detach()
  })
})
