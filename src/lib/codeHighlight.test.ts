import { describe, expect, it } from 'vitest'
import { highlightCode, resolveBundledLang } from './codeHighlight'

describe('resolveBundledLang', () => {
  it('normalizes case and trims', () => {
    expect(resolveBundledLang('  Elixir ')).toBe('elixir')
    expect(resolveBundledLang('TypeScript')).toBe('typescript')
  })

  it('rejects empty or invalid markers', () => {
    expect(resolveBundledLang('')).toBeNull()
    expect(resolveBundledLang('   ')).toBeNull()
    expect(resolveBundledLang('../evil')).toBeNull()
    expect(resolveBundledLang('a b')).toBeNull()
  })
})

describe('highlightCode', () => {
  it('highlights a known language into colored tokens', async () => {
    const result = await highlightCode('defmodule Foo do\nend\n', 'elixir')
    expect(result).not.toBeNull()
    expect(result!.tokens.length).toBeGreaterThan(0)
    const flat = result!.tokens.flat()
    expect(flat.some((t) => t.color && t.color !== result!.fg)).toBe(true)
    expect(flat.map((t) => t.content).join('')).toContain('defmodule')
  })

  it('falls back to plaintext tokens for unknown languages', async () => {
    const result = await highlightCode('hello world', 'not-a-real-lang-xyz')
    expect(result).not.toBeNull()
    expect(result!.tokens).toEqual([
      [expect.objectContaining({ content: 'hello world' })],
    ])
  })

  it('handles empty language as plaintext', async () => {
    const result = await highlightCode('x = 1', '')
    expect(result).not.toBeNull()
    expect(result!.tokens.flat().map((t) => t.content).join('')).toBe('x = 1')
  })

  it('can highlight with a non-default theme', async () => {
    const result = await highlightCode('const x = 1', 'ts', 'github-light')
    expect(result).not.toBeNull()
    expect(result!.theme).toBe('github-light')
    expect(result!.bg.toLowerCase()).not.toBe('#282828')
  })
})
