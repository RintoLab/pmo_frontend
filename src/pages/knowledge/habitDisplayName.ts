import type { Habit } from '@/api/knowledge'
import { inlineMarkdownText } from '@/lib/inlineMarkdownTokens'
import { parseMarkdownSegments } from '@/lib/markdownSegments'

type DisplayHabit = Pick<Habit, 'id' | 'body'>

/** The Habit library list exposes the preferred body, not the revision subject. */
export function habitDisplaySummary({ id, body }: DisplayHabit) {
  const fallback = { format: 'plain', text: id, label: id } as const
  const first = parseMarkdownSegments(body)[0]
  if (!first) return fallback
  if (first.kind === 'code') {
    const text = first.content.split('\n')[1]?.replace(/^\s*(`{3,}|~{3,})\s*$/, '').trim()
    return text ? { format: 'code', text, label: text } as const : fallback
  }
  let line = first.content.split('\n', 1)[0]
  if (first.kind === 'list') line = line.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '')
  if (first.kind === 'quote') line = line.replace(/^\s*>\s?/, '')
  if (first.kind === 'table') line = line.trim().replace(/^\|\s*|\s*\|$/g, '').replace(/\s*\|\s*/g, ' · ')
  const label = inlineMarkdownText(line).trim()
  return label ? { format: 'markdown', text: line.trim(), label } as const : fallback
}

export function habitDisplayName(habit: DisplayHabit) {
  return habitDisplaySummary(habit).label
}

export function habitBreadcrumbName(habit: DisplayHabit) {
  return Array.from(habitDisplayName(habit)).slice(0, 80).join('')
}
