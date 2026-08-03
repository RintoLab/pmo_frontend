import { describe, expect, it } from 'vitest'
import { mockProjectWbs } from '@/api/mock/wbs'
import type { WbsNode } from '@/types/wbs'

function findById(nodes: WbsNode[], id: string): WbsNode | null {
  for (const n of nodes) {
    if (n.id === id) return n
    const hit = findById(n.children, id)
    if (hit) return hit
  }
  return null
}

describe('mockProjectWbs', () => {
  it('splits scheduled vs unscheduled (backlog)', () => {
    const forest = mockProjectWbs('kenton')
    expect(forest.sample).toBe(true)
    expect(forest.scheduled.length).toBeGreaterThan(0)
    expect(forest.unscheduled.length).toBeGreaterThan(0)

    const backlogIds = collectIds(forest.unscheduled)
    expect(backlogIds).toContain('p-notify')
    expect(backlogIds).toContain('b4')
    expect(backlogIds).not.toContain('t1')
  })

  it('marks containers and rolls up estimate excluding cancelled', () => {
    const forest = mockProjectWbs()
    const board = findById(forest.scheduled, 'p-board')
    expect(board?.isContainer).toBe(true)
    // t5a + t5b + t5c；t7 cancelled 不计
    // t5a PERT=(3+7+4*5)/6=5；t5b=(5+12+4*8)/6=8.2；t5c=(4+9+4*6)/6=6.2 → 19.4
    expect(board?.estimateHours).toBeCloseTo(19.4, 5)
    expect(board?.children.some((c) => c.id === 't7')).toBe(true)
  })

  it('derives container status from children', () => {
    const forest = mockProjectWbs()
    const docs = findById(forest.scheduled, 'p-docs')
    // t2a done, t2b in_progress, t2c pending_review → in_progress
    expect(docs?.status).toBe('in_progress')
    expect(docs?.progress).toBeGreaterThan(0)
    expect(docs?.progress).toBeLessThan(1)
  })

  it('flags blocked leaves under backlog', () => {
    const forest = mockProjectWbs()
    const b2 = findById(forest.unscheduled, 'b2')
    expect(b2?.blocked).toBe(true)
    const b4 = findById(forest.unscheduled, 'b4')
    expect(b4?.blocked).toBe(false)
  })
})

function collectIds(nodes: WbsNode[]): string[] {
  const ids: string[] = []
  function walk(list: WbsNode[]) {
    for (const n of list) {
      ids.push(n.id)
      walk(n.children)
    }
  }
  walk(nodes)
  return ids
}
