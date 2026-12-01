import { Channel, Socket } from 'phoenix'
import { describe, expect, it, vi } from 'vitest'
import { subscribeChat } from '@/api/chatChannel'
import { acquireSocket, releaseSocket } from '@/api/phoenixSocket'

vi.mock('@/api/phoenixSocket', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/api/phoenixSocket')>(),
  acquireSocket: vi.fn(),
  releaseSocket: vi.fn(),
}))

function transport(topic: string, socket: Socket) {
  const callbacks = new Map<string, (payload: unknown) => unknown>()
  const replies = new Map<string, (payload: unknown) => unknown>()
  const emit = (event: string, payload: unknown) => callbacks.get(event)?.(payload)
  const channel = new Channel(topic, {}, socket)
  // Borrow the real Push objects on an unconnected socket and cancel their timers.
  const join = channel.join()
  const leave = channel.leave()
  vi.spyOn(join, 'receive').mockImplementation((code, handler) => {
    replies.set(code, handler)
    return join
  })
  vi.spyOn(leave, 'receive').mockReturnValue(leave)
  vi.spyOn(channel, 'join').mockReturnValue(join)
  vi.spyOn(channel, 'leave').mockReturnValue(leave)
  vi.spyOn(channel, 'push').mockReturnValue(leave)
  vi.spyOn(channel, 'on').mockImplementation((event, handler) => {
    callbacks.set(event, handler)
    return callbacks.size
  })
  return { emit, channel, reply: (code: string, payload: unknown) => replies.get(code)?.(payload) }
}

describe('one Phoenix topic per Multica session', () => {
  it('shares the same session, separates other sessions, and leaves on last unsubscribe', () => {
    const socket = new Socket('/socket')
    const a = transport('chat:one', socket)
    const b = transport('chat:two', socket)
    const openChannel = vi.spyOn(socket, 'channel').mockImplementation((topic) => topic === 'chat:one' ? a.channel : b.channel)
    vi.mocked(acquireSocket).mockReturnValue(socket)
    vi.mocked(releaseSocket).mockClear()
    const first = vi.fn()
    const second = vi.fn()
    const other = vi.fn()
    const firstLink = subscribeChat('one', first)
    const otherLink = subscribeChat('two', other)
    let secondLink: ReturnType<typeof subscribeChat> | undefined
    try {
      a.reply('ok', { realtime: 'ready' })
      secondLink = subscribeChat('one', second)
      expect(openChannel.mock.calls).toEqual([['chat:one', {}], ['chat:two', {}]])
      expect(second).toHaveBeenCalledWith({ type: 'realtime', status: 'ready' })
      expect(a.channel.push).toHaveBeenCalledWith('sync', {})
      a.emit('text', { task_id: 'run', seq: 0, content: 'mine' })
      expect(first).toHaveBeenLastCalledWith({ type: 'text', taskId: 'run', fragment: { seq: 0, content: 'mine' } })
      expect(second).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'text' }))
      expect(other).not.toHaveBeenCalled()

      a.emit('phx_error', {})
      expect(firstLink.sync()).toBe(false)
      expect(second).toHaveBeenLastCalledWith({ type: 'realtime', status: 'disconnected' })
      a.reply('ok', { realtime: 'ready' })
      a.emit('snapshot', { history: { messages: [], has_more: false, next_cursor: null }, pending: null })
      expect(first).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'snapshot', pending: null }))
      expect(firstLink.sync()).toBe(true)
      firstLink.leave()
      expect(a.channel.leave).not.toHaveBeenCalled()
      secondLink.leave()
      expect(a.channel.leave).toHaveBeenCalledTimes(1)
      a.emit('deleted', { error: 'chat_session_not_found' })
      expect(second).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'snapshot' }))
      expect(b.channel.leave).not.toHaveBeenCalled()
    } finally {
      firstLink.leave()
      secondLink?.leave()
      otherLink.leave()
    }
    expect(releaseSocket).toHaveBeenCalledTimes(2)
  })
})
