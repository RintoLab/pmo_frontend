import { describe, expect, it } from 'vitest'
import { matchSkillName, skillListSearch } from './skillListQuery'
import { skillSourcePath } from './skillSourceVersions'

describe('skill list filters', () => {
  const records = [
    { id: '1', name: '发布前检查 · QA', artifact_ref: 'release/preflight' },
    { id: '2', name: '交付准备', artifact_ref: 'docs/检查', body: '发布前检查' },
  ].map(skill => ({ content_seq: 1, recorded_at: '', approved: false, approved_at: null, ...skill }))

  it('matches a trimmed substring of the name only, ignoring case', () => {
    expect(matchSkillName(records, ' 检查 ')).toEqual([records[0]])
    expect(matchSkillName(records, 'qa')).toEqual([records[0]])
    expect(matchSkillName(records, 'preflight')).toEqual([])
    expect(matchSkillName(records, ' ')).toBe(records)
  })

  it('preserves both filters across detail/source links without leaking the source into the list', () => {
    const search = skillListSearch(new URLSearchParams({ q: '检查 & QA', label_id: 'label', source: 'old' }))
    expect([...new URLSearchParams(search)]).toEqual([['q', '检查 & QA'], ['label_id', 'label']])
    const withSource = skillSourcePath(`/skills/1${search}`, 'habit/2')
    const params = new URL(withSource, 'http://localhost').searchParams
    expect(params.get('source')).toBe('habit/2')
    expect(skillListSearch(params)).toBe(search)
    expect(skillListSearch(new URLSearchParams('source=habit'))).toBe('')
  })
})
