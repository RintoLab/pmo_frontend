import type { HabitDetail, SkillSource } from '@/api/knowledge'

export function skillSourcePath(path: string, habitId: string) {
  return `${path}?${new URLSearchParams({ source: habitId })}`
}

export function skillSourceVersions(source: SkillSource, habit: HabitDetail) {
  // latest_content_seq counts proposals too. Only the confirmed pointer defines "current".
  const current = habit.revisions.find(revision => revision.revision_id === habit.current_revision_id &&
    revision.classification === 'current_confirmed')
  const covered = habit.revisions.find(revision => revision.content_seq === source.content_seq &&
    (revision.classification === 'historical_confirmed' || revision === current))
  const subject = [current?.subject, covered?.subject]
    .find(value => typeof value === 'string' && value.trim())?.trim()
  const excerpt = (current?.body || covered?.body)?.trim().split(/\r?\n/, 1)[0]
  return {
    covered,
    current,
    label: subject || excerpt?.replace(/^#{1,6}\s+/, '') || source.habit_id,
    archived: habit.archived_at !== null,
  }
}
