import { describe, expect, it } from 'vitest'
import { getTheme } from '@/theme/themes'
import {
  getCodeThemeOption,
  isCodeThemeId,
  resolveShikiTheme,
} from './codeThemes'

describe('codeThemes', () => {
  it('validates known ids', () => {
    expect(isCodeThemeId('auto')).toBe(true)
    expect(isCodeThemeId('dracula')).toBe(true)
    expect(isCodeThemeId('nope')).toBe(false)
  })

  it('falls back unknown ids to auto', () => {
    expect(getCodeThemeOption('nope').id).toBe('auto')
  })

  it('auto follows app theme companion (not just scheme)', () => {
    expect(resolveShikiTheme('auto', getTheme('dracula'))).toBe('dracula')
    expect(resolveShikiTheme('auto', getTheme('nord'))).toBe('nord')
    expect(resolveShikiTheme('auto', getTheme('solarized'))).toBe('solarized-light')
    expect(resolveShikiTheme('auto', getTheme('catppuccin-mocha'))).toBe(
      'catppuccin-mocha',
    )
    expect(resolveShikiTheme('auto', getTheme('gruvbox'))).toBe('gruvbox-dark-medium')
    expect(resolveShikiTheme('auto', getTheme('tokyo-night'))).toBe('tokyo-night')
  })

  it('auto falls back by scheme for unlisted app themes', () => {
    const fake = { id: 'unknown-x', labelKey: 'theme.name.light' as const, scheme: 'dark' as const }
    expect(resolveShikiTheme('auto', fake)).toBe('one-dark-pro')
  })

  it('explicit override wins over companion', () => {
    expect(resolveShikiTheme('github-light', getTheme('dracula'))).toBe('github-light')
    expect(resolveShikiTheme('dracula', getTheme('light'))).toBe('dracula')
  })
})
