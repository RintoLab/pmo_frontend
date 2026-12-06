import { describe, expect, it } from 'vitest'
import type { HabitDetail, SkillSource } from '@/api/knowledge'
import { skillSourceVersions } from './skillSourceVersions'

type Revision = HabitDetail['revisions'][number]
const version = (content_seq: number, classification: Revision['classification']): Revision => ({
  content_seq, classification, revision_id: `r${content_seq}`, proposed_at: '2026-12-06T00:00:00Z',
  body: `Original text of v${content_seq}`,
})
const v2 = version(2, 'historical_confirmed')
const v3 = version(3, 'historical_confirmed')
const v4 = version(4, 'current_confirmed')
const v5 = version(5, 'current_pending')
const source: SkillSource = {
  habit_id: 'h', content_seq: 2, fully_covered: true, latest_content_seq: 5, review_needed: true,
}
const habit: HabitDetail = {
  id: 'h', body: v4.body, content_seq: 4, reference: null,
  registered_at: '2026-12-06T00:00:00Z', registered_via: { channel: 'mcp' },
  archived_at: null, archived_by: null, confirmed_at: '2026-12-06T00:00:00Z', confirmed_by: null,
  current_revision_id: 'r4', pending_revision_id: 'r5', revisions: [v5, v3, v2, v4], skills: [],
}

describe('skill source versions', () => {
  it('uses the exact covered sequence and confirmed pointer, not adjacent history or latest proposal', () => {
    expect(skillSourceVersions(source, habit)).toMatchObject({ covered: v2, current: v4, label: v4.body })
  })

  it('does not manufacture historical text when there is no confirmed snapshot at the covered sequence', () => {
    const result = skillSourceVersions(source, { ...habit, revisions: [v5, { ...v2, classification: 'rejected' }, v3, v4] })
    expect(result.covered).toBeUndefined()
    expect(result.current).toBe(v4)
  })

  it('does not substitute the preferred body or pending pointer if there is no current version', () => {
    const result = skillSourceVersions(source, { ...habit, current_revision_id: null, body: v5.body })
    expect(result.covered).toBe(v2)
    expect(result.current).toBeUndefined()
  })

  it('preserves archiving as metadata with the same confirmed body on both sides', () => {
    expect(skillSourceVersions({ ...source, content_seq: 4, review_needed: false }, {
      ...habit, archived_at: '2026-12-06T00:00:00Z',
    })).toMatchObject({ archived: true, covered: v4, current: v4 })
  })
})
