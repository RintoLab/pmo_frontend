import { sameRevision, type RevisionIdentity } from './businessRevision'

export type DraftInput = Readonly<{ title: string; markdown: string }>
export type DraftSnapshot = Readonly<{ revision: RevisionIdentity; content: DraftInput }>

export type DraftEditor = Readonly<{
  source: RevisionIdentity
  base: DraftSnapshot
  input: DraftInput
} & (
  | { stage: 'editing' }
  | { stage: 'conflict'; latest?: DraftSnapshot }
  | { stage: 'unknown' }
)>

function sameItem(a: RevisionIdentity, b: RevisionIdentity) {
  return a.source === b.source && a.bookId === b.bookId && a.itemId === b.itemId
}

export function startDraftEditor(current: DraftSnapshot, copyFrom = current): DraftEditor | null {
  if (!sameItem(current.revision, copyFrom.revision)) return null
  return { stage: 'editing', source: copyFrom.revision, base: current, input: copyFrom.content }
}

export function editDraft(editor: DraftEditor, input: DraftInput): DraftEditor {
  return { ...editor, input }
}

/** Map one textarea edit back onto the original source without rewriting untouched CRLF/CR. */
export function applyMarkdownTextareaEdit(previous: string, next: string): string {
  if (!previous.includes('\r')) return next
  const displayed = previous.replace(/\r\n?/g, '\n')
  if (displayed === next) return previous
  let left = 0
  let right = 0
  while (left < displayed.length && left < next.length && displayed[left] === next[left]) left++
  while (right < displayed.length - left && right < next.length - left && displayed[displayed.length - right - 1] === next[next.length - right - 1]) right++
  let original = 0
  let prefixEnd = 0
  let suffixStart = 0
  const displayEnd = displayed.length - right
  for (let offset = 0; offset <= displayEnd; offset++) {
    if (offset === left) prefixEnd = original
    if (offset === displayEnd) { suffixStart = original; break }
    original += previous[original] === '\r' && previous[original + 1] === '\n' ? 2 : 1
  }
  return previous.slice(0, prefixEnd) + next.slice(left, next.length - right) + previous.slice(suffixStart)
}

export function markDraftConflict(editor: DraftEditor): DraftEditor {
  const { source, base, input } = editor
  return { source, base, input, stage: 'conflict' }
}

export function markDraftUnknown(editor: DraftEditor): DraftEditor {
  const { source, base, input } = editor
  return { source, base, input, stage: 'unknown' }
}

export function showConflictVersion(editor: DraftEditor, latest: DraftSnapshot): DraftEditor {
  if (editor.stage !== 'conflict' || !sameItem(editor.base.revision, latest.revision) || latest.revision.version <= editor.base.revision.version) return editor
  return { ...editor, latest }
}

/** The confirmed side must still be the exact latest snapshot shown; this never sends a write. */
export function confirmDraftBase(editor: DraftEditor, shown: DraftSnapshot): DraftEditor {
  if (editor.stage !== 'conflict' || !editor.latest || !sameRevision(editor.latest.revision, shown.revision)) return editor
  return { source: editor.source, base: editor.latest, input: editor.input, stage: 'editing' }
}

export function draftSaveInput(editor: DraftEditor): (Partial<DraftInput> & { base_version: number }) | null {
  if (editor.stage !== 'editing') return null
  // Don't reconstruct unchanged source through a textarea that normalizes CRLF.
  const title = editor.input.title.trim()
  return {
    base_version: editor.base.revision.version,
    ...(title !== editor.base.content.title ? { title } : {}),
    ...(editor.input.markdown !== editor.base.content.markdown ? { markdown: editor.input.markdown } : {}),
  }
}
