import type { HabitDetail, SkillSource } from '@/api/knowledge'
import { habitDisplayName } from './habitDisplayName'

export function skillSourcePath(path: string, habitId: string) {
  return `${path}?${new URLSearchParams({ source: habitId })}`
}

export function skillSourceVersions(source: SkillSource, habit: HabitDetail) {
  // latest_content_seq counts proposals too. Only the confirmed pointer defines "current".
  const current = habit.revisions.find(revision => revision.revision_id === habit.current_revision_id &&
    revision.classification === 'current_confirmed')
  const covered = habit.revisions.find(revision => revision.content_seq === source.content_seq &&
    (revision.classification === 'historical_confirmed' || revision === current))
  return {
    covered,
    current,
    label: habitDisplayName(habit),
    archived: habit.archived_at !== null,
  }
}
