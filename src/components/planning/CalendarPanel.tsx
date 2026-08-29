import { useMemo, useState } from 'react'
import { CalendarCheck2, CalendarOff, Plane, RotateCcw } from 'lucide-react'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { TextInput } from '@/components/ui/field'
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
  onPutLeave: (day: string, name: string | null) => Promise<void>
  onDeleteLeave: (day: string) => Promise<void>
}) {
  const { t, locale } = useI18n()
  const [editingDay, setEditingDay] = useState<string | null>(null)
  const [leaveName, setLeaveName] = useState('')
  const dayMap = useMemo(() => new Map(days.map((day) => [day.day, day])), [days])
  const importedYears = useMemo(() => new Set(imports.map((row) => row.year)), [imports])
  const dates = eachDay(from, daysBetween(from, to) + 1)
  const unknownYears = [...new Set(dates.map((date) => Number(date.slice(0, 4))))]
    .filter((year) => !importedYears.has(year))

  function openLeave(day: string) {
    setEditingDay(day)
    setLeaveName(dayMap.get(day)?.kind === 'leave' ? dayMap.get(day)?.name ?? '' : '')
  }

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

        <div className="grid grid-cols-2 gap-px bg-border sm:grid-cols-4 lg:grid-cols-7">
          {dates.map((date) => {
            const exception = dayMap.get(date)
            const weekend = [0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay())
            return (
              <article
                key={date}
                className={cn(
                  'min-h-28 bg-card p-2.5',
                  weekend && !exception && 'bg-muted/25',
                  exception?.kind === 'holiday' && 'bg-warning-soft/25',
                  exception?.kind === 'workday' && 'bg-success-soft/20',
                  exception?.kind === 'leave' && 'bg-info-soft/25',
                )}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[0.72rem] font-semibold text-heading">
                    {weekdayLabel(date, locale)}
                  </span>
                  <span className="font-mono text-[0.7rem] tabular-nums text-muted-foreground">
                    {formatIsoDay(date, locale)}
                  </span>
                </div>
                <div className="mt-3 flex min-h-9 items-start gap-1.5">
                  {exception ? (
                    <>
                      {exception.kind === 'leave' ? (
                        <Plane className="mt-0.5 size-3.5 shrink-0 text-info" aria-hidden />
                      ) : exception.kind === 'holiday' ? (
                        <CalendarOff className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden />
                      ) : (
                        <CalendarCheck2 className="mt-0.5 size-3.5 shrink-0 text-success" aria-hidden />
                      )}
                      <div className="min-w-0">
                        <p className="text-[0.75rem] font-semibold text-heading">
                          {t(`planning.calendar.${exception.kind}`)}
                        </p>
                        {exception.name ? (
                          <p className="truncate text-[0.68rem] text-muted-foreground" title={exception.name}>
                            {exception.name}
                          </p>
                        ) : null}
                      </div>
                    </>
                  ) : (
                    <span className="text-[0.72rem] text-muted-foreground">
                      {weekend ? t('planning.calendar.weekend') : t('planning.calendar.ordinary')}
                    </span>
                  )}
                </div>
                <div className="mt-2 flex gap-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-[0.7rem]"
                    disabled={busyDay !== null}
                    onClick={() => openLeave(date)}
                  >
                    <Plane className="size-3" />
                    {exception?.kind === 'leave'
                      ? t('planning.leaveEdit')
                      : t('planning.leaveAdd')}
                  </Button>
                  {exception?.kind === 'leave' ? (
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
              disabled={!editingDay || busyDay !== null}
              onClick={() => {
                if (!editingDay) return
                void onPutLeave(editingDay, leaveName.trim() || null)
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
              {t('planning.leaveName')}
            </span>
            <TextInput
              autoFocus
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
