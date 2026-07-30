import { useT } from '@/i18n/context'

export function Spinner({ label }: { label?: string }) {
  const t = useT()
  return (
    <div className="spinner-wrap" role="status" aria-live="polite">
      <div className="spinner" aria-hidden="true" />
      <span>{label ?? t('common.loading')}</span>
    </div>
  )
}
