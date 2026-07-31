import { describe, expect, it } from 'vitest'
import { getThemeCompanion, THEME_COMPANIONS } from './companions'
import { THEMES } from './themes'

describe('theme companions', () => {
  it('every registered app theme has a companion entry', () => {
    for (const theme of THEMES) {
      expect(THEME_COMPANIONS[theme.id], `${theme.id} missing companion`).toBeDefined()
      const c = getThemeCompanion(theme)
      expect(c.code).toBeTruthy()
      expect(c.mermaid).toBeTruthy()
    }
  })

  it('falls back by scheme when id is unknown', () => {
    expect(
      getThemeCompanion({ id: 'nope', labelKey: 'theme.name.light', scheme: 'light' }),
    ).toEqual({ code: 'github-light', mermaid: 'default' })
    expect(
      getThemeCompanion({ id: 'nope', labelKey: 'theme.name.dark', scheme: 'dark' }),
    ).toEqual({ code: 'one-dark-pro', mermaid: 'dark' })
  })
})
