import { Loader2 } from 'lucide-react'
import { useT } from '@/i18n/context'

export function Spinner({ label }: { label?: string }) {
  const t = useT()
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center justify-center gap-2.5 py-10 text-muted-foreground"
    >
      <Loader2 aria-hidden className="size-[18px] animate-spin" />
      <span>{label ?? t('common.loading')}</span>
    </div>
  )
}
