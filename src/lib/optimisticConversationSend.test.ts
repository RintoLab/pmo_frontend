import { describe, expect, it } from 'vitest'
import { optimisticConversationSend } from '@/lib/optimisticConversationSend'
import type { ConversationTurn } from '@/types/conversations'

function deferred() {
  let resolve!: () => void
  let reject!: (error: Error) => void
  const promise = new Promise<void>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}

function turnStore() {
  let turns: ConversationTurn[] = []
  return {
    get turns() { return turns },
    setTurns(update: (previous: ConversationTurn[]) => ConversationTurn[]) {
      turns = update(turns)
    },
  }
}

describe('optimistic conversation sending', () => {
  it('shows the message before creation and connection finish, and keeps one copy on success', async () => {
    const store = turnStore()
    const created = deferred()
    const connected = deferred()
    const sending = optimisticConversationSend({ body: 'Hello' }, store.setTurns, async (id) => {
      expect(store.turns[0]?.id).toBe(id)
      await created.promise
      await connected.promise
    })

    expect(store.turns.map((turn) => turn.body)).toEqual(['Hello'])
    created.resolve()
    await Promise.resolve()
    expect(store.turns).toHaveLength(1)
    connected.resolve()
    await sending
    expect(store.turns).toHaveLength(1)
  })

  it.each(['create', 'connect', 'prompt'])('rolls back a %s failure and allows retry without duplicates', async (stage) => {
    const store = turnStore()
    await optimisticConversationSend({ body: 'Earlier message' }, store.setTurns, async () => {})
    const pending = deferred()
    const sending = optimisticConversationSend({ body: 'Retry me' }, store.setTurns, () => pending.promise)
    expect(store.turns).toHaveLength(2)
    const failure = expect(sending).rejects.toThrow(stage)
    pending.reject(new Error(stage))
    await failure
    expect(store.turns.map((turn) => turn.body)).toEqual(['Earlier message'])

    await optimisticConversationSend({ body: 'Retry me' }, store.setTurns, async () => {})
    expect(store.turns.map((turn) => turn.body)).toEqual(['Earlier message', 'Retry me'])
  })

  it('keeps reference order and does not remove messages from a different conversation on late failure', async () => {
    const store = turnStore()
    const pending = deferred()
    const sending = optimisticConversationSend({
      body: 'See [document](reference#0)',
      refs: [{ type: 'document', id: 'doc' }, { type: 'attachment', id: 'image' }],
    }, store.setTurns, () => pending.promise)
    expect(store.turns[0].refs?.map((ref) => ref.ref_type)).toEqual(['document', 'attachment'])

    store.setTurns(() => [])
    await optimisticConversationSend({ body: 'Other conversation' }, store.setTurns, async () => {})
    const failure = expect(sending).rejects.toThrow('late failure')
    pending.reject(new Error('late failure'))
    await failure
    expect(store.turns.map((turn) => turn.body)).toEqual(['Other conversation'])
  })
})
