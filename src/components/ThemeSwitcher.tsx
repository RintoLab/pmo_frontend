import { Monitor, Moon, Sun } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useI18n } from '@/i18n/context'
import { useTheme } from '@/theme/context'
import { cn } from '@/lib/utils'
import type { ThemeMeta } from '@/theme/themes'

function schemeIcon(scheme: 'light' | 'dark', className = 'size-4') {
  return scheme === 'dark' ? <Moon className={className} /> : <Sun className={className} />
}

function ThemeRadioList({ themes }: { themes: ThemeMeta[] }) {
  const { mode, setMode } = useTheme()
  const { t } = useI18n()

  return (
    <DropdownMenuRadioGroup value={mode} onValueChange={setMode}>
      {themes.map((theme) => (
        <DropdownMenuRadioItem key={theme.id} value={theme.id}>
          {schemeIcon(theme.scheme)}
          <span>{t(theme.labelKey)}</span>
        </DropdownMenuRadioItem>
      ))}
    </DropdownMenuRadioGroup>
  )
}

export function ThemeSwitcher() {
  const { mode, resolved, themes, setMode } = useTheme()
  const { t } = useI18n()

  const lightThemes = themes.filter((theme) => theme.scheme === 'light')
  const darkThemes = themes.filter((theme) => theme.scheme === 'dark')

  const activeLight =
    mode !== 'system' && lightThemes.some((theme) => theme.id === mode)
  const activeDark =
    mode !== 'system' && darkThemes.some((theme) => theme.id === mode)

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
        </DropdownMenuRadioGroup>

        <DropdownMenuSeparator />

        <DropdownMenuSub>
          <DropdownMenuSubTrigger
            className={cn(activeLight && 'font-semibold text-primary')}
          >
            <Sun />
            <span className="flex min-w-0 flex-col items-start gap-0.5">
              <span>{t('theme.group.light')}</span>
              {activeLight ? (
                <span className="text-[0.72rem] font-normal text-muted-foreground">
                  {resolvedLabel}
                </span>
              ) : null}
            </span>
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <ThemeRadioList themes={lightThemes} />
          </DropdownMenuSubContent>
        </DropdownMenuSub>

        <DropdownMenuSub>
          <DropdownMenuSubTrigger
            className={cn(activeDark && 'font-semibold text-primary')}
          >
            <Moon />
            <span className="flex min-w-0 flex-col items-start gap-0.5">
              <span>{t('theme.group.dark')}</span>
              {activeDark ? (
                <span className="text-[0.72rem] font-normal text-muted-foreground">
                  {resolvedLabel}
                </span>
              ) : null}
            </span>
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <ThemeRadioList themes={darkThemes} />
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
