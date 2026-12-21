import { expect, it } from 'vitest'
import {
  applyMarkdownTextareaEdit, confirmDraftBase, draftSaveInput, editDraft, markDraftConflict, markDraftUnknown,
  showConflictVersion, startDraftEditor, type DraftSnapshot,
} from './businessDraftEditor'

function snapshot(version: number): DraftSnapshot {
  return {
    revision: { source: 'draft_book_item', bookId: 'book', itemId: 'item', revisionId: `r${version}`, version },
    content: { title: `Title ${version}`, markdown: `Version ${version}\r\n` },
  }
}

it('copies old contents without borrowing their base and confirms an explicit rebase without submitting', () => {
  const r2 = snapshot(2), r5 = snapshot(5), r6 = snapshot(6), r7 = snapshot(7)
  const editor = startDraftEditor(r5, r2)!
  expect(editor.source).toBe(r2.revision)
  expect(draftSaveInput(editor)).toEqual({ base_version: 5, ...r2.content })
  const conflict = showConflictVersion(markDraftConflict(editor), r6)
  expect(draftSaveInput(conflict)).toBeNull()
  const edited = editDraft(conflict, { title: 'merged title', markdown: 'merged\r\n' })
  const nextHead = showConflictVersion(edited, r7)
  expect(confirmDraftBase(nextHead, r6)).toBe(nextHead)
  const merged = confirmDraftBase(edited, r6)
  expect(merged.source).toBe(r2.revision)
  expect(draftSaveInput(merged)).toEqual({ base_version: 6, ...edited.input })
  expect(draftSaveInput(markDraftConflict(merged))).toBeNull()
})

it('preserves original CRLF on a title-only patch and distinguishes clear from omission', () => {
  const base = snapshot(5)
  const editor = startDraftEditor(base)!
  expect(draftSaveInput(editDraft(editor, { ...editor.input, title: ' title ' }))).toEqual({ base_version: 5, title: 'title' })
  expect(draftSaveInput(editDraft(editor, { ...editor.input, markdown: '' }))).toEqual({ base_version: 5, markdown: '' })
  expect(draftSaveInput(markDraftUnknown(editor))).toBeNull()
})

it('preserves untouched CRLF and CR when editing normalized textarea values', () => {
  expect(applyMarkdownTextareaEdit('甲🙂\r\n乙\r丙', '甲🙂\n乙\n丙')).toBe('甲🙂\r\n乙\r丙')
  expect(applyMarkdownTextareaEdit('甲🙂\r\n乙\r丙', '甲🙂\n改\n丙')).toBe('甲🙂\r\n改\r丙')
  expect(applyMarkdownTextareaEdit('甲🙂\r\n乙\r丙', '新增\n甲🙂\n乙\n丙')).toBe('新增\n甲🙂\r\n乙\r丙')
})

it('will not start or confirm a draft using another business object', () => {
  const first = snapshot(1), second = snapshot(2)
  const wrong = { ...second, revision: { ...second.revision, bookId: 'other-book' } }
  expect(startDraftEditor(first, wrong)).toBeNull()
  const conflict = markDraftConflict(startDraftEditor(first)!)
  expect(showConflictVersion(conflict, wrong)).toBe(conflict)
})
