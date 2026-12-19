import { describe, expect, it, vi } from 'vitest'
import type { CasePeerItem, CaseSummary } from '@/api/cases'
import { LinkTargetPickerController } from './linkTargetPickerController'

const sourceCase = '01a28e00-0000-7000-8000-0000000000c0'
const peerCase1 = '01a28e00-0000-7000-8000-0000000000c1'
const peerCase2 = '01a28e00-0000-7000-8000-0000000000c2'
const peerCase3 = '01a28e00-0000-7000-8000-0000000000c3'
const factId = '01a28e00-0000-7000-8000-0000000000f1'
const edgeId = '01a28e00-0000-7000-8000-0000000000e1'

const summaries: CaseSummary[] = [
  { id: sourceCase, title: 'Self case', pending_delete: false, conditions: 'c', decision: 'd', rationale: 'r', truncated_fields: [] },
  { id: peerCase1, title: 'Reverse linked', pending_delete: true, conditions: 'c', decision: 'd', rationale: 'r', truncated_fields: [] },
  { id: peerCase2, title: 'Different kind linked', pending_delete: false, conditions: 'c', decision: 'd', rationale: 'r', truncated_fields: [] },
  { id: peerCase3, title: 'Available peer', pending_delete: true, conditions: 'c', decision: 'd', rationale: 'r', truncated_fields: [] },
]

const existingPeers: CasePeerItem[] = [
  {
    edge_id: edgeId,
    target_id: peerCase1,
    target_kind: 'case',
    direction: 'inbound',
    kind: 'supplements',
    display_title: 'Reverse linked',
    pending_delete: true,
    created_at: '2026-12-19T12:00:00Z',
  },
  {
    edge_id: edgeId,
    target_id: peerCase2,
    target_kind: 'case',
    direction: 'outbound',
    kind: 'supplements',
    display_title: 'Different kind linked',
    pending_delete: false,
    created_at: '2026-12-19T12:00:00Z',
  },
]

describe('LinkTargetPickerController', () => {
  it('queries unarchived facts/habits and filters locally, preserving candidate-only records', async () => {
    const listKnowledge = vi.fn().mockResolvedValue({
      tab: 'fact',
      labels: [],
      records: [{
        id: factId,
        subject: 'Use pnpm lockfile',
        applies_to: 'pmo_frontend',
        current_revision_id: null,
        archived_at: null,
        archived_by: null,
        registered_via: { channel: 'web' },
        current: null,
        pending: [{ id: 'rev-1' }],
        history: [],
      }],
    })
    const ctrl = new LinkTargetPickerController('fact', {}, {
      listKnowledge,
      listCases: vi.fn(),
      searchCases: vi.fn(),
    })

    await ctrl.load()
    expect(listKnowledge).toHaveBeenCalledWith('fact', { archived: false }, expect.any(AbortSignal))
    expect(ctrl.getState().options).toEqual([{
      id: factId,
      shortId: factId.slice(0, 8),
      targetKind: 'fact',
      title: 'Use pnpm lockfile',
      subtitle: 'pmo_frontend',
      badges: ['pending'],
      alreadyLinked: false,
      disabledReason: null,
    }])

    ctrl.setQuery('unrelated')
    expect(ctrl.getState().options).toEqual([])
    ctrl.setQuery('pnpm')
    expect(ctrl.getState().options).toHaveLength(1)
    ctrl.dispose()
  })

  it('marks self_link, reverse_edge_exists, different_kind_exists, and pending_delete on Case picks', async () => {
    const listCases = vi.fn().mockResolvedValue({ items: summaries, next_cursor: 'next-1' })
    const searchCases = vi.fn().mockResolvedValue({ items: [summaries[3]], next_cursor: null })

    const ctrl = new LinkTargetPickerController(
      'case',
      { sourceCaseId: sourceCase, relationKind: 'replaces', existingCasePeers: existingPeers },
      { listKnowledge: vi.fn(), listCases, searchCases },
    )

    await ctrl.load()
    expect(ctrl.getState().options.map((o) => [o.id, o.disabledReason, o.badges])).toEqual([
      [sourceCase, 'self_link', []],
      [peerCase1, 'reverse_edge_exists', ['pending_delete']],
      [peerCase2, 'different_kind_exists', []],
      [peerCase3, null, ['pending_delete']],
    ])

    ctrl.setQuery('Available')
    await vi.waitFor(() => expect(searchCases).toHaveBeenCalled())
    expect(ctrl.getState().options.map((o) => o.id)).toEqual([peerCase3])
    ctrl.dispose()
  })
})
