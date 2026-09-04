import type { PromptShortcut } from '@/types/promptShortcuts'

export function shownPromptShortcuts(
  shortcuts: readonly PromptShortcut[],
  references: ReadonlyArray<{ type: string }>,
): PromptShortcut[] {
  const types = new Set(references.map((reference) => reference.type))
  return shortcuts.filter((shortcut) =>
    shortcut.resource_type === null
      ? types.size === 0
      : types.has(shortcut.resource_type),
  )
}
