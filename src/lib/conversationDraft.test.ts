import { describe, expect, it } from 'vitest'
import { withRequestedPrompt } from './conversationDraft'

describe('card action drafts', () => {
  it('replaces an untouched prior action so two stages are not accidentally submitted together', () => {
    expect(withRequestedPrompt('specify requirement A', 'plan requirement B', 'specify requirement A')).toBe('plan requirement B')
  })
  it('preserves user additions and inline references while changing the suggested action', () => {
    expect(withRequestedPrompt('My constraint [document](reference#0)\n\nspecify', 'plan', 'specify')).toBe('My constraint [document](reference#0)\n\nplan')
  })
  it('keeps a manually rewritten prompt instead of silently throwing it away', () => {
    expect(withRequestedPrompt('My revised intent', 'plan', 'specify')).toBe('My revised intent\n\nplan')
  })
})
