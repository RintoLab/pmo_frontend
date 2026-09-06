type QueueEntry<Value> = {
  confirmed: Value
  desired: Value
  timer: ReturnType<typeof globalThis.setTimeout> | null
  ready: boolean
  running: boolean
}

type LatestValueQueueOptions<Key, Value> = {
  delayMs: number
  send: (key: Key, value: Value) => Promise<void>
  onLatestError: (key: Key, confirmed: Value, error: unknown) => void
}

type PendingValue<Value> =
  | { pending: false }
  | { pending: true; value: Value }

export class LatestValueQueue<Key, Value> {
  private readonly entries = new Map<Key, QueueEntry<Value>>()
  private readonly delayMs: number
  private readonly send: (key: Key, value: Value) => Promise<void>
  private readonly onLatestError: (key: Key, confirmed: Value, error: unknown) => void

  constructor(options: LatestValueQueueOptions<Key, Value>) {
    this.delayMs = options.delayMs
    this.send = options.send
    this.onLatestError = options.onLatestError
  }

  schedule(key: Key, desired: Value, confirmed: Value) {
    const entry = this.entries.get(key) ?? {
      confirmed,
      desired: confirmed,
      timer: null,
      ready: false,
      running: false,
    }
    this.entries.set(key, entry)

    entry.desired = desired
    entry.ready = false
    this.clearTimer(entry)

    if (!entry.running && Object.is(entry.desired, entry.confirmed)) return

    entry.timer = globalThis.setTimeout(() => {
      entry.timer = null
      entry.ready = true
      this.start(key, entry)
    }, this.delayMs)
  }

  syncConfirmed(key: Key, confirmed: Value) {
    const entry = this.entries.get(key)
    if (!entry) {
      this.entries.set(key, {
        confirmed,
        desired: confirmed,
        timer: null,
        ready: false,
        running: false,
      })
      return
    }
    if (this.isPending(entry)) return
    entry.confirmed = confirmed
    entry.desired = confirmed
  }

  pendingValue(key: Key): PendingValue<Value> {
    const entry = this.entries.get(key)
    return entry && this.isPending(entry)
      ? { pending: true, value: entry.desired }
      : { pending: false }
  }

  flushAll() {
    for (const [key, entry] of this.entries) {
      if (!this.isPending(entry)) continue
      this.clearTimer(entry)
      entry.ready = true
      this.start(key, entry)
    }
  }

  private start(key: Key, entry: QueueEntry<Value>) {
    if (entry.running || !entry.ready) return
    if (Object.is(entry.desired, entry.confirmed)) {
      entry.ready = false
      return
    }

    const attempted = entry.desired
    entry.ready = false
    entry.running = true

    void this.send(key, attempted).then(
      () => {
        entry.running = false
        entry.confirmed = attempted
        if (Object.is(entry.desired, entry.confirmed)) {
          this.clearTimer(entry)
          entry.ready = false
          return
        }
        this.start(key, entry)
      },
      (error: unknown) => {
        entry.running = false
        if (Object.is(entry.desired, attempted)) {
          this.clearTimer(entry)
          entry.ready = false
          entry.desired = entry.confirmed
          this.onLatestError(key, entry.confirmed, error)
          return
        }
        if (Object.is(entry.desired, entry.confirmed)) {
          this.clearTimer(entry)
          entry.ready = false
          return
        }
        this.start(key, entry)
      },
    )
  }

  private isPending(entry: QueueEntry<Value>) {
    return (
      entry.running ||
      entry.timer !== null ||
      entry.ready ||
      !Object.is(entry.desired, entry.confirmed)
    )
  }

  private clearTimer(entry: QueueEntry<Value>) {
    if (entry.timer === null) return
    globalThis.clearTimeout(entry.timer)
    entry.timer = null
  }
}
