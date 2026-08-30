import { useMemo, useState } from 'react'
import { CalendarCheck2, CalendarOff, Plane, RotateCcw } from 'lucide-react'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Select, TextInput } from '@/components/ui/field'
import { Modal } from '@/components/ui/modal'
import { useI18n } from '@/i18n/context'
import { daysBetween, eachDay, formatIsoDay, weekdayLabel } from '@/lib/date'
import { formatDateTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { CalendarDay, CalendarImport } from '@/types/schedule'

export function CalendarPanel({
  from,
  to,
  days,
  imports,
  busyDay,
  onPutLeave,
  onDeleteLeave,
}: {
  from: string
  to: string
  days: CalendarDay[]
  imports: CalendarImport[]
  busyDay: string | null
  onPutLeave: (day: string, minutes: number, name: string | null) => Promise<void>
  onDeleteLeave: (day: string) => Promise<void>
}) {
  const { t, locale } = useI18n()
  const [editingDay, setEditingDay] = useState<string | null>(null)
  const [leaveMode, setLeaveMode] = useState<'minutes' | 'all-day'>('minutes')
  const [leaveMinutes, setLeaveMinutes] = useState('60')
  const [leaveName, setLeaveName] = useState('')
  const dayMap = useMemo(() => new Map(days.map((day) => [day.day, day])), [days])
  const importedYears = useMemo(() => new Set(imports.map((row) => row.year)), [imports])
  const dates = eachDay(from, daysBetween(from, to) + 1)
  const weekdayDates = dates.slice(0, 7)
  const unknownYears = [...new Set(dates.map((date) => Number(date.slice(0, 4))))]
    .filter((year) => !importedYears.has(year))

  function openLeave(day: string) {
    const row = dayMap.get(day)
    const existing = row?.leave
    const fullDay = existing
      ? existing.minutes >= 1440 ||
        (row.base_capacity_minutes > 0 && existing.minutes >= row.base_capacity_minutes)
      : false
    setEditingDay(day)
    setLeaveMode(fullDay ? 'all-day' : 'minutes')
    setLeaveMinutes(existing && !fullDay ? String(existing.minutes) : '60')
    setLeaveName(existing?.name ?? '')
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

      <section className="overflow-hidden rounded-lg border border-border bg-card">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
          <div>
            <h2 className="font-serif text-[1.05rem] text-heading">{t('planning.calendarTitle')}</h2>
            <p className="text-[0.8rem] text-muted-foreground">{t('planning.calendarSubtitle')}</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {imports.map((row) => (
              <Badge key={row.year} variant="muted">
                {row.year} · {t('planning.calendarImported')}
              </Badge>
            ))}
          </div>
        </header>

        <div className="overflow-x-auto">
          <div className="min-w-[49rem]">
            <div className="grid grid-cols-7 gap-px bg-border">
              {weekdayDates.map((date) => {
                const weekend = [0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay())
                return (
                  <div
                    key={date}
                    className={cn(
                      'bg-muted/40 px-2.5 py-2 text-center text-[0.72rem] font-semibold text-heading',
                      weekend && 'bg-muted/70',
                    )}
                  >
                    {weekdayLabel(date, locale)}
                  </div>
                )
              })}
            </div>
            <div className="grid grid-cols-7 gap-px border-t border-border bg-border">
              {dates.map((date) => {
                const exception = dayMap.get(date)
                const leave = exception?.leave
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
                    className={cn(
                      'relative isolate min-h-28 overflow-hidden bg-card p-2.5',
                      weekend && !exception && 'bg-muted/25',
                      exception?.kind === 'holiday' && 'bg-warning-soft/25',
                      exception?.kind === 'workday' && 'bg-success-soft/20',
                    )}
                  >
                    {leaveFill !== null ? (
                      <div
                        aria-hidden
                        className="pointer-events-none absolute inset-y-0 left-0 bg-info-soft"
                        style={{ width: `${leaveFill}%` }}
                      />
                    ) : null}
                    <div className="relative z-10 flex items-baseline justify-end gap-2">
                      <span className="font-mono text-[0.7rem] tabular-nums text-muted-foreground">
                        {formatIsoDay(date, locale)}
                      </span>
                    </div>
                    <div className="relative z-10 mt-3 flex min-h-12 flex-col gap-1.5">
                      {exception?.kind ? (
                        <div className="flex items-start gap-1.5">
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
                            <p className="text-[0.75rem] font-semibold text-heading">
                              {t(`planning.calendar.${exception.kind}`)}
                            </p>
                            {exception.name ? (
                              <p
                                className="truncate text-[0.68rem] text-muted-foreground"
                                title={exception.name}
                              >
                                {exception.name}
                              </p>
                            ) : null}
                          </div>
                        </div>
                      ) : null}
                      {leave ? (
                        <div className="flex items-start gap-1.5">
                          <Plane className="mt-0.5 size-3.5 shrink-0 text-info" aria-hidden />
                          <div className="min-w-0">
                            <p className="text-[0.72rem] font-semibold text-info">{leaveStatus}</p>
                            {leave.name ? (
                              <p
                                className="truncate text-[0.68rem] text-muted-foreground"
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
                    <div className="relative z-10 mt-2 flex gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-[0.7rem]"
                        disabled={busyDay !== null}
                        onClick={() => openLeave(date)}
                      >
                        <Plane className="size-3" />
                        {leave ? t('planning.leaveEdit') : t('planning.leaveAdd')}
                      </Button>
                      {leave ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-[0.7rem]"
                          loading={busyDay === date}
                          disabled={busyDay !== null}
                          onClick={() => void onDeleteLeave(date)}
                        >
                          <RotateCcw className="size-3" />
                          {t('planning.leaveRemove')}
                        </Button>
                      ) : null}
                    </div>
                  </article>
                )
              })}
            </div>
          </div>
        </div>
        {imports.length > 0 ? (
          <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-border px-4 py-2 text-[0.7rem] text-muted-foreground">
            {imports.map((row) => (
              <span key={`${row.year}:${row.source}`} title={row.source}>
                {row.year} · {row.source}
                {row.updated_at
                  ? ` · ${t('planning.calendarLastUpdated', {
                      time: formatDateTime(row.updated_at, locale),
                    })}`
                  : ''}
              </span>
            ))}
          </div>
        ) : null}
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
              disabled={
                !editingDay ||
                busyDay !== null ||
                (leaveMode === 'minutes' && !leaveMinutesValid)
              }
              onClick={() => {
                if (!editingDay) return
                const minutes = leaveMode === 'all-day' ? 1440 : parsedLeaveMinutes
                void onPutLeave(editingDay, minutes, leaveName.trim() || null)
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
              {t('planning.leaveDuration')}
            </span>
            <Select
              value={leaveMode}
              disabled={busyDay !== null}
              options={[
                { value: 'minutes', label: t('planning.leaveByMinutes') },
                { value: 'all-day', label: t('planning.leaveAllDay') },
              ]}
              onValueChange={(value) => setLeaveMode(value as 'minutes' | 'all-day')}
            />
          </label>
          {leaveMode === 'minutes' ? (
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
          ) : (
            <p className="rounded-md bg-info-soft px-3 py-2 text-[0.8rem] text-info">
              {t('planning.leaveAllDayHint')}
            </p>
          )}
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
