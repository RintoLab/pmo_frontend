import { BarChart3, Gauge, HelpCircle } from 'lucide-react'
import { formatMinutes } from '@/components/board/format'
import { Badge } from '@/components/ui/badge'
import { useI18n } from '@/i18n/context'
import { formatIsoDay } from '@/lib/date'
import { cn } from '@/lib/utils'
import type { CalibrationData } from '@/types/schedule'

export function CalibrationPanel({ data }: { data: CalibrationData }) {
  const { t, locale } = useI18n()
  const maxMinutes = Math.max(
    1,
    ...data.weeks.flatMap((week) => [week.expected_minutes, week.actual_minutes]),
  )

  return (
    <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1.45fr)_minmax(300px,0.75fr)]">
      <section className="min-w-0 overflow-hidden rounded-[3px] border border-border bg-card">
        <header className="flex items-start gap-2 border-b border-border bg-muted px-3 py-2">
          <BarChart3 className="mt-0.5 size-4 text-primary" aria-hidden />
          <div>
            <h2 className="font-sans text-[13px] font-semibold text-heading">
              {t('planning.calibrationWeeks')}
            </h2>
            <p className="text-[0.8rem] text-muted-foreground">
              {t('planning.calibrationWeeksHint')}
            </p>
          </div>
        </header>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-left text-[0.78rem]">
            <thead>
              <tr className="border-b border-border bg-muted/30 text-muted-foreground">
                <th className="px-3 py-2 font-semibold">{t('planning.calibrationWeek')}</th>
                <th className="px-3 py-2 font-semibold">{t('planning.calibrationDelivered')}</th>
                <th className="px-3 py-2 font-semibold">{t('planning.calibrationComparable')}</th>
                <th className="px-3 py-2 font-semibold">{t('planning.calibrationMinutes')}</th>
                <th className="px-3 py-2 font-semibold">{t('planning.calibrationMissing')}</th>
              </tr>
            </thead>
            <tbody>
              {data.weeks.map((week) => {
                const sampleEnough = week.comparable >= 3
                const ratio = week.expected_minutes > 0
                  ? Math.round((week.actual_minutes / week.expected_minutes) * 100)
                  : null
                return (
                  <tr key={week.week} className="border-b border-border/70 last:border-0">
                    <td className="px-3 py-3 font-medium text-heading">
                      {formatIsoDay(week.week, locale, {
                        month: 'short',
                        day: 'numeric',
                      })}
                    </td>
                    <td className="px-3 py-3 font-mono tabular-nums">{week.completed}</td>
                    <td className="px-3 py-3">
                      <span className="font-mono tabular-nums text-heading">{week.comparable}</span>
                      {sampleEnough && ratio !== null ? (
                        <span className="ml-1.5 text-muted-foreground">
                          · {t('planning.calibrationActualRatio', { ratio })}
                        </span>
                      ) : (
                        <span className="ml-1.5 text-muted-foreground">
                          · {t('planning.calibrationSmallSample')}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex min-w-48 flex-col gap-1">
                        <MinuteBar
                          label={t('planning.calibrationExpected')}
                          minutes={week.expected_minutes}
                          max={maxMinutes}
                          className="bg-primary/55"
                        />
                        <MinuteBar
                          label={t('planning.calibrationActual')}
                          minutes={week.actual_minutes}
                          max={maxMinutes}
                          className="bg-info"
                        />
                      </div>
                    </td>
                    <td className="px-3 py-3 text-muted-foreground">
                      {t('planning.calibrationUnestimated', { n: week.unestimated })}
                      {' · '}
                      {t('planning.calibrationUnmeasured', { n: week.unmeasured })}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="min-w-0 overflow-hidden rounded-[3px] border border-border bg-card">
        <header className="flex items-start gap-2 border-b border-border bg-muted px-3 py-2">
          <Gauge className="mt-0.5 size-4 text-primary" aria-hidden />
          <div>
            <h2 className="font-sans text-[13px] font-semibold text-heading">
              {t('planning.calibrationDifficulty')}
            </h2>
            <p className="text-[0.8rem] text-muted-foreground">
              {t('planning.calibrationDifficultyHint')}
            </p>
          </div>
        </header>
        <ul className="grid gap-2 p-3 sm:grid-cols-2 xl:grid-cols-1">
          {data.difficulty.map((rung) => (
            <li
              key={rung.difficulty}
              className="flex items-center gap-3 rounded-[3px] border border-border bg-background px-2.5 py-2"
            >
              <span className="flex size-7 shrink-0 items-center justify-center rounded-[3px] bg-primary-soft font-mono text-xs font-bold text-primary">
                {rung.difficulty}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono text-[0.9rem] font-semibold tabular-nums text-heading">
                    {rung.median_actual_minutes === null
                      ? t('planning.calibrationNoSample')
                      : formatMinutes(rung.median_actual_minutes)}
                  </span>
                  {rung.median_actual_minutes === null ? (
                    <HelpCircle className="size-3.5 text-muted-foreground" aria-hidden />
                  ) : null}
                </div>
                <p className="mt-0.5 text-[0.72rem] text-muted-foreground">
                  {t('planning.calibrationRungSample', {
                    tasks: rung.tasks,
                    measured: rung.measured,
                  })}
                </p>
              </div>
              <Badge variant={rung.measured > 0 ? 'muted' : 'warning'}>
                n={rung.measured}
              </Badge>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}

function MinuteBar({
  label,
  minutes,
  max,
  className,
}: {
  label: string
  minutes: number
  max: number
  className: string
}) {
  return (
    <div className="grid grid-cols-[3.2rem_minmax(0,1fr)_4.3rem] items-center gap-1.5">
      <span className="text-[0.68rem] text-muted-foreground">{label}</span>
      <span className="h-1.5 overflow-hidden rounded-full bg-muted">
        <span
          className={cn('block h-full rounded-full', className)}
          style={{ width: `${Math.max(0, Math.min(100, (minutes / max) * 100))}%` }}
        />
      </span>
      <span className="text-right font-mono text-[0.68rem] tabular-nums text-heading">
        {formatMinutes(minutes)}
      </span>
    </div>
  )
}
