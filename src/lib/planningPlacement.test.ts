import { afterEach, expect, it, vi } from 'vitest'
import { listAllocatedRequirements } from '@/api/requirementSchedule'
import { findFirstPlacement } from './planningPlacement'

vi.mock('@/api/requirementSchedule', () => ({ listAllocatedRequirements: vi.fn() }))
const read = vi.mocked(listAllocatedRequirements)
const row = (id: string, ...dates: string[]) => ({ id, allocations: dates.map(day => ({ requirement_id: id, day, minutes: 0 })) })
const serve = (...rows: ReturnType<typeof row>[]) =>
  read.mockResolvedValueOnce({ data: rows } as Awaited<ReturnType<typeof read>>)
afterEach(() => read.mockReset())

it('uses the earliest allocation of an added leaf, preferring the write order on ties and including zero-minute entries', async () => {
  serve(row('unrelated', '2026-12-11'), row('second', '2026-12-14'), row('first', '2026-12-15', '2026-12-14'))
  await expect(findFirstPlacement('2026-12-11', ['first', 'second'])).resolves.toEqual({ requirementId: 'first', day: '2026-12-14' })
  expect(read).toHaveBeenCalledExactlyOnceWith({ from: '2026-12-11', to: '2027-01-03' })
})

it('checks beyond the first four weeks without exceeding the remaining 52-week search horizon', async () => {
  serve(row('unrelated', '2026-12-14'))
  serve(row('leaf', '2027-12-09'))
  await expect(findFirstPlacement('2026-12-11', ['leaf'])).resolves.toEqual({ requirementId: 'leaf', day: '2027-12-09' })
  expect(read).toHaveBeenNthCalledWith(2, { from: '2027-01-04', to: '2027-12-09' })
})

it('does not read or give a fake location if nothing was added', async () => {
  await expect(findFirstPlacement('2026-12-11', [])).resolves.toBeNull()
  expect(read).not.toHaveBeenCalled()
})
