import type { MessageKey } from '@/i18n'

type TokenErrorKey = Extract<MessageKey, `mcpTokens.${string}`>

// Only render local copy. Never present an error's message, details or body.
export function tokenError(error: unknown, operation: 'read' | 'issue' | 'edit' | 'revoke'): TokenErrorKey {
  const { status, code } = error && typeof error === 'object'
    ? error as { status?: unknown; code?: unknown }
    : { status: undefined, code: undefined }
  if (status === 401) return 'mcpTokens.unauthorized'
  if (operation === 'edit') {
    if (status === 404) return 'mcpTokens.editMissing'
    if (code === 'invalid_capability_keys') return 'mcpTokens.grantsInvalid'
    if (status === 503) return 'mcpTokens.storeUnavailable'
    return 'mcpTokens.editFailed'
  }
  if (status === 404) return operation === 'revoke' ? 'mcpTokens.revokeMissing' : 'mcpTokens.unavailable'
  if (operation === 'issue') {
    if (status === 422) {
      if (code === 'ineligible_actor') return 'mcpTokens.actorInvalid'
      if (code === 'invalid_capability_keys') return 'mcpTokens.grantsInvalid'
      return 'mcpTokens.issueInvalid'
    }
    // A transport or response failure can follow a committed write.
    return 'mcpTokens.issueUncertain'
  }
  if (status === 503) return 'mcpTokens.storeUnavailable'
  return operation === 'revoke' ? 'mcpTokens.revokeFailed' : 'mcpTokens.readFailed'
}
