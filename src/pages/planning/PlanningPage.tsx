import { useContext, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { BarChart3, CalendarDays, ChevronLeft, ChevronRight, LayoutDashboard, RotateCcw } from 'lucide-react'
import { ApiError } from '@/api/errors'
import { getCalibration, listCalendarDays } from '@/api/schedule'
import {
  getRequirementSchedule, listPlanningRequirements, removeRequirementFromSchedule,
  rescheduleRequirement, scheduleRequirement,
} from '@/api/requirementSchedule'
import { PageHeader } from '@/components/PageHeader'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
import { WorkbenchLocation, WorkbenchPanel } from '@/components/layout/WorkbenchNavigation'
import { CalibrationPanel } from '@/components/planning/CalibrationPanel'
import { CalendarPage } from '@/pages/calendar/CalendarPage'
import { BacklogPanel } from '@/components/planning/BacklogPanel'
import { backlogFilters, loadBacklogFilters, saveBacklogFilters } from '@/components/planning/backlogFilters'
import { PlanningActions, type DateTarget } from '@/components/planning/planningActions'
import { DateDialog } from '@/components/planning/PlanningDialogs'
import { ScheduleBoard } from '@/components/planning/ScheduleBoard'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { useFlash } from '@/components/ui/flashContext'
import { RequirementCardsContext } from '@/hooks/RequirementCardsContext'
import { useAsync } from '@/hooks/useAsync'
import { useI18n } from '@/i18n/context'
import { addDays, formatWeekRange, mondayOf } from '@/lib/date'
import { findFirstPlacement, type PlanningPlacement } from '@/lib/planningPlacement'
import { cn } from '@/lib/utils'
import type { PlanningRequirement, RequirementScheduleResult } from '@/types/requirementSchedule'

const PLANNING_MENU = [
  { value: 'schedule', icon: LayoutDashboard },
  { value: 'calendar', icon: CalendarDays },
  { value: 'calibration', icon: BarChart3 },
] as const
const emptyRequirements: readonly PlanningRequirement[] = []

export function PlanningPage() {
  const revision = useContext(RequirementCardsContext)?.revision
  const { t, locale } = useI18n()
  const workbench = useContext(WorkbenchContext)
  const flash = useFlash()
  const [params, setParams] = useSearchParams()
  // Work calendar is the default view; the three-item menu stays reachable through the breadcrumb.
  const requestedTab = params.get('tab')
  const tab = requestedTab === 'menu' ? 'menu' : PLANNING_MENU.find(item => item.value === requestedTab)?.value ?? 'calendar'
  const showWeeks = tab === 'schedule' || tab === 'menu'
  const [filterParams, setFilterParams] = useState(loadBacklogFilters)
  const { sort } = backlogFilters(filterParams)
  const [dateTarget, setDateTarget] = useState<DateTarget | null>(null)
  // Null follows the current business week rather than the viewer’s local clock.
  const [selectedStart, setSelectedStart] = useState<string | null>(null)
  const [movingId, setMovingId] = useState<string | null>(null)
  const moveInFlight = useRef(false)
  const [skips, setSkips] = useState<RequirementScheduleResult['skipped']>([])
  const [placement, setPlacement] = useState<PlanningPlacement | null>(null)

  const schedule = useAsync(async signal => {
    if (!showWeeks) return null
    // Don't start a request from an effect that the same commit already cancelled.
    await Promise.resolve()
    signal.throwIfAborted()
    const board = await getRequirementSchedule(selectedStart
      ? { from: selectedStart, to: addDays(selectedStart, 27) } : { weeks: 4 }, signal)
    const start = selectedStart ?? mondayOf(board.today)
    return { ...board, start, end: addDays(start, 27), selection: selectedStart }
  }, [showWeeks, selectedStart, revision])
  const tree = useAsync(async signal => showWeeks ? (await listPlanningRequirements(sort, signal)).data : [], [showWeeks, sort, revision])
  const currentBoard = schedule.data?.selection === selectedStart ? schedule.data : null
  const { start: rangeStart, end: rangeEnd, today } = currentBoard ?? {}
  const calendar = useAsync(async signal => showWeeks && rangeStart && rangeEnd
    ? { start: rangeStart, days: (await listCalendarDays({ from: rangeStart, to: rangeEnd }, signal)).data }
    : null, [showWeeks, rangeStart, rangeEnd])

  const requirements = tree.data ?? emptyRequirements
  const byId = useMemo(() => new Map(requirements.map(row => [row.id, row])), [requirements])
  const fatal = (!currentBoard ? schedule.error : null) ?? (!tree.data ? tree.error : null)
  const thisWeek = today ? mondayOf(today) : undefined
  const busy = movingId !== null || !currentBoard
  const titleOf = (id: string) => byId.get(id)?.title ?? id

  async function reloadPlanning() {
    await Promise.all([schedule.reload(), tree.reload()])
  }

  async function revealFirstPlacement(start: string, ids: readonly string[]) {
    // The write has already committed; a failed locator read must not report a failed write.
    try {
      const target = await findFirstPlacement(start, ids)
      if (target) {
        setPlacement(target)
        workbench?.dismissMobilePanel()
        if (rangeStart && rangeEnd && (target.day < rangeStart || target.day > rangeEnd)) {
          setSelectedStart(mondayOf(target.day))
          return true
        }
        return false
      }
    } catch {
      // The board still refreshes below, without guessing a day or retrying the write.
    }
    flash.warning(t('planning.placementUnavailable'))
    return false
  }

  async function changeSchedule(kind: 'add' | 'move' | 'remove', id: string, day?: string) {
    if (moveInFlight.current || (kind === 'move' && !day)) return
    moveInFlight.current = true
    setMovingId(id)
    setSkips([])
    setPlacement(null)
    let changedWindow = false
    try {
      if (kind === 'add') {
        const { data } = await scheduleRequirement(id, day)
        setSkips(data.skipped)
        if (data.added_count > 0) {
          flash.success(day === undefined
            ? t('planning.autoAdded', { n: data.added_count })
            : t(data.added_count === 1 ? 'planning.oneRequirementAdded' : 'planning.requirementAdded', { n: data.added_count }))
          changedWindow = await revealFirstPlacement(data.planned_start_on, data.added.map(row => row.requirement_id))
        } else {
          const reason = data.skipped.some(row => row.reason === 'no_capacity') ? 'planning.noSpace'
            : data.skipped.some(row => row.reason === 'unestimated') ? 'planning.estimateFirst' : 'planning.noRequirementsAdded'
          flash.info(t(reason))
        }
      } else if (kind === 'move' && day) {
        const { data } = await rescheduleRequirement(id, day)
        flash.success(t('planning.rescheduleResult', { title: titleOf(id), date: data.planned_start_on }))
        changedWindow = await revealFirstPlacement(data.planned_start_on, [data.requirement_id])
      } else if (kind === 'remove') {
        await removeRequirementFromSchedule(id)
        flash.success(t('planning.removeResult', { ok: 1, failed: 0 }))
      }
    } catch (error) {
      const ancestryClosed = error instanceof ApiError && error.status === 400 && error.code === 'bad_request' &&
        error.fieldErrors.id?.includes('must belong to an open hierarchy')
      const reason = ancestryClosed ? t('requirements.lifecycle.closedAncestor')
        : error instanceof ApiError ? error.summary : t('common.unknownError')
      flash.error(kind === 'remove'
        ? `${t('planning.removeResult', { ok: 0, failed: 1 })} · ${titleOf(id)}: ${reason}`
        : `${titleOf(id)}: ${reason}`)
    } finally {
      if (changedWindow) await tree.reload() // Changing the selected week loads its board.
      else await reloadPlanning()
      moveInFlight.current = false
      setMovingId(null)
    }
  }

  function navigate(value: typeof tab) {
    setPlacement(null)
    if (value === 'menu') workbench?.showPanel()
    else if (value !== 'schedule') workbench?.dismissMobilePanel()
    setParams(previous => {
      const next = new URLSearchParams(previous)
      next.set('tab', value)
      next.delete('task')
      return next
    })
  }

  return <PlanningActions value={{ busy, movingId, chooseDate: setDateTarget,
    remove: id => void changeSchedule('remove', id), autoPlace: id => void changeSchedule('add', id) }}>
    <div className={cn('flex min-w-0 flex-col gap-3', tab === 'schedule' ? 'h-full min-h-0 pb-2' : 'pb-8')}>
      <WorkbenchLocation ancestors={[{ label: t('nav.planning'), onSelect: () => navigate('menu') }]} current={t(tab === 'menu' ? 'planning.menu' : `planning.tab.${tab}`)} />
      <WorkbenchPanel>{tab === 'schedule' ? <BacklogPanel params={filterParams}
        change={next => { setFilterParams(next); saveBacklogFilters(next) }}
        requirements={requirements} loading={!tree.data && tree.status === 'loading'} error={tree.error?.summary}
        reload={() => void reloadPlanning()} />
        : <nav aria-label={t('planning.tabsAria')} className="grid gap-1 p-2">{PLANNING_MENU.map(({ value, icon: Icon }) =>
          <button type="button" key={value} aria-current={tab === value ? 'page' : undefined} className="flex items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-muted aria-[current=page]:bg-primary-soft" onClick={() => navigate(value)}>
            <Icon className="size-4" />{t(`planning.tab.${value}`)}{value === 'schedule' && <ChevronRight className="ml-auto size-4" />}
          </button>)}</nav>}</WorkbenchPanel>
      {tab !== 'calendar' && <PageHeader title={t(tab === 'schedule' ? 'planning.tab.schedule' : 'planning.title')} description={t(tab === 'schedule' ? 'planning.scheduleIntro' : 'planning.subtitle')} />}
      {showWeeks && <>
        <div className={cn('flex flex-wrap items-center gap-2 border-b border-border pb-2.5', tab === 'schedule' && 'shrink-0')}>
          <div role="group" aria-label={t('planning.weekSwitcher')} className="flex items-center gap-0.5">
            <Button size="icon" variant="ghost" title={t('planning.previousWeeks')} aria-label={t('planning.previousWeeks')}
              disabled={!rangeStart || !thisWeek || rangeStart <= thisWeek} onClick={() => {
                if (!rangeStart || !thisWeek) return
                const previous = addDays(rangeStart, -28)
                setPlacement(null)
                setSelectedStart(previous > thisWeek ? previous : null)
              }}><ChevronLeft aria-hidden /></Button>
            <Button size="sm" variant="secondary" onClick={() => {
              setPlacement(null)
              if (selectedStart === null) void reloadPlanning()
              else setSelectedStart(null)
            }}>
              <RotateCcw aria-hidden />{t('planning.thisWeek')}
            </Button>
            <Button size="icon" variant="ghost" title={t('planning.nextWeeks')} aria-label={t('planning.nextWeeks')}
              disabled={!rangeStart} onClick={() => {
                setPlacement(null)
                if (rangeStart) setSelectedStart(addDays(rangeStart, 28))
              }}><ChevronRight aria-hidden /></Button>
          </div>
          {rangeStart && <span className="min-w-0 font-mono text-xs text-muted-foreground tabular-nums" aria-live="polite">
            {formatWeekRange(rangeStart, locale)} → {formatWeekRange(addDays(rangeStart, 21), locale)}
          </span>}
        </div>
        {skips.length > 0 && <Alert variant="warning" title={t('planning.skippedTitle', { n: skips.length })}
          onClose={() => setSkips([])}>
          <ul className="mt-1 max-h-32 list-disc overflow-y-auto pl-5 break-words [overflow-wrap:anywhere]" tabIndex={0}>
            {skips.map(({ requirement_id, reason }) => <li key={requirement_id}>{titleOf(requirement_id)}: {t(`planning.skip.${reason}`)}</li>)}
          </ul>
        </Alert>}
        {([schedule.error, tree.error, calendar.error].filter(error => error && error !== fatal)).map((error, index) =>
          <Alert key={index} variant="warning">{error?.summary}{' '}
            <Button size="sm" variant="ghost" onClick={() => { void reloadPlanning(); void calendar.reload() }}>{t('common.retry')}</Button>
          </Alert>)}
        {fatal ? <Alert variant="error" title={t('planning.scheduleLoadFailed')}>{fatal.summary}
          <div className="mt-2"><Button size="sm" onClick={() => void reloadPlanning()}>{t('common.retry')}</Button></div>
        </Alert> : !currentBoard || !tree.data ? (schedule.status === 'loading' || tree.status === 'loading' ? <Spinner /> : null)
          : <ScheduleBoard weeks={currentBoard.data} today={currentBoard.today} requirements={byId}
            placement={placement} onPlacementVisible={() => setPlacement(null)} calendarDays={calendar.data?.start === currentBoard.start ? calendar.data.days : []}
            onAdd={(id, day) => void changeSchedule('add', id, day)} onMove={(id, day) => void changeSchedule('move', id, day)} />}
      </>}
      {tab === 'calendar' && <CalendarPage />}
      {tab === 'calibration' && <CalibrationSection />}
      {today && dateTarget && <DateDialog target={dateTarget} today={today} onClose={() => setDateTarget(null)} onChoose={date => {
        setDateTarget(null)
        void changeSchedule(dateTarget.kind, dateTarget.id, date)
      }} />}
    </div>
  </PlanningActions>
}

function CalibrationSection() {
  const { t } = useI18n()
  const query = useAsync(
    async (signal) => (await getCalibration({}, signal)).data,
    [],
  )
  if (query.status === 'loading' && !query.data) return <Spinner />
  if (query.error && !query.data) {
    return (
      <Alert variant="error" title={t('planning.calibrationLoadFailed')}>
        {query.error.summary}
        <div className="mt-2">
          <Button size="sm" onClick={() => void query.reload()}>
            {t('common.retry')}
          </Button>
        </div>
      </Alert>
    )
  }
  return query.data ? <CalibrationPanel data={query.data} /> : null
}
