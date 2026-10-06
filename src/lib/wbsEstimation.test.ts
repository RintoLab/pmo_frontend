import { describe, expect, it } from 'vitest'
import { parseTask } from '@/api/tasks'
import { tasksToWbsForest } from '@/lib/wbsFromTasks'
import { wbsEstimationOverlaps, wbsEstimationTargets } from '@/lib/wbsEstimation'

const rows = [
  { id: 'root', kind: 'summary' },
  { id: 'backend', parent_id: 'root', kind: 'summary' },
  { id: 'api', parent_id: 'backend' },
  { id: 'db', parent_id: 'backend', difficulty: 3 },
  { id: 'frontend', parent_id: 'root', kind: 'summary' },
  { id: 'screens', parent_id: 'frontend', estimate: { optimistic: 0, likely: 0, pessimistic: 0, expected: 0 } },
  { id: 'release', parent_id: 'root' },
  { id: 'empty', parent_id: 'root', kind: 'summary' },
]
const root = tasksToWbsForest(rows.map((row) => parseTask({
  title: row.id, project_id: 'project', requirement_id: 'req1', repo_id: 'repo-1', status: 'open', kind: 'work', ...row,
})!)).unscheduled[0]
const [backend, frontend, release, empty] = root.children

describe('WBS estimation targeting', () => {
  it('estimates a work item itself, separately for each missing field', () => {
    expect(wbsEstimationTargets(backend.children[1], 'time').map((n) => n.id)).toEqual(['db'])
    expect(wbsEstimationTargets(backend.children[1], 'difficulty')).toEqual([])
    expect(wbsEstimationTargets(frontend.children[0], 'time')).toEqual([])
    expect(wbsEstimationTargets(frontend.children[0], 'difficulty').map((n) => n.id)).toEqual(['screens'])
  })

  it('uses one batch request for a parent of work items', () => {
    expect(wbsEstimationTargets(backend, 'time').map((n) => n.id)).toEqual(['backend'])
    expect(wbsEstimationTargets(backend, 'difficulty').map((n) => n.id)).toEqual(['backend'])
  })

  it('splits higher levels into parent batches without double-estimating mixed direct work', () => {
    expect(wbsEstimationTargets(root, 'time').map((n) => n.id)).toEqual(['backend', 'release'])
    expect(wbsEstimationTargets(root, 'difficulty').map((n) => n.id)).toEqual(['backend', 'frontend', 'release'])
    const higher = { ...root, id: 'higher', children: [root] }
    expect(wbsEstimationTargets(higher, 'difficulty').map((n) => n.id)).toEqual(['backend', 'frontend', 'release'])
  })

  it('skips empty and already estimated branches', () => {
    expect(wbsEstimationTargets(empty, 'time')).toEqual([])
    expect(wbsEstimationTargets(frontend, 'time')).toEqual([])
  })

  it('detects ancestor/descendant overlap while allowing independent sibling batches', () => {
    expect(wbsEstimationOverlaps(root, backend)).toBe(true)
    expect(wbsEstimationOverlaps(backend.children[0], backend)).toBe(true)
    expect(wbsEstimationOverlaps(backend, backend)).toBe(true)
    expect(wbsEstimationOverlaps(backend, frontend)).toBe(false)
    expect(wbsEstimationOverlaps(backend, release)).toBe(false)
  })
})
