import { useMemo, useState } from 'react'
import {
  CalendarCheck2,
  CalendarDays,
  CalendarOff,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  HelpCircle,
  Pencil,
  Plane,
  RotateCcw,
} from 'lucide-react'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { TextInput } from '@/components/ui/field'
import { Modal } from '@/components/ui/modal'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useI18n } from '@/i18n/context'
import { daysBetween, eachDay, formatIsoDay, todayIso, weekdayLabel } from '@/lib/date'
import { formatDateTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { CalendarDay, CalendarImport } from '@/types/schedule'

export function CalendarPanel({
  month,
  from,
  to,
  days,
  imports,
  busyDay,
  onPreviousMonth,
  onMonthChange,
  onNextMonth,
  onPutLeave,
  onDeleteLeave,
}: {
  month: string
  from: string
  to: string
  days: CalendarDay[]
  imports: CalendarImport[]
  busyDay: string | null
  onPreviousMonth: () => void
  onMonthChange: (month: string) => void
  onNextMonth: () => void
  onPutLeave: (day: string, minutes: number, name: string | null) => Promise<void>
  onDeleteLeave: (day: string) => Promise<void>
}) {
  const { t, locale } = useI18n()
  const [editingDay, setEditingDay] = useState<string | null>(null)
  const [pendingAction, setPendingAction] = useState<'all-day' | 'remove' | null>(null)
  const [leaveMinutes, setLeaveMinutes] = useState('60')
  const [leaveName, setLeaveName] = useState('')
  const [monthPickerOpen, setMonthPickerOpen] = useState(false)
  const [pickerYear, setPickerYear] = useState(() => Number(month.slice(0, 4)))
  const dayMap = useMemo(() => new Map(days.map((day) => [day.day, day])), [days])
  const importedYears = useMemo(() => new Set(imports.map((row) => row.year)), [imports])
  const dates = eachDay(from, daysBetween(from, to) + 1)
  const weekdayDates = dates.slice(0, 7)
  const monthPrefix = month.slice(0, 7)
  const today = todayIso()
  const monthLabel = formatIsoDay(month, locale, { year: 'numeric', month: 'long' })
  const unknownYears = [...new Set(dates.map((date) => Number(date.slice(0, 4))))]
    .filter((year) => !importedYears.has(year))

  function openLeave(day: string) {
    const existing = dayMap.get(day)?.leave
    setEditingDay(day)
    setLeaveMinutes(existing ? String(existing.minutes) : '60')
    setLeaveName(existing?.name ?? '')
  }

  function saveAllDayLeave(day: string) {
    setPendingAction('all-day')
    void onPutLeave(day, 1440, null)
      .catch(() => undefined)
      .finally(() => setPendingAction(null))
  }

  function removeLeave(day: string) {
    setPendingAction('remove')
    void onDeleteLeave(day)
      .catch(() => undefined)
      .finally(() => setPendingAction(null))
  }

  const parsedLeaveMinutes = Number(leaveMinutes)
  const leaveMinutesValid = /^\d+$/.test(leaveMinutes.trim()) && parsedLeaveMinutes > 0

  return (
    <div className="flex flex-col gap-4">
      {unknownYears.length > 0 ? (
        <Alert variant="warning" title={t('planning.calendarUnknown')}>
          {t('planning.calendarUnknownYears', { years: unknownYears.join(', ') })}
        </Alert>
      ) : null}

      <section className="calendar-panel overflow-hidden rounded-xl border border-border bg-card shadow-card">
        <header className="calendar-panel__header flex flex-wrap items-center justify-between gap-4 border-b border-border px-4 py-4">
          <div>
            <div className="flex items-center gap-1.5 text-primary">
              <CalendarDays className="size-3.5" aria-hidden />
              <span className="text-[0.68rem] font-bold tracking-[0.12em] uppercase">
                {t('planning.calendarTitle')}
              </span>
              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="ml-0.5 h-6 px-1.5 text-[0.68rem] font-medium tracking-normal normal-case"
                    title={t('planning.calendar.info')}
                    aria-label={t('planning.calendar.info')}
                  >
                    <HelpCircle className="size-3" />
                    {t('planning.calendar.info')}
                  </Button>
                </PopoverTrigger>
                <PopoverContent
                  className="w-72"
                  align="start"
                  aria-label={t('planning.calendar.info')}
                >
                  <p className="mb-2 text-[0.7rem] font-bold tracking-[0.08em] text-heading uppercase">
                    {t('planning.calendar.legend')}
                  </p>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-[0.75rem] text-muted-foreground">
                    <CalendarLegend tone="ordinary" label={t('planning.calendar.ordinary')} />
                    <CalendarLegend tone="holiday" label={t('planning.calendar.holiday')} />
                    <CalendarLegend tone="workday" label={t('planning.calendar.workday')} />
                    <CalendarLegend tone="leave" label={t('planning.calendar.leave')} />
                  </div>
                  {imports.length > 0 ? (
                    <div className="mt-3 border-t border-border pt-3">
                      <p className="text-[0.7rem] font-bold tracking-[0.08em] text-heading uppercase">
                        {t('planning.calendar.updates')}
                      </p>
                      <div className="mt-2 grid gap-1.5">
                        {imports.map((row) => (
                          <div
                            key={`${row.year}:${row.source}`}
                            className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 rounded-md bg-muted px-2.5 py-2"
                          >
                            <span className="text-[0.75rem] font-semibold text-heading">
                              {row.year}
                            </span>
                            <span className="text-[0.68rem] text-muted-foreground">
                              {row.updated_at
                                ? t('planning.calendarLastUpdated', {
                                    time: formatDateTime(row.updated_at, locale),
                                  })
                                : t('planning.calendar.imported')}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </PopoverContent>
              </Popover>
            </div>
            <h2 className="mt-1 font-serif text-[1.65rem] leading-tight text-heading">
              {monthLabel}
            </h2>
            <p className="mt-1 text-[0.8rem] text-muted-foreground">
              {t('planning.calendarSubtitle')}
            </p>
          </div>
          <div className="flex items-center gap-1">
            <Button
              size="icon"
              variant="ghost"
              title={t('planning.previousMonth')}
              aria-label={t('planning.previousMonth')}
              onClick={onPreviousMonth}
            >
              <ChevronLeft className="size-4" />
            </Button>
            <Popover
              open={monthPickerOpen}
              onOpenChange={(open) => {
                setMonthPickerOpen(open)
                if (open) setPickerYear(Number(month.slice(0, 4)))
              }}
            >
              <PopoverTrigger asChild>
                <Button
                  size="sm"
                  variant="secondary"
                  aria-label={t('planning.monthPicker')}
                  title={t('planning.monthPicker')}
                  className="h-[34px] w-[10.75rem] justify-between rounded-full px-3 text-[0.84rem] font-semibold"
                >
                  <CalendarDays className="size-3.5 text-muted-foreground" aria-hidden />
                  <span className="min-w-0 flex-1 truncate text-center">{monthLabel}</span>
                  <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden />
                </Button>
              </PopoverTrigger>
              <PopoverContent
                align="center"
                className="w-64 p-3"
                aria-label={t('planning.monthPicker')}
              >
                <div className="flex items-center justify-between gap-2">
                  <Button
                    size="icon"
                    variant="ghost"
                    className="size-8"
                    title={t('planning.previousYear')}
                    aria-label={t('planning.previousYear')}
                    onClick={() => setPickerYear((year) => year - 1)}
                  >
                    <ChevronLeft className="size-4" />
                  </Button>
                  <span className="font-mono text-sm font-semibold tabular-nums text-heading">
                    {pickerYear}
                  </span>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="size-8"
                    title={t('planning.nextYear')}
                    aria-label={t('planning.nextYear')}
                    onClick={() => setPickerYear((year) => year + 1)}
                  >
                    <ChevronRight className="size-4" />
                  </Button>
                </div>
                <div className="mt-2 grid grid-cols-3 gap-1">
                  {Array.from({ length: 12 }, (_, index) => {
                    const monthNumber = String(index + 1).padStart(2, '0')
                    const value = `${pickerYear}-${monthNumber}-01`
                    const selected = value.slice(0, 7) === monthPrefix
                    return (
                      <Button
                        key={monthNumber}
                        size="sm"
                        variant={selected ? 'primary' : 'ghost'}
                        className="h-8 rounded-md px-2 text-[0.78rem]"
                        aria-label={formatIsoDay(value, locale, {
                          year: 'numeric',
                          month: 'long',
                        })}
                        aria-pressed={selected}
                        onClick={() => {
                          onMonthChange(value)
                          setMonthPickerOpen(false)
                        }}
                      >
                        {formatIsoDay(value, locale, { month: 'short' })}
                      </Button>
                    )
                  })}
                </div>
              </PopoverContent>
            </Popover>
            <Button
              size="icon"
              variant="ghost"
              title={t('planning.nextMonth')}
              aria-label={t('planning.nextMonth')}
              onClick={onNextMonth}
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
        </header>

        <div className="calendar-scroll overflow-x-auto">
          <div className="min-w-[49rem]">
            <div className="calendar-weekdays grid grid-cols-7 gap-px">
              {weekdayDates.map((date) => {
                const weekend = [0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay())
                return (
                  <div
                    key={date}
                    className={cn(
                      'calendar-weekday px-2.5 py-2.5 text-center text-[0.72rem] font-bold tracking-[0.05em] text-heading uppercase',
                      weekend && 'calendar-weekday--weekend',
                    )}
                  >
                    {weekdayLabel(date, locale)}
                  </div>
                )
              })}
            </div>
            <div className="calendar-grid grid grid-cols-7 gap-px border-t border-border">
              {dates.map((date) => {
                const exception = dayMap.get(date)
                const leave = exception?.leave
                const outsideMonth = !date.startsWith(monthPrefix)
                const isToday = date === today
                const weekend = [0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay())
                const leaveFill = leaveFillPercentage(exception)
                const leaveStatus = leave
                  ? leaveFill === 100
                    ? t('planning.leaveFullDay')
                    : t('planning.leaveMinutesBadge', { minutes: leave.minutes })
                  : null

                return (
                  <article
                    key={date}
                    aria-label={formatIsoDay(date, locale, {
                      year: 'numeric',
                      month: 'long',
                      day: 'numeric',
                      weekday: 'long',
                    })}
                    className={cn(
                      'calendar-day relative isolate min-h-32 overflow-hidden p-2.5',
                      weekend && 'calendar-day--weekend',
                      outsideMonth && 'calendar-day--outside',
                      isToday && 'calendar-day--today',
                      exception?.kind === 'holiday' && 'calendar-day--holiday',
                      exception?.kind === 'workday' && 'calendar-day--workday',
                      leave && 'calendar-day--leave',
                    )}
                  >
                    {leaveFill !== null ? (
                      <div
                        aria-hidden
                        className="calendar-day__leave-fill pointer-events-none absolute inset-y-0 left-0"
                        style={{ width: `${leaveFill}%` }}
                      />
                    ) : null}
                    <div className="relative z-10 flex items-baseline justify-end gap-2">
                      <span
                        className={cn(
                          'calendar-day__date font-mono text-[0.78rem] font-semibold tabular-nums',
                          isToday && 'calendar-day__date--today',
                        )}
                      >
                        {formatIsoDay(date, locale, { day: 'numeric' })}
                      </span>
                    </div>
                    <div className="relative z-10 mt-3 flex min-h-12 flex-col gap-1.5">
                      {exception?.kind ? (
                        <div
                          className={cn(
                            'calendar-day__status flex items-start gap-1.5',
                            exception.kind === 'holiday'
                              ? 'calendar-day__status--holiday'
                              : 'calendar-day__status--workday',
                          )}
                        >
                          {exception.kind === 'holiday' ? (
                            <CalendarOff
                              className="mt-0.5 size-3.5 shrink-0 text-warning"
                              aria-hidden
                            />
                          ) : (
                            <CalendarCheck2
                              className="mt-0.5 size-3.5 shrink-0 text-success"
                              aria-hidden
                            />
                          )}
                          <div className="min-w-0">
                            <p className="text-[0.75rem] font-semibold">
                              {t(`planning.calendar.${exception.kind}`)}
                            </p>
                            {exception.name ? (
                              <p
                                className="calendar-day__status-name truncate text-[0.68rem]"
                                title={exception.name}
                              >
                                {exception.name}
                              </p>
                            ) : null}
                          </div>
                        </div>
                      ) : null}
                      {leave ? (
                        <div className="calendar-day__status calendar-day__status--leave flex items-start gap-1.5">
                          <Plane className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                          <div className="min-w-0">
                            <p className="text-[0.72rem] font-semibold">{leaveStatus}</p>
                            {leave.name ? (
                              <p
                                className="calendar-day__status-name truncate text-[0.68rem]"
                                title={leave.name}
                              >
                                {leave.name}
                              </p>
                            ) : null}
                          </div>
                        </div>
                      ) : null}
                      {!exception?.kind && !leave ? (
                        <span className="text-[0.72rem] text-muted-foreground">
                          {weekend
                            ? t('planning.calendar.weekend')
                            : t('planning.calendar.ordinary')}
                        </span>
                      ) : null}
                    </div>
                    <div className="calendar-day__actions relative z-10 mt-2 flex flex-wrap gap-1">
                      {leave ? (
                        <>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 px-1.5 text-[0.7rem]"
                            disabled={busyDay !== null}
                            onClick={() => openLeave(date)}
                          >
                            <Pencil className="size-3" />
                            {t('planning.leaveEdit')}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 px-1.5 text-[0.7rem]"
                            loading={busyDay === date && pendingAction === 'remove'}
                            disabled={busyDay !== null}
                            onClick={() => removeLeave(date)}
                          >
                            <RotateCcw className="size-3" />
                            {t('planning.leaveRemove')}
                          </Button>
                        </>
                      ) : (
                        <>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 px-1.5 text-[0.7rem]"
                            title={t('planning.leaveAllDayHint')}
                            loading={busyDay === date && pendingAction === 'all-day'}
                            disabled={busyDay !== null}
                            onClick={() => saveAllDayLeave(date)}
                          >
                            <Plane className="size-3" />
                            {t('planning.leaveAllDayAction')}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 px-1.5 text-[0.7rem]"
                            disabled={busyDay !== null}
                            onClick={() => openLeave(date)}
                          >
                            <Clock className="size-3" />
                            {t('planning.leavePartialAction')}
                          </Button>
                        </>
                      )}
                    </div>
                  </article>
                )
              })}
            </div>
          </div>
        </div>
      </section>

      <Modal
        open={editingDay !== null}
        title={t('planning.leaveDialogTitle')}
        onClose={() => busyDay === null && setEditingDay(null)}
        footer={
          <>
            <Button disabled={busyDay !== null} onClick={() => setEditingDay(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              loading={busyDay === editingDay}
              disabled={!editingDay || busyDay !== null || !leaveMinutesValid}
              onClick={() => {
                if (!editingDay) return
                void onPutLeave(editingDay, parsedLeaveMinutes, leaveName.trim() || null)
                  .then(() => setEditingDay(null))
                  .catch(() => undefined)
              }}
            >
              {t('common.save')}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <p className="text-[0.9rem] text-muted-foreground">
            {editingDay
              ? formatIsoDay(editingDay, locale, {
                  year: 'numeric',
                  month: 'long',
                  day: 'numeric',
                  weekday: 'long',
                })
              : null}
          </p>
          <label className="flex flex-col gap-1.5">
            <span className="text-[0.82rem] font-semibold text-heading">
              {t('planning.leaveMinutes')}
            </span>
            <TextInput
              autoFocus
              type="number"
              min={1}
              step={30}
              inputMode="numeric"
              value={leaveMinutes}
              disabled={busyDay !== null}
              placeholder={t('planning.leaveMinutesPlaceholder')}
              aria-invalid={!leaveMinutesValid}
              onChange={(event) => setLeaveMinutes(event.target.value)}
            />
            <span className="text-[0.75rem] text-muted-foreground">
              {t('planning.leaveMinutesHint')}
            </span>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-[0.82rem] font-semibold text-heading">
              {t('planning.leaveName')}
            </span>
            <TextInput
              value={leaveName}
              disabled={busyDay !== null}
              placeholder={t('planning.leaveNamePlaceholder')}
              onChange={(event) => setLeaveName(event.target.value)}
            />
          </label>
          <p className="text-[0.78rem] text-muted-foreground">
            {t('planning.leaveHint')}
          </p>
        </div>
      </Modal>
    </div>
  )
}

function CalendarLegend({
  tone,
  label,
}: {
  tone: 'ordinary' | 'holiday' | 'workday' | 'leave'
  label: string
}) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`calendar-legend__swatch calendar-legend__swatch--${tone}`} aria-hidden />
      {label}
    </span>
  )
}

function leaveFillPercentage(day: CalendarDay | undefined): number | null {
  const leave = day?.leave
  if (!leave) return null

  if (
    leave.minutes >= 1440 ||
    (day.base_capacity_minutes > 0 && leave.minutes >= day.base_capacity_minutes)
  ) {
    return 100
  }

  const referenceMinutes = day.base_capacity_minutes > 0 ? day.base_capacity_minutes : 1440
  return Math.min(100, Math.max(0, (leave.minutes / referenceMinutes) * 100))
}
