import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { CalendarPanel } from '@/components/calendar/CalendarPanel'
import { I18nContext } from '@/i18n/context'
import { translate, type LocaleId } from '@/i18n'

function renderCalendar(locale: LocaleId) {
  return renderToStaticMarkup(
    <I18nContext.Provider
      value={{
        locale,
        setLocale: () => undefined,
        t: (key, params) => translate(locale, key, params),
      }}
    >
      <CalendarPanel
        month="2026-08-01"
        from="2026-07-27"
        to="2026-09-06"
        days={[]}
        imports={[]}
        busyDay={null}
        onPreviousMonth={() => undefined}
        onMonthChange={() => undefined}
        onNextMonth={() => undefined}
        onPutLeave={async () => undefined}
        onDeleteLeave={async () => undefined}
      />
    </I18nContext.Provider>,
  )
}

describe('CalendarPanel month picker', () => {
  it('renders a browser-independent month trigger instead of a native month input', () => {
    const html = renderCalendar('en-US')

    expect(html).not.toContain('type="month"')
    expect(html).toContain('aria-label="Select year and month"')
    expect(html).toContain('August 2026')
  })
})
