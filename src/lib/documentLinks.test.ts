import { describe, expect, it, vi } from 'vitest'
import type { ComposerResourceRef } from '@/components/chat/ResourceMentionMenu'
import { documentIdFromLink, findDocumentLinks, replaceDocumentLinks } from '@/lib/documentLinks'
import { compactInlineRefs, inlineRefToken, removeInlineRef } from '@/lib/inlineRefs'

vi.mock('@/config', () => ({
  config: { resourceLinkAllowedHosts: ['pmo.kenton.wang', 'localhost'] },
}))

const id = '01a01f98-ae8f-7585-8265-8833df4762b4'
const otherId = '01a01f98-ae8f-7585-8265-8833df4762b5'
const url = `https://pmo.kenton.wang/documents/${id}`
const document: ComposerResourceRef = {
  key: `document:${id}`, type: 'document', id, title: '需求文档', ref: { type: 'document', id },
}
const resolved = new Map([[id, document]])

describe('document links in chat', () => {
  it.each([
    url,
    `http://localhost:5173/documents/${id}/?block=block-1#contents`,
    `/documents/${id}/review`,
    `rinto://document/${id}`,
    `https://pmo.kenton.wang/documents/${id.toUpperCase()}`,
  ])('recognizes a document from an allowed deployment: %s', (value) => {
    expect(documentIdFromLink(value)).toBe(id)
  })

  it.each([
    'https://example.com/guide',
    `https://pmo.kenton.wang/projects/example/documents/${id}`,
    `/projects/example/documents/${id}`,
    'https://pmo.kenton.wang/documents/not-an-id',
    `https://pmo.kenton.wang/documents/${id}/proposals/${otherId}`,
    `https://pmo.kenton.wang/documents/${id}extra`,
    `https://user:password@pmo.kenton.wang/documents/${id}`,
    `ftp://example.com/documents/${id}`,
    `rinto://annotation/${id}`,
    `javascript:/documents/${id}`,
  ])('leaves unsupported links untouched: %s', (value) => {
    expect(findDocumentLinks(value)).toEqual([])
    expect(replaceDocumentLinks(value, [], resolved, value.length).content).toBe(value)
  })

  it('converts multiple URL formats and preserves surrounding punctuation and text', () => {
    const content = `参考${url}，以及[需求](${url}?block=abc)\n<rinto://document/${id}>。`
    const result = replaceDocumentLinks(content, [], resolved, content.length)
    const token = inlineRefToken(0, 'document')
    expect(result).toEqual({ content: `参考${token}，以及${token}\n${token}。`, refs: [document], caret: `参考${token}，以及${token}\n${token}。`.length })
  })

  it('keeps unavailable documents and external URLs literal while resolving valid ones', () => {
    const missing = `https://pmo.kenton.wang/documents/${otherId}`
    const content = `${missing} ${url}. https://example.com/guide`
    expect(replaceDocumentLinks(content, [], new Map([...resolved, [otherId, null]]), 0))
      .toEqual({ content: `${missing} ${inlineRefToken(0, 'document')}. https://example.com/guide`, refs: [document], caret: 0 })
  })

  it('keeps off-list URLs literal even when the same document has already resolved', () => {
    const external = `https://other.example.com/documents/${id}`
    const lookalike = `https://pmo.kenton.wang.evil.example/documents/${id}`
    const content = `${external} ${url} [外部链接](${lookalike})`
    expect(findDocumentLinks(content).map((link) => content.slice(link.start, link.end))).toEqual([url])
    expect(replaceDocumentLinks(content, [], resolved, content.length).content).toBe(
      `${external} ${inlineRefToken(0, 'document')} [外部链接](${lookalike})`,
    )
  })

  it('reuses @ references, preserves ref order on submission and supports removal', () => {
    const requirement: ComposerResourceRef = {
      key: 'requirement:req-1', type: 'requirement', id: 'req-1', title: 'Example', ref: { type: 'requirement', id: 'req-1' },
    }
    const content = `${url} ${inlineRefToken(0, 'requirement')} ${url}`
    const result = replaceDocumentLinks(content, [requirement, document], resolved, content.length)
    expect(result.refs).toEqual([requirement, document])
    const compacted = compactInlineRefs(result.content, result.refs)
    expect(compacted.refs.map((item) => item.ref)).toEqual([document.ref, requirement.ref])
    expect(compacted.content).toBe(`${inlineRefToken(0, 'document')} ${inlineRefToken(1, 'requirement')} ${inlineRefToken(0, 'document')}`)
    expect(removeInlineRef(compacted.content, 0)).toBe(` ${inlineRefToken(0, 'requirement')} `)
  })

  it('keeps inline code and fenced code literal', () => {
    const content = `\`${url}\`\n\`\`\`text\n${url}\n\`\`\``
    expect(findDocumentLinks(content)).toEqual([])
  })

  it('preserves a caret before a link and moves one inside a link after the chip', () => {
    const content = `前 ${url} 后`
    expect(replaceDocumentLinks(content, [], resolved, 1).caret).toBe(1)
    expect(replaceDocumentLinks(content, [], resolved, 10).caret).toBe(2 + inlineRefToken(0, 'document').length)
  })

  it('applies completed lookups to the latest draft without restoring removed links', () => {
    const latestContent = `新增说明 ${url} 继续输入的内容`
    const token = inlineRefToken(0, 'document')
    expect(replaceDocumentLinks(latestContent, [], resolved, latestContent.length)).toEqual({
      content: `新增说明 ${token} 继续输入的内容`,
      refs: [document],
      caret: `新增说明 ${token} 继续输入的内容`.length,
    })
    expect(replaceDocumentLinks('链接已删除', [], resolved, 5)).toEqual({
      content: '链接已删除', refs: [], caret: 5,
    })
  })

  it('keeps the caret between different links and submits refs in appearance order', () => {
    const otherDocument: ComposerResourceRef = {
      key: `document:${otherId}`, type: 'document', id: otherId, title: '第二份文档',
      ref: { type: 'document', id: otherId },
    }
    const firstPart = `${url} 说明 `
    const content = `${firstPart}/documents/${otherId}`
    const result = replaceDocumentLinks(
      content, [], new Map([[otherId, otherDocument], [id, document]]), firstPart.length,
    )
    expect(result.caret).toBe(`${inlineRefToken(0, 'document')} 说明 `.length)
    const submitted = compactInlineRefs(result.content, result.refs)
    expect(submitted.content).toBe(`${inlineRefToken(0, 'document')} 说明 ${inlineRefToken(1, 'document')}`)
    expect(submitted.refs.map((item) => item.ref)).toEqual([document.ref, otherDocument.ref])
  })
})
