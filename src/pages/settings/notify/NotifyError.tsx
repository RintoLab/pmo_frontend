import { Alert } from '@/components/ui/alert'
import { useT } from '@/i18n/context'
import { notifyErrorKey } from './notifyPresentation'

export function NotifyError({ code }: { code: string }) {
  const t = useT()
  return (
    <Alert variant="error">
      <p>{t(notifyErrorKey(code))}</p>
      {/^[a-z][a-z0-9_]{0,63}$/.test(code) && code !== 'unknown' && (
        <code className="mt-1 block break-all text-xs">{code}</code>
      )}
    </Alert>
  )
}
