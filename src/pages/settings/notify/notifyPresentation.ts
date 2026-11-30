import { useEffect, useState } from 'react'
import type { MessageKey } from '@/i18n'

const errorKeys: Record<string, MessageKey> = {
  relay_disabled: 'feishuNotify.error.relayDisabled',
  not_found: 'feishuNotify.error.notFound',
  unauthorized: 'feishuNotify.error.unauthorized',
  forbidden: 'feishuNotify.error.unauthorized',
  network_error: 'feishuNotify.error.network',
  invalid_fields: 'feishuNotify.error.invalidName',
  credentials_unavailable: 'feishuNotify.error.credentials',
  feishu_token_invalid: 'feishuNotify.error.credentials',
  registration_unavailable: 'feishuNotify.error.registrationUnavailable',
  app_already_registered: 'feishuNotify.error.alreadyRegistered',
  binding_in_progress: 'feishuNotify.error.bindingInProgress',
  binding_helper_unavailable: 'feishuNotify.error.helperUnavailable',
  stale_binding: 'feishuNotify.error.staleBinding',
  invalid_challenge: 'feishuNotify.error.staleBinding',
  bot_not_ready: 'feishuNotify.error.staleBinding',
  feishu_app_unavailable: 'feishuNotify.error.appUnavailable',
  feishu_recipient_unavailable: 'feishuNotify.error.recipientUnavailable',
  feishu_permission_denied: 'feishuNotify.error.permissionDenied',
  test_delivery_unknown: 'feishuNotify.error.deliveryUnknown',
  binding_revoked: 'feishuNotify.error.bindingRevoked',
}

export function notifyErrorKey(code: string): MessageKey {
  return Object.hasOwn(errorKeys, code) ? errorKeys[code] : 'feishuNotify.error.general'
}

// The real Feishu and Lark begin responses use these exact launcher URLs.
const verificationEndpoint = /^https:\/\/open\.(?:feishu\.cn|larksuite\.com)(?::443)?\/page\/launcher(?:\?|$)/

export function safeVerificationUrl(raw: string | null) {
  // Match before browser URL normalization, which can rewrite paths or userinfo.
  if (!raw || /[\s#]/.test(raw) || !verificationEndpoint.test(raw)) return null
  const url = new URL(raw)
  return url.searchParams.has('device_code') ? null : url.href
}

export function useExpired(deadline: string | null) {
  const [expiredDeadline, setExpiredDeadline] = useState<string | null>(null)
  useEffect(() => {
    if (!deadline) return
    const expiry = Date.parse(deadline)
    if (!Number.isFinite(expiry)) return
    const timer = setTimeout(() => setExpiredDeadline(deadline), Math.max(0, expiry - Date.now()))
    return () => clearTimeout(timer)
  }, [deadline])
  return !!deadline && (expiredDeadline === deadline || Date.parse(deadline) <= Date.now())
}
