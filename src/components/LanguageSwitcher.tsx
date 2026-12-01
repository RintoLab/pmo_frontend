import { Globe } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useI18n } from '@/i18n/context'
import { LOCALES } from '@/i18n'

export function LanguageSwitcher() {
  const { locale, setLocale, t } = useI18n()
  const current = LOCALES.find((l) => l.id === locale)

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="workbench-status-action"
        aria-label={t('language.switchTo', { label: current?.label ?? locale })}
        title={t('language.switchTo', { label: current?.label ?? locale })}
      >
        <Globe aria-hidden />
        <span className="hidden min-[641px]:inline">{current?.label ?? locale}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="end" aria-label={t('language.menuLabel')}>
        <DropdownMenuRadioGroup
          value={locale}
          onValueChange={(value) => setLocale(value as typeof locale)}
        >
          {LOCALES.map((l) => (
            <DropdownMenuRadioItem key={l.id} value={l.id}>
              <span>{l.label}</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
