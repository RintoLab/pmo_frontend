import { ChevronDown, Ellipsis, PackageCheck, Stamp } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DOCUMENT_TOOLBAR_TRIGGER_CLASS_NAME } from '@/components/docs/documentToolbarStyles'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useI18n } from '@/i18n/context'

/** Manual document actions; their existing validation and writes live in the document page. */
export function DocumentActionsMenu({ fileBusy, formalizeBusy, onFile, onFormalize }: {
  fileBusy?: boolean
  formalizeBusy?: boolean
  onFile?: () => void
  onFormalize?: () => void
}) {
  const { t } = useI18n()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" aria-label={t('common.actions')}
          aria-busy={fileBusy || formalizeBusy || undefined} className={DOCUMENT_TOOLBAR_TRIGGER_CLASS_NAME}>
          <Ellipsis className="size-3.5" aria-hidden />
          {t('common.actions')}
          <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={6} className="rounded-[10px] p-2">
        {onFormalize ? (
          <DropdownMenuItem disabled={formalizeBusy} title={t('docs.formalize.hint')} onSelect={onFormalize}>
            <Stamp aria-hidden />
            {t('docs.formalize.action')}
          </DropdownMenuItem>
        ) : null}
        {onFile ? (
          <DropdownMenuItem disabled={fileBusy} title={t('docs.file.hint')} onSelect={onFile}>
            <PackageCheck aria-hidden />
            {t('docs.file.action')}
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
