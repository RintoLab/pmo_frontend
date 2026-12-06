import type { Habit } from '@/api/knowledge'
import { parseMarkdownSegments } from '@/lib/markdownSegments'

/** The Habit library list exposes the preferred body, not the revision subject. */
export function habitDisplayName({ id, body }: Pick<Habit, 'id' | 'body'>) {
  const first = parseMarkdownSegments(body)[0]
  if (!first) return id
  if (first.kind === 'code') return first.content.split('\n')[1]?.replace(/^\s*(`{3,}|~{3,})\s*$/, '').trim() || id
  let line = first.content.split('\n', 1)[0]
  if (first.kind === 'list') line = line.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '')
  if (first.kind === 'quote') line = line.replace(/^\s*>\s?/, '')
  if (first.kind === 'table') line = line.trim().replace(/^\|\s*|\s*\|$/g, '').replace(/\s*\|\s*/g, ' · ')
  // Labels are plain text (including in the breadcrumb and tooltips).
  return line.replace(/`([^`]+)`|!?\[([^\]\n]+)\]\([^)\s]+\)|\*\*([^*]+)\*\*|__([^_]+)__|~~([^~]+)~~|\*([^*\n]+)\*/g,
    (_token, code, link, bold, strong, strike, italic) => code ?? link ?? bold ?? strong ?? strike ?? italic).trim() || id
}
