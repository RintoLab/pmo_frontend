import { describe, expect, it } from 'vitest'
import { withPendingConversationRefs, withRequestedPrompt } from './conversationDraft'

describe('withPendingConversationRefs', () => {
  const task = { type: 'task', id: 'task-1' }

  it('includes a task reference and its marker with the first message', () => {
    expect(withPendingConversationRefs('分析这个任务', [], [task])).toEqual({
      body: '分析这个任务 [task](reference#0)',
      refs: [task],
    })
  })

  it('carries the requirement id on the first message without including stale document text', () => {
    const requirement = { type: 'requirement', id: 'req-1' }
    expect(withPendingConversationRefs('分析这个需求', [], [requirement])).toEqual({
      body: '分析这个需求 [requirement](reference#0)', refs: [requirement],
    })
  })

  it('preserves existing reference indices, including repeated inputs', () => {
    const document = { type: 'document', id: 'doc-1' }
    expect(withPendingConversationRefs('[document](reference#1)', [document, document], [task, task])).toEqual({
      body: '[document](reference#1) [task](reference#2)',
      refs: [document, document, task],
    })
  })

  it('does not add a task already referenced in the composer', () => {
    expect(withPendingConversationRefs('[task](reference#0)', [task], [task])).toEqual({
      body: '[task](reference#0)',
      refs: [task],
    })
  })
})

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
