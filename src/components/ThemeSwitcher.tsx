import { Monitor, Moon, Sun } from 'lucide-react'
import type { ReactNode } from 'react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useI18n } from '@/i18n/context'
import { useTheme } from '@/theme/context'

function schemeIcon(scheme: 'light' | 'dark', className = 'size-4') {
  return scheme === 'dark' ? <Moon className={className} /> : <Sun className={className} />
}

export function ThemeSwitcher() {
  const { mode, resolved, themes, setMode } = useTheme()
  const { t } = useI18n()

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

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="inline-flex size-[34px] cursor-pointer items-center justify-center rounded-full border border-border bg-card text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-card-foreground focus-visible:ring-3 focus-visible:ring-ring/25 data-[state=open]:bg-accent data-[state=open]:text-card-foreground [&_svg]:size-4"
        aria-label={t('theme.switchTo', { label: currentLabel })}
        title={t('theme.tooltip', { label: currentLabel })}
      >
        {mode === 'system' ? <Monitor /> : schemeIcon(resolved.scheme)}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" aria-label={t('theme.menuLabel')}>
        <DropdownMenuRadioGroup value={mode} onValueChange={setMode}>
          <DropdownMenuRadioItem value="system">
            <Monitor />
            <span>{t('theme.system')}</span>
          </DropdownMenuRadioItem>
          {groups.map((group) => (
            <div key={group.label}>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>{group.label}</DropdownMenuLabel>
              {group.items.map((opt) => (
                <DropdownMenuRadioItem key={opt.id} value={opt.id}>
                  {opt.icon}
                  <span>{opt.label}</span>
                </DropdownMenuRadioItem>
              ))}
            </div>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}