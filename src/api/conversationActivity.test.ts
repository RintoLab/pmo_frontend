import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ConversationActivityMonitor, type ConversationActivity } from '@/api/conversationActivity'
import { toListItem } from '@/lib/conversations'
import type { Conversation } from '@/types/conversations'

class Reply {
  callbacks = new Map<string, (payload: unknown) => void>()
  receive(status: string, callback: (payload: unknown) => void) {
    this.callbacks.set(status, callback)
    return this
  }
  ok(payload: unknown = {}) { this.callbacks.get('ok')?.(payload) }
}

class TestChannel {
  handlers = new Map<string, (payload: unknown) => void>()
  joined = new Reply()
  requests: Array<{ event: string; payload: unknown; reply: Reply }> = []
  leave = vi.fn()
  onError = vi.fn()
  on(event: string, callback: (payload: unknown) => void) { this.handlers.set(event, callback) }
  join() { return this.joined }
  push(event: string, payload: unknown) {
    const reply = new Reply()
    this.requests.push({ event, payload, reply })
    return reply
  }
  emit(event: string, payload: unknown) { this.handlers.get(event)?.(payload) }
}

const transport = vi.hoisted(() => ({
  channel: vi.fn(),
  connect: vi.fn(),
  disconnect: vi.fn(),
}))

vi.mock('phoenix', () => ({
  Socket: class {
    channel = transport.channel
    connect = transport.connect
    disconnect = transport.disconnect
  },
}))
vi.mock('@/api/apiToken', () => ({ getApiToken: () => null }))

function conversation(id: string, hot = true, sessionId = `session-${id}`): Conversation {
  return {
    id, hot, pi_session_id: sessionId, title: id,
    actor_id: null, assistant_actor_id: null,
    inserted_at: '2026-09-11T08:00:00Z', updated_at: '2026-09-11T08:00:00Z',
  }
}

let channels: TestChannel[]
let activities: Record<string, ConversationActivity>
let monitor: ConversationActivityMonitor

beforeEach(() => {
  vi.clearAllMocks()
  channels = []
  activities = {}
  transport.channel.mockImplementation(() => {
    const channel = new TestChannel()
    channels.push(channel)
    return channel
  })
  monitor = new ConversationActivityMonitor((next) => { activities = next })
})

describe('conversation list activity', () => {
  it('reads an already-running reply without opening the conversation or starting a process', () => {
    monitor.update([conversation('running'), conversation('cold', false)])
    expect(channels).toHaveLength(1)
    expect(transport.channel).toHaveBeenCalledWith('conversation:running', {})
    const channel = channels[0]!
    channel.joined.ok()
    expect(channel.requests.map(({ event, payload }) => ({ event, payload }))).toEqual([
      { event: 'command', payload: { type: 'get_state' } },
      { event: 'pending_ui', payload: {} },
    ])
    channel.requests[0]!.reply.ok({ success: true, data: { isStreaming: true } })
    expect(toListItem(conversation('running'), activities.running).activity).toBe('running')
    channel.requests[1]!.reply.ok({ pending_ui: [{ id: 'restored-question' }] })
    expect(toListItem(conversation('running'), activities.running).activity).toBe('waiting')
    monitor.dispose()
  })

  it('keeps all listed conversations updated through questions, tool turns and completion', () => {
    monitor.update([conversation('a'), conversation('b')])
    const channel = channels[1]!
    channel.emit('event', { type: 'turn_start' })
    expect(activities.b?.streaming).toBe(true)
    channel.emit('ui_request', { id: 'q1', method: 'confirm' })
    channel.emit('ui_request', { id: 'q2', method: 'input' })
    expect(toListItem(conversation('b'), activities.b).activity).toBe('waiting')
    channel.emit('ui_resolved', { ui_id: 'q1' })
    expect(activities.b?.pendingUi).toBe(true)
    channel.emit('ui_resolved', { ui_id: 'q2' })
    expect(toListItem(conversation('b'), activities.b).activity).toBe('running')
    channel.emit('event', { type: 'turn_end', toolResults: [{}] })
    expect(activities.b?.streaming).toBe(true)
    channel.emit('event', { type: 'turn_end', message: { role: 'assistant', stopReason: 'stop' } })
    expect(toListItem(conversation('b'), activities.b).activity).toBe('ready')
    expect(activities.a).toEqual({ streaming: false, pendingUi: false })
    monitor.dispose()
  })

  it('does not overwrite newer events with delayed join snapshots', () => {
    monitor.update([conversation('a')])
    const channel = channels[0]!
    channel.joined.ok()
    channel.emit('event', { type: 'turn_start' })
    channel.emit('ui_request', { id: 'new-question' })
    channel.requests[0]!.reply.ok({ data: { isStreaming: false } })
    channel.requests[1]!.reply.ok({ pending_ui: [] })
    expect(activities.a).toEqual({ streaming: true, pendingUi: true })
    monitor.dispose()
  })

  it('resyncs on reconnect and clears activity on process exit', () => {
    monitor.update([conversation('a')])
    const channel = channels[0]!
    channel.joined.ok()
    channel.emit('event', { type: 'turn_start' })
    channel.joined.ok()
    channel.requests[2]!.reply.ok({ data: { isStreaming: false } })
    channel.requests[3]!.reply.ok({ pending_ui: [{ id: 'q' }] })
    expect(activities.a).toEqual({ streaming: false, pendingUi: true })
    channel.emit('exit', {})
    expect(activities.a).toEqual({ streaming: false, pendingUi: false })
    monitor.dispose()
  })

  it('retains subscriptions across list renders and replaces changed sessions', () => {
    monitor.update([conversation('a')])
    const original = channels[0]!
    original.emit('event', { type: 'turn_start' })
    monitor.update([conversation('a')])
    expect(channels).toHaveLength(1)
    expect(activities.a?.streaming).toBe(true)
    monitor.update([conversation('a', true, 'replacement')])
    expect(original.leave).toHaveBeenCalledOnce()
    original.emit('ui_request', { id: 'stale' })
    expect(activities.a).toEqual({ streaming: false, pendingUi: false })
    const replacement = channels[1]!
    replacement.emit('event', { type: 'turn_start' })
    monitor.update([conversation('a', false)])
    expect(activities).toEqual({})
    expect(replacement.leave).toHaveBeenCalledOnce()
    expect(transport.disconnect).toHaveBeenCalled()
    monitor.dispose()
  })

  it('ignores events and snapshot replies after disposal', () => {
    monitor.update([conversation('a')])
    const channel = channels[0]!
    channel.joined.ok()
    monitor.dispose()
    channel.emit('event', { type: 'turn_start' })
    channel.requests[0]!.reply.ok({ data: { isStreaming: true } })
    expect(activities.a?.streaming).toBe(false)
    expect(transport.disconnect).toHaveBeenCalledOnce()
  })

  it('reconciles a missed completion without resetting the subscription', () => {
    const item = conversation('a')
    monitor.update([item])
    const channel = channels[0]!
    channel.joined.ok()
    channel.requests[0]!.reply.ok({ data: { isStreaming: true } })
    channel.requests[1]!.reply.ok({ pending_ui: [] })
    expect(activities.a?.streaming).toBe(true)
    monitor.update([item])
    channel.requests[2]!.reply.ok({ data: { isStreaming: false } })
    channel.requests[3]!.reply.ok({ pending_ui: [] })
    expect(activities.a?.streaming).toBe(false)
    expect(channels).toHaveLength(1)
    monitor.dispose()
  })
})
