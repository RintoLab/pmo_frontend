import { afterEach, describe, expect, it, vi } from 'vitest'
import { getRequirementSchedule, listAllocatedRequirements, listPlanningRequirements, removeRequirementFromSchedule, rescheduleRequirement, scheduleRequirement } from './requirementSchedule'
import { addDays } from '@/lib/date'

const fri = '2026-10-16', mon = '2026-10-19'
const intent = { requirement_id: 'leaf', planned_start_on: fri }
const result = { requirement_id: 'parent', planned_start_on: fri, added: [intent], added_count: 1,
  skipped: [{ requirement_id: 'b', reason: 'unestimated' }, { requirement_id: 'c', reason: 'already_scheduled' },
    { requirement_id: 'd', reason: 'no_capacity' }], skipped_count: 3 }
const leaf = { id: 'leaf', title: 'Leaf', parent_id: null, child_count: 0, project_id: 'p',
  project: { id: 'p', slug: 'p', name: 'P', status: 'active' }, status_sequence: 1, archived_at: null,
  priority: 3, status: 'waiting_analysis', tracking: { kind: 'leaf', as_of: fri, status_since: fri,
    effective_minutes: 200, estimate: { optimistic: 10, likely: 10, pessimistic: 10, expected: 10, difficulty: 1 } }, planned_start_on: null }
const allocation = (day: string, minutes: number) => ({ requirement_id: 'leaf', day, minutes })
const week = (monday: string, allocations: ReturnType<typeof allocation>[]) => {
  const days = Array.from({ length: 7 }, (_, i) => {
    const day = addDays(monday, i), items = allocations.filter(a => a.day === day)
    return { day, conflict_minutes: 0, capacity: i < 5 ? 480 : 0, calendar_known: true, allocated: items.reduce((sum, a) => sum + a.minutes, 0), allocations: items }
  })
  return { week: monday, conflict_minutes: 0, allocated: days.reduce((sum, d) => sum + d.allocated, 0), capacity: 2400, calendar_known: true, days }
}
function respond(data: unknown, meta: Record<string, unknown> = {}) {
  const fetch = vi.fn(async () => Response.json({ data, ...meta }))
  vi.stubGlobal('fetch', fetch)
  return fetch
}
afterEach(() => vi.unstubAllGlobals())

describe('requirement-level plan', () => {
  it('posts one parent ID, leaving the date and expansion to the server; reports each skip', async () => {
    const fetch = respond(result)
    expect((await scheduleRequirement('parent')).data).toEqual(result)
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/v1/requirements/parent/schedule', expect.objectContaining({ method: 'POST', body: '{}' }))
  })

  it('preserves a successful no-op rather than reporting another added leaf', async () => {
    const data = { ...result, added: [], added_count: 0 }
    const fetch = respond(data)
    expect((await scheduleRequirement('a/b', mon)).data).toEqual(data)
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/v1/requirements/a%2Fb/schedule', expect.objectContaining({ method: 'POST', body: JSON.stringify({ planned_start_on: mon }) }))
  })

  it('reads the complete tree including Backlog, without offsetting estimate against actual', async () => {
    const fetch = respond([leaf])
    const signal = new AbortController().signal
    expect((await listPlanningRequirements('priority', signal)).data).toEqual([leaf])
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/v1/requirements?parent_id=all&sort=priority', expect.objectContaining({ method: 'GET', signal }))
  })

  it('reads global week and filtered leaf collections without regrouping daily allocations', async () => {
    // Friday is the intent; all 65 minutes actually fit on Monday.
    const allocations = [allocation(mon, 65)]
    const weeks = [week('2026-10-12', allocations), week(mon, allocations)]
    // Later calendar shrinkage overbooks Monday, not the week as a whole.
    weeks[1].days[0].capacity = 25
    weeks[1].capacity -= 455
    weeks[1].conflict_minutes = weeks[1].days[0].conflict_minutes = 40
    const board = respond(weeks, { today: '2026-10-20' })
    const window = { from: fri, to: mon }
    expect(await getRequirementSchedule(window)).toEqual({ today: '2026-10-20', data: weeks })
    expect(board).toHaveBeenCalledExactlyOnceWith(`/api/v1/requirement-schedule?from=${fri}&to=${mon}`, expect.objectContaining({ method: 'GET' }))
    const rows = [{ ...leaf, planned_start_on: fri, allocations }]
    const list = respond(rows)
    expect((await listAllocatedRequirements(window)).data).toEqual(rows)
    expect(list).toHaveBeenCalledExactlyOnceWith(`/api/v1/requirements?parent_id=all&scheduled_from=${fri}&scheduled_to=${mon}`, expect.objectContaining({ method: 'GET' }))
  })

  it('requests four business weeks without guessing a local date', async () => {
    const today = addDays(mon, 1)
    const data = Array.from({ length: 4 }, (_, i) => week(addDays(mon, i * 7), []))
    const fetch = respond(data, { today })
    expect(await getRequirementSchedule({ weeks: 4 })).toEqual({ today, data })
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/v1/requirement-schedule?weeks=4', expect.objectContaining({ method: 'GET' }))

    respond(data.slice(0, 1), { today })
    await expect(getRequirementSchedule({ weeks: 4 })).rejects.toMatchObject({ code: 'invalid_response' })
    respond(data, { today: fri })
    await expect(getRequirementSchedule({ weeks: 4 })).rejects.toMatchObject({ code: 'invalid_response' })
  })

  it('retains zero-minute allocations', async () => {
    respond([week(mon, [allocation(mon, 0)])], { today: mon })
    expect((await getRequirementSchedule()).data[0].days[0].allocations).toEqual([allocation(mon, 0)])
  })

  it.each([
    { today: undefined, weeks: [week(mon, [])] },
    { today: '2026-10-19T17:00:00Z', weeks: [] },
    { today: '2026-02-30', weeks: [] },
    { today: mon, weeks: [{ ...week(mon, []), conflict_minutes: undefined }] },
    { today: mon, weeks: [{ ...week(mon, []), days: week(mon, []).days.map(d => ({ ...d, conflict_minutes: -1 })) }] },
  ])('rejects malformed v1.2 board envelope or conflict minutes %#', async ({ today, weeks }) => {
    respond(weeks, { today })
    await expect(getRequirementSchedule()).rejects.toMatchObject({ code: 'invalid_response' })
  })

  it('propagates a rejected move without removing the old plan or retrying', async () => {
    const fetch = vi.fn(async () => Response.json({ error: 'schedule_no_capacity' }, { status: 422 }))
    vi.stubGlobal('fetch', fetch)
    await expect(rescheduleRequirement('leaf', mon)).rejects.toMatchObject({ status: 422, code: 'schedule_no_capacity' })
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/v1/requirements/leaf/schedule', expect.objectContaining({ method: 'PATCH' }))
  })

  it('moves and removes only the schedule intent', async () => {
    const fetch = respond(intent)
    expect((await rescheduleRequirement('leaf', fri)).data).toEqual(intent)
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/v1/requirements/leaf/schedule', expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ planned_start_on: fri }) }))
    const del = vi.fn(async () => new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', del)
    await removeRequirementFromSchedule('leaf')
    expect(del).toHaveBeenCalledExactlyOnceWith('/api/v1/requirements/leaf/schedule', expect.objectContaining({ method: 'DELETE', body: undefined }))
  })

  it.each([
    { load: () => scheduleRequirement('leaf'), data: { ...intent, tasks: [], skipped: [] } },
    { load: () => scheduleRequirement('leaf'), data: { ...result, added_count: 3 } },
    { load: () => scheduleRequirement('leaf'), data: { ...result, skipped: [{ task_id: 'b', reason: 'not_live' }], skipped_count: 1 } },
    { load: () => rescheduleRequirement('leaf', mon), data: { ...intent, planned_start_on: '2026-02-31' } },
    { load: () => getRequirementSchedule(), data: [{ ...week(mon, []), days: [{ tasks: [] }] }] },
    { load: () => listPlanningRequirements(), data: [{ ...leaf, planned_start_on: undefined }] },
    { load: () => listAllocatedRequirements({ from: mon, to: mon }), data: [leaf] },
  ])('rejects mismatched or legacy response %#', async ({ load, data }) => {
    respond(data, { today: mon })
    await expect(load()).rejects.toMatchObject({ code: 'invalid_response' })
  })

  it('propagates authorization failures without a fallback write', async () => {
    const fetch = vi.fn(async () => Response.json({ error: 'unauthorized', message: 'Unauthorized' }, { status: 401 }))
    vi.stubGlobal('fetch', fetch)
    await expect(removeRequirementFromSchedule('leaf')).rejects.toMatchObject({ code: 'unauthorized', status: 401 })
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})
