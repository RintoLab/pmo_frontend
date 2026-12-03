import { describe, expect, it } from 'vitest'
import { isolatedPreviewOrigin, readSketchbook } from './sketchbook'

it('takes only complete, top-level named HTML fences, in order, keeping all other Markdown static', () => {
  const embedded = '````md\n```html title="example"\nnot a design\n```\n````'
  const unnamed = '```html\nstatic\n```'
  const incomplete = '~~~html title="unfinished"\npartial\n~~'
  const text = [embedded, '```html title="A"\nfirst\n```', unnamed, "~~~html title='B'\nsecond\n~~~~", incomplete].join('\r\n\r\n')
  const result = readSketchbook(text)
  expect(result.designs).toEqual([{ title: 'A', html: 'first' }, { title: 'B', html: 'second' }])
  for (const other of [embedded, unnamed, incomplete]) expect(result.markdown).toContain(other)
  expect(result.markdown).not.toMatch(/first|second/)
})

describe('preview trust boundary', () => {
  const parent = 'https://pmo.example.org'
  it.each([undefined, '', '/preview', parent, `${parent}:444`, 'https://example.org', 'https://sketch.example.org',
    'https://sketch.example.org.', 'http://sketch.example.net', 'data:text/html,hi', 'https://user@sketch.example.net',
    'https://sketch.example.net/path', 'https://sketch.example.net?q', 'https://sketch.example.net#x'])('disables %s', value => {
    expect(isolatedPreviewOrigin(value, parent)).toBeNull()
  })
  it('accepts a separate HTTPS site or distinct loopback hosts', () => {
    expect(isolatedPreviewOrigin('https://sketch.example.net', parent)).toBe('https://sketch.example.net')
    expect(isolatedPreviewOrigin('http://localhost:4174', 'http://127.0.0.1:5173')).toBe('http://localhost:4174')
    expect(isolatedPreviewOrigin('http://localhost:4174', 'http://localhost:5173')).toBeNull()
  })
})
