import * as DialogPrimitive from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export function Dialog({ ...props }: ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />
}

export function DialogTrigger({
  ...props
}: ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

export function DialogPortal({
  children,
  ...props
}: ComponentProps<typeof DialogPrimitive.Portal>) {
  // Radix portals each direct child separately. Keep a single stable host so
  // remounting the overlay (when modal mode changes) cannot append it above
  // the content in document order and intercept the card's pointer events.
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props}>
    <div data-slot="dialog-layer">{children}</div>
  </DialogPrimitive.Portal>
}

export function DialogClose({
  ...props
}: ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

export function DialogOverlay({
  className,
  ...props
}: ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        'fixed inset-0 z-50 bg-black/45 motion-reduce:animate-none data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0',
        className,
      )}
      {...props}
    />
  )
}

/** 下拉菜单 / 气泡 portal 在 dialog 外，避免点击选项被当成 outside 关掉弹层 */
function keepOpenForPortaledOverlay(event: Event) {
  const target = event.target
  if (
    target instanceof Element &&
    target.closest(
      '[data-slot="dropdown-menu-content"], [data-slot="dropdown-menu-sub-content"], [data-slot="popover-content"]',
    )
  ) {
    event.preventDefault()
  }
}

export function DialogContent({
  className,
  children,
  showClose = true,
  alongsideChat = false,
  viewportAnchored = false,
  onInteractOutside,
  onPointerDownOutside,
  onFocusOutside,
  ...props
}: ComponentProps<typeof DialogPrimitive.Content> & { showClose?: boolean, alongsideChat?: boolean, viewportAnchored?: boolean }) {
  return (
    <DialogPortal>
      <DialogOverlay />
      {alongsideChat ? <div className="fixed inset-0 z-30 bg-black/45" aria-hidden="true" /> : null}
      <div className={cn('fixed inset-0 flex justify-center overflow-auto p-4', alongsideChat ? 'z-30 items-start pt-[8vh]' : 'z-50 items-center')}>
        <DialogPrimitive.Content
          data-slot="dialog-content"
          className={cn(
            'relative flex max-h-[min(84dvh,900px)] w-full max-w-[460px] flex-col rounded-[5px] border border-border bg-card shadow-card outline-none',
            // The built-in animations transform the content, so fixed descendants
            // would be positioned relative to the dialog instead of the viewport.
            !viewportAnchored && 'motion-reduce:animate-none data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95',
            className,
          )}
          {...props}
          onInteractOutside={(event) => {
            keepOpenForPortaledOverlay(event)
            onInteractOutside?.(event)
          }}
          onPointerDownOutside={(event) => {
            keepOpenForPortaledOverlay(event)
            onPointerDownOutside?.(event)
          }}
          onFocusOutside={(event) => {
            keepOpenForPortaledOverlay(event)
            onFocusOutside?.(event)
          }}
        >
          {children}
          {showClose ? (
            <DialogPrimitive.Close className="absolute top-3.5 right-3.5 inline-flex size-7 cursor-pointer items-center justify-center rounded-[3px] text-muted-foreground transition-colors hover:bg-muted hover:text-card-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none [&_svg]:size-4">
              <X />
              <span className="sr-only">Close</span>
            </DialogPrimitive.Close>
          ) : null}
        </DialogPrimitive.Content>
      </div>
    </DialogPortal>
  )
}

export function DialogHeader({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="dialog-header"
      className={cn('flex flex-col gap-1 px-[18px] pt-4 pb-2', className)}
      {...props}
    />
  )
}

export function DialogBody({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="dialog-body"
      className={cn('overflow-auto px-[18px] py-2', className)}
      {...props}
    />
  )
}

export function DialogFooter({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        'mt-2 flex justify-end gap-2 border-t border-border px-[18px] pt-3 pb-4',
        className,
      )}
      {...props}
    />
  )
}

export function DialogTitle({
  className,
  ...props
}: ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn('font-sans text-[15px] font-semibold text-heading', className)}
      {...props}
    />
  )
}

export function DialogDescription({
  className,
  ...props
}: ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn('text-sm text-muted-foreground', className)}
      {...props}
    />
  )
}
