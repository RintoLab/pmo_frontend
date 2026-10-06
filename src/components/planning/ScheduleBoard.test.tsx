import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { parseTask } from '@/api/tasks'
import { ScheduleBoard } from '@/components/planning/ScheduleBoard'
import { translate } from '@/i18n'
import { I18nContext } from '@/i18n/context'
import type { HistoryRecord, ScheduleWeek } from '@/types/schedule'

const noop = () => undefined

describe('ScheduleBoard completed history', () => {
  it('shows recorded time, distinguishes missing and zero durations, and prevents completed-task dragging', () => {
    const history: HistoryRecord[] = [45, 0, null].map((minutes, index) => ({
      task: parseTask({
        id: `completed-${index}`,
        project_id: 'p1', requirement_id: 'req1', repo_id: 'repo-1',
        title: `Completed task ${index}`,
        kind: 'work',
        status: 'done',
        actual_minutes: minutes,
        completed_at: '2026-09-08T12:00:00Z',
        estimate: { optimistic: 120, likely: 120, pessimistic: 120, expected: 120 },
      })!,
      started_on: '2026-09-01',
      completed_on: '2026-09-08',
      planned_on: '2026-09-01',
      first_planned_on: null,
      slip_weeks: null,
      expected_minutes: 120,
      actual_minutes: minutes,
    }))
    const weeks: ScheduleWeek[] = ['2026-09-07', '2026-09-14'].map((week) => ({
      week,
      capacity: 480,
      allocated: 0,
      calendar_known: true,
      days: [],
      overflow: [],
      blocked: [],
    }))
    const html = renderToStaticMarkup(
      <I18nContext.Provider value={{ locale: 'zh-CN', setLocale: noop, t: (key, params) => translate('zh-CN', key, params) }}>
        <ScheduleBoard
          weeks={weeks}
          history={history}
          backlog={[]}
          unestimated={[]}
          calendarDays={[]}
          projectNames={new Map([['p1', 'Test project']])}
          backlogProjectId=""
          movingTaskId={null}
          onBacklogProjectChange={noop}
          onMoveTask={noop}
          onOpenTask={noop}
        />
      </I18nContext.Provider>,
    )

    expect(html).toContain('已完成 · 3')
    expect(html).toContain('已记录实际耗时 45m · 1 条未记耗时')
    expect(html).toContain('实际 0m')
    expect(html).toContain('9/8 完成')
    expect(html).toContain('已完成 · 0')
    expect(html).toContain('本周暂无已完成任务。')
    expect(html.match(/draggable="false"/g)).toHaveLength(3)
    expect(html).not.toContain('draggable="true"')
    expect(html).not.toContain('120m')
  })
})
