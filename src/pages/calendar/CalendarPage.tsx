import { useState } from 'react'
import { CalendarDays } from 'lucide-react'
import { ApiError } from '@/api/errors'
import {
  deleteCalendarLeave,
  listCalendarDays,
  putCalendarLeave,
} from '@/api/schedule'
import { CalendarPanel } from '@/components/calendar/CalendarPanel'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { useFlash } from '@/components/ui/flashContext'
import { useAsync } from '@/hooks/useAsync'
import { useI18n } from '@/i18n/context'
import { addDays, mondayOf, monthStart, shiftMonth, todayIso } from '@/lib/date'

export function CalendarPage() {
  const { t } = useI18n()
  const flash = useFlash()
  const [month, setMonth] = useState(() => monthStart(todayIso()))
  const from = mondayOf(month)
  const to = addDays(mondayOf(addDays(shiftMonth(month, 1), -1)), 6)
  const [busyDay, setBusyDay] = useState<string | null>(null)

  const calendarQuery = useAsync(
    async (signal) => listCalendarDays({ from, to }, signal),
    [from, to],
  )

  async function saveLeave(day: string, minutes: number, name: string | null) {
    setBusyDay(day)
    try {
      await putCalendarLeave(day, minutes, name)
      await calendarQuery.reload()
    } catch (error) {
      const message = error instanceof ApiError ? error.summary : t('common.unknownError')
      flash.error(message)
      throw error
    } finally {
      setBusyDay(null)
    }
  }

  async function removeLeave(day: string) {
    setBusyDay(day)
    try {
      await deleteCalendarLeave(day)
      await calendarQuery.reload()
    } catch (error) {
      flash.error(error instanceof ApiError ? error.summary : t('common.unknownError'))
    } finally {
      setBusyDay(null)
    }
  }

  const hasCalendarData =
    (calendarQuery.data?.data.length ?? 0) > 0 ||
    (calendarQuery.data?.imports.length ?? 0) > 0

  return (
    <div className="flex flex-col gap-4">
      <header>
        <div className="flex items-center gap-2 text-primary">
          <CalendarDays className="size-4" aria-hidden />
          <span className="text-[0.72rem] font-bold tracking-[0.14em] uppercase">
            {t('calendar.eyebrow')}
          </span>
        </div>
        <h1 className="mt-1 font-serif text-[1.8rem] leading-tight text-heading">
          {t('calendar.title')}
        </h1>
        <p className="mt-1 max-w-3xl text-[0.9rem] text-muted-foreground">
          {t('calendar.subtitle')}
        </p>
      </header>

      {calendarQuery.status === 'loading' && !hasCalendarData ? (
        <Spinner />
      ) : calendarQuery.error && !hasCalendarData ? (
        <Alert variant="error" title={t('planning.calendarLoadFailed')}>
          {calendarQuery.error.summary}
          <div className="mt-2">
            <Button size="sm" onClick={() => void calendarQuery.reload()}>
              {t('common.retry')}
            </Button>
          </div>
        </Alert>
      ) : (
        <>
          {calendarQuery.error ? (
            <Alert variant="warning">{calendarQuery.error.summary}</Alert>
          ) : null}
          <CalendarPanel
            month={month}
            from={from}
            to={to}
            days={calendarQuery.data?.data ?? []}
            imports={calendarQuery.data?.imports ?? []}
            busyDay={busyDay}
            onPreviousMonth={() => setMonth((value) => shiftMonth(value, -1))}
            onCurrentMonth={() => setMonth(monthStart(todayIso()))}
            onNextMonth={() => setMonth((value) => shiftMonth(value, 1))}
            onPutLeave={saveLeave}
            onDeleteLeave={removeLeave}
          />
        </>
      )}
    </div>
  )
}
