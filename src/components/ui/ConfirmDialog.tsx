import type { ReactNode } from 'react'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { useT } from '@/i18n/context'

/**
 * 页面内确认对话框，替代 window.confirm。
 * 危险操作（删除、归档等）默认使用 danger 按钮。
 */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  danger = true,
  loading = false,
  onConfirm,
  onCancel,
}: {
  open: boolean
  title: string
  children: ReactNode
  /** 确认按钮文案，缺省为 common.confirm */
  confirmLabel?: string
  /** 危险操作用红色按钮；普通确认传 false 使用主色按钮 */
  danger?: boolean
  loading?: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  const t = useT()
  return (
    <Modal
      open={open}
      title={title}
      onClose={() => {
        if (!loading) onCancel()
      }}
      footer={
        <>
          <Button onClick={onCancel} disabled={loading}>
            {t('common.cancel')}
          </Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            loading={loading}
            onClick={onConfirm}
          >
            {confirmLabel ?? t('common.confirm')}
          </Button>
        </>
      }
    >
      <p className="prose" style={{ margin: 0 }}>
        {children}
      </p>
    </Modal>
  )
}
