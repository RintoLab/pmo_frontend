import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useI18n } from '@/i18n/context'
import { useTheme } from '@/theme/context'

function SunIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
    </svg>
  )
}

function MoonIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z" />
    </svg>
  )
}

function SystemIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
      <rect x="2" y="4" width="20" height="13" rx="2" />
      <path d="M8 21h8M12 17v4" />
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

function schemeIcon(scheme: 'light' | 'dark') {
  return scheme === 'dark' ? <MoonIcon /> : <SunIcon />
}

export function ThemeSwitcher() {
  const { mode, resolved, themes, setMode } = useTheme()
  const { t } = useI18n()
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

  const groups: { label: string; items: { id: string; label: string; icon: ReactNode }[] }[] = [
    {
      label: t('theme.group.light'),
      items: themes
        .filter((theme) => theme.scheme === 'light')
        .map((theme) => ({ id: theme.id, label: t(theme.labelKey), icon: schemeIcon(theme.scheme) })),
    },
    {
      label: t('theme.group.dark'),
      items: themes
        .filter((theme) => theme.scheme === 'dark')
        .map((theme) => ({ id: theme.id, label: t(theme.labelKey), icon: schemeIcon(theme.scheme) })),
    },
  ]

  const resolvedLabel = t(resolved.labelKey)
  const currentLabel =
    mode === 'system' ? `${t('theme.system')} (${resolvedLabel})` : resolvedLabel

  const renderItem = (opt: { id: string; label: string; icon: ReactNode }) => (
    <button
      key={opt.id}
      type="button"
      role="menuitemradio"
      aria-checked={mode === opt.id}
      className={mode === opt.id ? 'theme-menu-item is-active' : 'theme-menu-item'}
      onClick={() => {
        setMode(opt.id)
        setOpen(false)
      }}
    >
      <span className="theme-menu-icon">{opt.icon}</span>
      <span className="theme-menu-label">{opt.label}</span>
      <span className="theme-menu-check">{mode === opt.id && <CheckIcon />}</span>
    </button>
  )

  return (
    <div className="theme-switcher" ref={wrapRef}>
      <button
        type="button"
        className="theme-switcher-trigger"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t('theme.switchTo', { label: currentLabel })}
        title={t('theme.tooltip', { label: currentLabel })}
      >
        {mode === 'system' ? <SystemIcon /> : schemeIcon(resolved.scheme)}
      </button>
      {open && (
        <div className="theme-menu" role="menu" aria-label={t('theme.menuLabel')}>
          {renderItem({ id: 'system', label: t('theme.system'), icon: <SystemIcon /> })}
          {groups.map((group) => (
            <div key={group.label} className="theme-menu-group" role="group" aria-label={group.label}>
              <div className="theme-menu-group-label">{group.label}</div>
              {group.items.map(renderItem)}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
