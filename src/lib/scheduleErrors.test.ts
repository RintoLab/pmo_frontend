import { describe, expect, it } from 'vitest'
import { ApiError } from '@/api/errors'
import { schedulingErrorMessage } from '@/lib/scheduleErrors'

function error(details: Record<string, unknown>) {
  return new ApiError({
    status: 422,
    code: 'dependency_out_of_order',
    message: 'out of order',
    details,
  })
}

describe('schedulingErrorMessage', () => {
  it('explains a prerequisite still in backlog', () => {
    const result = schedulingErrorMessage(
      error({ task_id: 'down', depends_on_id: 'up', depends_on_planned_start_on: null }),
      (id) => ({ up: '接口', down: '页面' })[id],
    )
    expect(result).toContain('前置《接口》还在 Backlog')
  })

  it('does not mislabel invalid estimates as exceeding a time limit', () => {
    const invalid = new ApiError({
      status: 422,
      code: 'invalid_estimate',
      message: 'Estimates must satisfy O ≤ M ≤ P',
      details: { field: 'likely', reason: 'must be ordered' },
    })
    const result = schedulingErrorMessage(invalid, () => undefined)
    expect(result).toContain('O ≤ M ≤ P')
    expect(result).not.toContain('480')
  })

  it('includes the prerequisite date when it is later', () => {
    const result = schedulingErrorMessage(
      error({
        task_id: 'down',
        depends_on_id: 'up',
        depends_on_planned_start_on: '2026-09-05',
      }),
      (id) => ({ up: '接口', down: '页面' })[id],
    )
    expect(result).toContain('接口')
    expect(result).toContain('2026')
  })
})
