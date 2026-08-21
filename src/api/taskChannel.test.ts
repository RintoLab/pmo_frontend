import { describe, expect, it } from 'vitest'
import { parseEstimationEvent } from '@/api/taskChannel'

const event = {
  job_id: 4242,
  kind: 'difficulty' as const,
  status: 'succeeded' as const,
  error: null,
}

describe('parseEstimationEvent', () => {
  it('accepts a terminal frame', () => {
    expect(parseEstimationEvent(event)).toEqual(event)
    expect(
      parseEstimationEvent({
        job_id: 7,
        kind: 'time',
        status: 'failed',
        error: 'the model did not estimate any of the tasks',
      }),
    ).toEqual({
      job_id: 7,
      kind: 'time',
      status: 'failed',
      error: 'the model did not estimate any of the tasks',
    })
  })

  it('ignores running frames and garbage', () => {
    expect(parseEstimationEvent({ ...event, status: 'running' })).toBeNull()
    expect(parseEstimationEvent({ ...event, job_id: '4242' })).toBeNull()
    expect(parseEstimationEvent({ kind: 'difficulty', status: 'succeeded' })).toBeNull()
  })
})
