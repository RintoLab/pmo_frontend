import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { CodexAuthResponse } from '@/api/aiAuth'
import { FlashContext, type FlashApi } from '@/components/ui/flashContext'
import {
  CodexAuthCardView,
} from '@/components/settings/OpenAICodexAuthCard'
import type { CodexAuthControllerState } from '@/components/settings/codexAuthController'
import { isSafeVerificationUrl } from '@/components/settings/codexAuthUtils'
import { I18nContext } from '@/i18n/context'
import { translate } from '@/i18n'

const noop = () => undefined
const flash: FlashApi = {
  show: () => 'test',
  success: () => 'test',
  error: () => 'test',
  info: () => 'test',
  warning: () => 'test',
  dismiss: noop,
  clear: noop,
}

function render(auth: CodexAuthResponse, remainingSeconds: number | null = null) {
  const state: CodexAuthControllerState = {
    auth,
    loading: false,
    action: null,
    loadError: null,
    actionError: null,
    pollFailures: 0,
    pollingPaused: false,
    remainingSeconds,
  }
  return renderToStaticMarkup(
    <I18nContext.Provider
      value={{
        locale: 'zh-CN',
        setLocale: noop,
        t: (key, params) => translate('zh-CN', key, params),
      }}
    >
      <FlashContext.Provider value={flash}>
        <CodexAuthCardView
          state={state}
          copied={false}
          onStart={vi.fn()}
          onCancel={vi.fn()}
          onRefresh={vi.fn()}
          onOpenVerification={vi.fn()}
          onCopy={vi.fn()}
          onRequestLogout={vi.fn()}
        />
      </FlashContext.Provider>
    </I18nContext.Provider>,
  )
}

describe('OpenAICodexAuthCard view', () => {
  it('renders idle connect action', () => {
    const html = render({
      provider: 'openai-codex',
      authenticated: false,
      status: 'idle',
    })
    expect(html).toContain('未授权')
    expect(html).toContain('连接 OpenAI Codex')
  })

  it('renders the pending URL, copyable monospace code, and remaining time', () => {
    const html = render(
      {
        provider: 'openai-codex',
        authenticated: false,
        status: 'pending',
        verificationUrl: 'https://auth.openai.com/codex/device',
        userCode: 'ABCD-1234',
        expiresInSeconds: 900,
      },
      125,
    )
    expect(html).toContain('https://auth.openai.com/codex/device')
    expect(html).toContain('ABCD-1234')
    expect(html).toContain('font-mono')
    expect(html).toContain('2:05')
    expect(html).toContain('打开授权页面')
    expect(html).toContain('复制代码')
  })

  it.each([
    ['completed', true, '已授权', '退出登录'],
    ['failed', false, '授权失败', '重新授权'],
    ['expired', false, '验证码已过期', '重新获取验证码'],
    ['cancelled', false, '授权已取消', '重新授权'],
  ] as const)('renders %s state', (status, authenticated, label, action) => {
    const html = render({
      provider: 'openai-codex',
      authenticated,
      status,
      ...(status === 'failed' ? { error: 'auth_failed' } : {}),
    } as CodexAuthResponse)
    expect(html).toContain(label)
    expect(html).toContain(action)
  })

  it('accepts only HTTP(S) verification URLs', () => {
    expect(isSafeVerificationUrl('https://auth.openai.com/codex/device')).toBe(true)
    expect(isSafeVerificationUrl('http://localhost/device')).toBe(true)
    expect(isSafeVerificationUrl('javascript:alert(1)')).toBe(false)
    expect(isSafeVerificationUrl('data:text/html,unsafe')).toBe(false)
  })
})
