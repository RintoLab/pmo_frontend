import type { ComponentProps, RefObject } from 'react'
import { Modal } from '@/components/ui/modal'
import { cn } from '@/lib/utils'
import './businessReader.css'

type Props = Omit<ComponentProps<typeof Modal>, 'onCloseAutoFocus'> & {
  trigger: RefObject<HTMLElement | null>
  heading: RefObject<HTMLElement | null>
}

/** The triggering action can disappear when a historical version opens in the editor. */
export function BusinessModal({ trigger, heading, className, headerClassName, footerClassName, ...props }: Props) {
  return <Modal {...props}
    className={cn('business-modal max-h-[88dvh]', className)}
    headerClassName={cn('pr-12 wrap-anywhere', headerClassName)}
    footerClassName={cn('flex-wrap', footerClassName)}
    onCloseAutoFocus={event => {
      for (const target of [trigger.current, heading.current]) {
        if (!target?.isConnected || !target.getClientRects().length || target.matches(':disabled') || target.closest('[inert]')) continue
        event.preventDefault()
        target.focus({ preventScroll: true })
        target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        break
      }
    }} />
}
