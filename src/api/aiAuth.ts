import { api } from '@/api/client'

export type CodexAuthStatusName =
  | 'idle'
  | 'pending'
  | 'completed'
  | 'failed'
  | 'expired'
  | 'cancelled'

export type CodexAuthBase = {
  provider: 'openai-codex'
  authenticated: boolean
  status: CodexAuthStatusName
  error?: string
}

export type CodexAuthStatus =
  | (CodexAuthBase & {
      authenticated: false
      status: 'idle' | 'cancelled'
    })
  | (CodexAuthBase & {
      authenticated: false
      status: 'pending'
      verificationUrl: string
      userCode: string
      expiresInSeconds: number
    })
  | (CodexAuthBase & {
      authenticated: true
      status: 'completed'
    })
  | (CodexAuthBase & {
      authenticated: false
      status: 'failed' | 'expired'
    })

// 后端在极短的状态切换窗口里可能返回不同组合；保留宽类型供运行时渲染。
export type CodexAuthResponse = CodexAuthStatus | CodexAuthBase

const CODEX_AUTH_PATH = '/ai_auth/openai_codex'

const CODEX_AUTH_STATUSES = new Set<CodexAuthStatusName>([
  'idle',
  'pending',
  'completed',
  'failed',
  'expired',
  'cancelled',
])

/**
 * 只保留 UI 所需白名单字段。即使服务端意外追加 credential/token 字段，
 * 也不会进入组件状态、日志或持久化层。
 */
export function normalizeCodexAuthResponse(raw: unknown): CodexAuthResponse {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return malformedResponse()
  }
  const input = raw as Record<string, unknown>
  const status = input.status
  if (
    input.provider !== 'openai-codex' ||
    typeof status !== 'string' ||
    !CODEX_AUTH_STATUSES.has(status as CodexAuthStatusName)
  ) {
    return malformedResponse()
  }

  const base: CodexAuthBase = {
    provider: 'openai-codex',
    authenticated: input.authenticated === true,
    status: status as CodexAuthStatusName,
    ...(typeof input.error === 'string' ? { error: input.error } : {}),
  }

  if (status !== 'pending') return base
  if (
    typeof input.verificationUrl !== 'string' ||
    typeof input.userCode !== 'string' ||
    typeof input.expiresInSeconds !== 'number' ||
    !Number.isFinite(input.expiresInSeconds)
  ) {
    return malformedResponse()
  }
  return {
    ...base,
    status: 'pending',
    verificationUrl: input.verificationUrl,
    userCode: input.userCode,
    expiresInSeconds: Math.max(0, Math.floor(input.expiresInSeconds)),
  }
}

function malformedResponse(): CodexAuthResponse {
  return {
    provider: 'openai-codex',
    authenticated: false,
    status: 'failed',
    error: 'malformed_helper_output',
  }
}

export async function getCodexAuthStatus(signal?: AbortSignal) {
  return normalizeCodexAuthResponse(await api.get<unknown>(CODEX_AUTH_PATH, signal))
}

export async function startCodexDeviceAuth(signal?: AbortSignal) {
  return normalizeCodexAuthResponse(
    await api.post<unknown>(`${CODEX_AUTH_PATH}/device`, undefined, signal),
  )
}

export async function cancelCodexDeviceAuth(signal?: AbortSignal) {
  return normalizeCodexAuthResponse(
    await api.post<unknown>(`${CODEX_AUTH_PATH}/cancel`, undefined, signal),
  )
}

export async function logoutCodexAuth(signal?: AbortSignal) {
  return normalizeCodexAuthResponse(
    await api.deleteJson<unknown>(CODEX_AUTH_PATH, signal),
  )
}
