import type { ReactNode } from 'react'

export type AnnotationAttachmentPickerTarget = {
  mode: 'new' | 'edit' | 'reply' | 'edit-reply'
  annotationId?: string
  replyId?: string
  onInsert: (text: string) => void
  disabled?: boolean
}

export type AnnotationAttachmentPickerRenderer = (
  target: AnnotationAttachmentPickerTarget,
) => ReactNode

export function appendAttachmentMarkdown(current: string, snippet: string): string {
  const clean = snippet.trim()
  if (!clean) return current
  if (!current.trim()) return clean
  return current.endsWith('\n') ? `${current}${clean}` : `${current}\n${clean}`
}
