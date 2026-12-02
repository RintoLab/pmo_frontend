/**
 * 共享 Phoenix Socket：多个 channel 共用一条 websocket。
 * 会话 / 话题进程在服务端独立存活，与连接解耦。
 */
import { Socket } from 'phoenix'
import { config } from '@/config'
import { getApiToken } from '@/api/apiToken'

let sharedSocket: Socket | null = null
let socketRefCount = 0

export function acquireSocket(): Socket {
  if (!sharedSocket) {
    sharedSocket = new Socket(config.socketUrl, {
      // 每次（重）连都从页面运行时配置读取 token
      params: () => {
        const token = getApiToken()
        return token ? { token } : {}
      },
      reconnectAfterMs: (tries: number) => {
        const schedule = [500, 1000, 2000, 5000, 10000]
        return schedule[Math.min(tries - 1, schedule.length - 1)] ?? 10000
      },
    })
    sharedSocket.connect()
  }
  socketRefCount += 1
  return sharedSocket
}

export function releaseSocket(): void {
  socketRefCount = Math.max(0, socketRefCount - 1)
  if (socketRefCount === 0 && sharedSocket) {
    sharedSocket.disconnect(() => undefined)
    sharedSocket = null
  }
}

export function waitForSocketOpen(socket: Socket, timeoutMs = 8000): Promise<boolean> {
  if (socket.isConnected()) return Promise.resolve(true)

  return new Promise((resolve) => {
    let settled = false
    const finish = (ok: boolean) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(ok)
    }

    const timer = setTimeout(() => finish(false), timeoutMs)

    socket.onOpen(() => finish(true))
    socket.onError(() => {
      // 交给重连；这里不立刻 fail，等 timeout
    })

    if (socket.isConnected()) finish(true)
  })
}

export type PushReply = {
  receive(status: 'ok', callback: (response: unknown) => void): PushReply
  receive(status: 'error', callback: (response: unknown) => void): PushReply
  receive(status: 'timeout', callback: () => void): PushReply
}

export function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null
}

export function extractReason(response: unknown, fallback: string): string {
  const rec = asRecord(response)
  if (!rec) return fallback
  if (typeof rec.reason === 'string') return rec.reason
  if (typeof rec.error === 'string') return rec.error
  return fallback
}
