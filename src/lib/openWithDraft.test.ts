import { expect, it, vi } from 'vitest'
import { appendBusinessLink, openWithDraft, type ExistingComposer } from './openWithDraft'

const composer = { generation: 1, inputGeneration: 1, sessionId: 'topic-a', text: '' }
const link = { href: 'https://example.test/worksets/book/documents/item?revision=r2', targetKey: 'book/item/r2', authorizationGeneration: 2 }

it('does nothing without a usable existing composer', async () => {
  const authorize = vi.fn()
  const confirmAppend = vi.fn()
  const append = vi.fn()
  expect(await openWithDraft({ snapshot: () => null, append }, { authorize, confirmAppend })).toBe('unavailable')
  expect(authorize).not.toHaveBeenCalled()
  expect(append).not.toHaveBeenCalled()
})

it('checks authorization before and after and pre-fills an empty composer without asking or sending', async () => {
  const authorize = vi.fn().mockResolvedValue(link)
  const confirmAppend = vi.fn()
  const append = vi.fn().mockReturnValue(true)
  expect(await openWithDraft({ snapshot: () => composer, append }, { authorize, confirmAppend })).toBe('prefilled')
  expect(authorize).toHaveBeenCalledTimes(2)
  expect(confirmAppend).not.toHaveBeenCalled()
  expect(append).toHaveBeenCalledExactlyOnceWith(composer, link)
})

it('appends the link on its own line only with consent, preserving all existing bytes', async () => {
  const used = { ...composer, text: '  keep this text  ' }
  const append = vi.fn().mockReturnValue(true)
  const authorize = vi.fn().mockResolvedValue(link)
  const confirmAppend = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true)
  const host = { snapshot: () => used, append }
  expect(await openWithDraft(host, { authorize, confirmAppend })).toBe('cancelled')
  expect(append).not.toHaveBeenCalled()
  expect(await openWithDraft(host, { authorize, confirmAppend })).toBe('prefilled')
  expect(appendBusinessLink(used.text, link.href)).toBe(`${used.text}\n${link.href}`)
  expect(appendBusinessLink('abc\n', link.href)).toBe(`abc\n${link.href}`)
})

it('does not append after the conversation, input generation, authorization, or target changes', async () => {
  const append = vi.fn()
  for (const changed of [{ generation: 2 }, { sessionId: 'topic-b' }, { inputGeneration: 2 }]) {
    let live: ExistingComposer = composer
    const authorize = vi.fn().mockResolvedValue(link)
    const confirmAppend = vi.fn()
    const snapshot = () => live
    const result = openWithDraft({ snapshot, append }, { authorize, confirmAppend })
    live = { ...composer, ...changed }
    expect(await result).toBe('changed')
  }
  for (const after of [null, { ...link, authorizationGeneration: 3 }, { ...link, targetKey: 'book/item/r3' }]) {
    const authorize = vi.fn().mockResolvedValueOnce(link).mockResolvedValueOnce(after)
    expect(await openWithDraft({ snapshot: () => composer, append }, { authorize, confirmAppend: vi.fn() })).toBe('changed')
  }
  expect(append).not.toHaveBeenCalled()
})
