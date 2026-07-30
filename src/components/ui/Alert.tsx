import type { ReactNode } from 'react'
import { useT } from '@/i18n/context'
import type { MessageKey } from '@/i18n'

type Variant = 'error' | 'info' | 'success' | 'warning'

const labelKeys: Record<Variant, MessageKey> = {
  error: 'alert.error',
  info: 'alert.info',
  success: 'alert.success',
  warning: 'alert.warning',
}

export function Alert({
  variant = 'info',
  title,
  children,
  onClose,
}: {
  variant?: Variant
  title?: string
  children: ReactNode
  onClose?: () => void
}) {
  const t = useT()
  return (
    <div className={`alert alert-${variant}`} role="alert">
      <div className="alert-body">
        <strong>{title ?? t(labelKeys[variant])}</strong>
        <div className="alert-content">{children}</div>
      </div>
      {onClose ? (
        <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
          {t('common.close')}
        </button>
      ) : null}
    </div>
  )
}
