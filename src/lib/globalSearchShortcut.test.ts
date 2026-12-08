import { describe, expect, it } from 'vitest'
import { shortcutAriaKeys } from '@/lib/globalSearchShortcut'

describe('global search shortcut accessibility metadata', () => {
  it.each([
    ['K', 'Control+K Meta+K'],
    ['Shift+F', 'Control+Shift+F Meta+Shift+F'],
    ['Shift+K', 'Control+Shift+K Meta+Shift+K'],
    ['Alt+Shift+J', 'Alt+Shift+J'],
    ['Ctrl+Meta+Alt+Shift+F12', 'Control+Meta+Alt+Shift+F12'],
    ['Meta+ARROWDOWN', 'Meta+ArrowDown'],
    ['Ctrl+Space', 'Control+Space'],
    ['Ctrl++', 'Control+Plus'],
  ])('exposes %s as %s', (shortcut, expected) => {
    expect(shortcutAriaKeys(shortcut)).toBe(expected)
  })

  it.each(['', 'Ctrl+', 'Shift+J', 'Ctrl+Meta', 'Ctrl+J Meta+K', 'Alt+UNKNOWN'])(
    'omits invalid or unrecognized shortcut %j',
    (shortcut) => expect(shortcutAriaKeys(shortcut)).toBeUndefined(),
  )
})
