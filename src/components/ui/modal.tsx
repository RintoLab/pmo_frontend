import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { ModalFlashViewport } from '@/components/ui/flash'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

/**
 * 项目统一的模态框（基于 shadcn Dialog / Radix）。
 * 保持原有 API：open / title / onClose / footer / wide。
 */
export function Modal({
  open,
  title,
  headerExtra,
  headerActions,
  children,
  onClose,
  onCloseAutoFocus,
  onOpenAutoFocus,
  onEscapeKeyDown,
  alongsideChat = false,
  workbenchFlash = false,
  footer,
  wide = false,
  zoomed = false,
  hideClose = false,
  className,
  headerClassName,
  bodyClassName,
  bodyLabel,
  footerClassName,
}: {
  open: boolean
  title: ReactNode
  /** 标题下方的附加区（如元信息条），随头部固定不滚动 */
  headerExtra?: ReactNode
  /** 标题行右侧的操作图标（与标题平级，不进 DialogTitle 可访问名） */
  headerActions?: ReactNode
  children: ReactNode
  onClose: () => void
  onCloseAutoFocus?: (event: Event) => void
  onOpenAutoFocus?: (event: Event) => void
  onEscapeKeyDown?: (event: KeyboardEvent) => void
  /** Keep this card open while the floating chat receives focus and input. */
  alongsideChat?: boolean
  /** Keep the bottom flash reachable without releasing the modal's focus trap. */
  workbenchFlash?: boolean
  footer?: ReactNode
  wide?: boolean
  /** 放大阅读：用更宽的版心铺开整张卡片 */
  zoomed?: boolean
  /** 隐藏默认关闭按钮，供 headerActions 自行提供成组的关闭操作。 */
  hideClose?: boolean
  className?: string
  headerClassName?: string
  bodyClassName?: string
  /** Opt into a named, keyboard-scrollable body even without interactive children. */
  bodyLabel?: string
  footerClassName?: string
}) {
  return (
    <Dialog
      modal={!alongsideChat}
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <DialogContent
        alongsideChat={alongsideChat}
        viewportAnchored={workbenchFlash}
        onInteractOutside={alongsideChat ? (event) => event.preventDefault() : undefined}
        showClose={!hideClose}
        onCloseAutoFocus={onCloseAutoFocus}
        onOpenAutoFocus={onOpenAutoFocus}
        onEscapeKeyDown={onEscapeKeyDown}
        className={cn(
          zoomed
            ? 'sm:max-w-[1200px] max-h-[88vh]'
            : wide
              ? 'sm:max-w-[640px]'
              : undefined,
          className,
        )}
      >
        {headerActions ? (
          <div
            data-slot="dialog-header-actions"
            className={hideClose
              ? 'absolute top-3 right-3.5 z-10 flex items-center gap-1'
              : 'absolute top-3 right-[46px] z-10 flex items-center gap-1'}
          >
            {headerActions}
          </div>
        ) : null}
        <DialogHeader className={headerClassName}>
          <DialogTitle className={headerActions ? 'pr-[92px]' : undefined}>
            {title}
          </DialogTitle>
          {headerExtra}
        </DialogHeader>
        <DialogBody className={bodyClassName} {...(bodyLabel && { role: 'region', 'aria-label': bodyLabel, tabIndex: 0 })}>
          {children}
        </DialogBody>
        {footer ? <DialogFooter className={footerClassName}>{footer}</DialogFooter> : null}
        {workbenchFlash ? <ModalFlashViewport /> : null}
      </DialogContent>
    </Dialog>
  )
}
