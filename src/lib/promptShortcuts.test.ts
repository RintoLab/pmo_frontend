import { describe, expect, it } from 'vitest'
import { shownPromptShortcuts } from '@/lib/promptShortcuts'
import type { PromptShortcut } from '@/types/promptShortcuts'

function shortcut(
  id: string,
  resource_type: PromptShortcut['resource_type'],
): PromptShortcut {
  return {
    id,
    key: `key-${id}`,
    resource_type,
    label: id,
    icon: null,
    prompt: id,
    default_prompt: null,
    inserted_at: '2026-09-05T00:00:00Z',
    updated_at: '2026-09-05T00:00:00Z',
  }
}

describe('shownPromptShortcuts', () => {
  const shortcuts = [
    shortcut('empty', null),
    shortcut('document-1', 'document'),
    shortcut('annotation', 'annotation'),
    shortcut('document-2', 'document'),
  ]

  it('shows only null-scoped shortcuts when there are no references', () => {
    expect(shownPromptShortcuts(shortcuts, []).map((item) => item.id)).toEqual(['empty'])
  })

  it('uses the union of referenced types and preserves server order', () => {
    expect(
      shownPromptShortcuts(shortcuts, [
        { type: 'annotation' },
        { type: 'document' },
        { type: 'document' },
      ]).map((item) => item.id),
    ).toEqual(['document-1', 'annotation', 'document-2'])
  })
})
