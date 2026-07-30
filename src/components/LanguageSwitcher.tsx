import { useEffect, useRef, useState } from 'react'
import { useI18n } from '@/i18n/context'
import { LOCALES } from '@/i18n'

function GlobeIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
      <circle cx="12" cy="12" r="10" />
      <path d="M2 12h20" />
      <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10Z" />
    </svg>
  )
}

function CheckIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M20 6 9 17l-5-5" />
    </svg>
  )
}

export function LanguageSwitcher() {
  const { locale, setLocale, t } = useI18n()
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const current = LOCALES.find((l) => l.id === locale)

  return (
    <div className="theme-switcher" ref={wrapRef}>
      <button
        type="button"
        className="theme-switcher-trigger"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t('language.switchTo', { label: current?.label ?? locale })}
        title={t('language.switchTo', { label: current?.label ?? locale })}
      >
        <GlobeIcon />
      </button>
      {open && (
        <div className="theme-menu" role="menu" aria-label={t('language.menuLabel')}>
          {LOCALES.map((l) => (
            <button
              key={l.id}
              type="button"
              role="menuitemradio"
              aria-checked={locale === l.id}
              className={locale === l.id ? 'theme-menu-item is-active' : 'theme-menu-item'}
              onClick={() => {
                setLocale(l.id)
                setOpen(false)
              }}
            >
              <span className="theme-menu-label">{l.label}</span>
              <span className="theme-menu-check">{locale === l.id && <CheckIcon />}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
