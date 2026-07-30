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
        className="inline-flex size-[34px] cursor-pointer items-center justify-center rounded-full border border-border bg-card text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-card-foreground focus-visible:ring-3 focus-visible:ring-ring/25 data-[state=open]:bg-accent data-[state=open]:text-card-foreground [&_svg]:size-4"
        aria-label={t('language.switchTo', { label: current?.label ?? locale })}
        title={t('language.switchTo', { label: current?.label ?? locale })}
      >
        <Globe />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" aria-label={t('language.menuLabel')}>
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
