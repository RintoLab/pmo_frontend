export const implicitShortcuts: readonly string[] = ['K', 'Shift+K', 'Shift+F']

// The recorder stores named keys in uppercase. ARIA uses their KeyboardEvent.key spelling.
const namedKeys = new Map([
  'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'Backspace', 'CapsLock', 'Delete',
  'End', 'Enter', 'Home', 'Insert', 'NumLock', 'PageDown', 'PageUp', 'Pause', 'PrintScreen',
  'ScrollLock', 'Space', 'Tab',
].map(key => [key.toUpperCase(), key]))

export function shortcutAriaKeys(shortcut: string): string | undefined {
  if (implicitShortcuts.includes(shortcut)) return `Control+${shortcut} Meta+${shortcut}`
  const match = /^(Ctrl\+)?(Meta\+)?(Alt\+)?(Shift\+)?(\S+)$/.exec(shortcut)
  if (!match) return undefined
  const [, control, meta, alt, shift, key] = match
  if (!(control || meta || alt)) return undefined

  // Plus is the delimiter in ARIA, so a literal plus key needs its named form.
  const ariaKey = key === '+' ? 'Plus' : namedKeys.get(key.toUpperCase())
    ?? (/^(?:F(?:[1-9]|1\d|2[0-4])|\P{C})$/u.test(key) ? key : undefined)
  if (ariaKey) return [control && 'Control', meta && 'Meta', alt && 'Alt', shift && 'Shift', ariaKey].filter(Boolean).join('+')
}
