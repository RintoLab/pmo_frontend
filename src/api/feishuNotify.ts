import { api } from '@/api/client'
import { ApiError } from '@/api/errors'

export interface NotifyRegistration {
  id: string
  name: string
  state: 'pending' | 'registered' | 'denied' | 'expired' | 'failed'
  verification_url: string | null
  expires_at: string
  poll_after: string | null
  bot_id: string | null
  error_code: string | null
}

export interface NotifyBot {
  id: string
  name: string
  state: 'needs_binding' | 'testing' | 'blocked' | 'ready'
  default: boolean
  binding_version: number
  test_id: string | null
  challenge_expires_at: string | null
  error_code: string | null
}

export interface NotifyChallenge {
  code: string
  expires_at: string
}

const registrations = '/notify/registrations'
const bots = '/notify/bots'
const botPath = (bot: NotifyBot) => `${bots}/${encodeURIComponent(bot.id)}`
const binding = (bot: NotifyBot) => ({ binding_version: bot.binding_version })

export const feishuNotify = {
  startRegistration: (name: string, signal?: AbortSignal) =>
    api.post<NotifyRegistration>(registrations, { name }, signal),
  getRegistration: (id: string, signal?: AbortSignal) =>
    api.get<NotifyRegistration>(`${registrations}/${encodeURIComponent(id)}`, signal),
  listBots: (signal?: AbortSignal) => api.get<{ bots: NotifyBot[] }>(bots, signal),
  beginBinding: (bot: NotifyBot, signal?: AbortSignal) =>
    api.post<NotifyChallenge>(`${botPath(bot)}/binding`, binding(bot), signal),
  test: (bot: NotifyBot, signal?: AbortSignal) =>
    api.post<NotifyBot>(`${botPath(bot)}/test`, binding(bot), signal),
  revoke: (bot: NotifyBot, signal?: AbortSignal) =>
    api.post<NotifyBot>(`${botPath(bot)}/revoke-binding`, binding(bot), signal),
  setDefault: (bot: NotifyBot, signal?: AbortSignal) =>
    api.put<NotifyBot>(`${botPath(bot)}/default`, binding(bot), signal),
}

// This API uses a nested error envelope. Don't show upstream prose or raw bodies.
export function notifyErrorCode(error: unknown): string {
  if (!(error instanceof ApiError)) return 'unknown'
  const body = error.body as { error?: unknown } | null
  const nested = body?.error
  const code = nested && typeof nested === 'object' && 'code' in nested ? nested.code : error.code
  return typeof code === 'string' && /^[a-z][a-z0-9_]{0,63}$/.test(code) ? code : 'unknown'
}
