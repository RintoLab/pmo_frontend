import { describe, expect, it } from 'vitest'
import { getTheme } from '@/theme/themes'
import {
  getMermaidThemeOption,
  isMermaidThemeId,
  resolveMermaidTheme,
} from './mermaidThemes'

describe('mermaidThemes', () => {
  it('validates known ids', () => {
    expect(isMermaidThemeId('auto')).toBe(true)
    expect(isMermaidThemeId('forest')).toBe(true)
    expect(isMermaidThemeId('neo-dark')).toBe(true)
    expect(isMermaidThemeId('nope')).toBe(false)
  })

  it('falls back unknown ids to auto', () => {
    expect(getMermaidThemeOption('nope').id).toBe('auto')
  })

  it('auto follows app theme companion', () => {
    expect(resolveMermaidTheme('auto', getTheme('light'))).toBe('default')
    expect(resolveMermaidTheme('auto', getTheme('solarized'))).toBe('neutral')
    expect(resolveMermaidTheme('auto', getTheme('gruvbox-light'))).toBe('forest')
    expect(resolveMermaidTheme('auto', getTheme('dracula'))).toBe('dark')
    expect(resolveMermaidTheme('auto', getTheme('nord'))).toBe('dark')
  })

  it('explicit override wins over companion', () => {
    expect(resolveMermaidTheme('forest', getTheme('dracula'))).toBe('forest')
    expect(resolveMermaidTheme('dark', getTheme('light'))).toBe('dark')
  })
})
