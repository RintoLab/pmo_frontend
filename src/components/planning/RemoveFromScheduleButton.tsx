import { useEffect, useRef, useState } from 'react'
import { CalendarMinus, Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useI18n } from '@/i18n/context'

export function RemoveFromScheduleButton({ title, disabled, onConfirm }: {
  title: string
  disabled: boolean
  onConfirm: () => void
}) {
  const { t } = useI18n()
  const [pending, setPending] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!pending) return
    // Capture also sees clicks on non-focusable surfaces and in portalled panels.
    const outside = (event: Event) => {
      if (button.current && !event.composedPath().includes(button.current)) setPending(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPending(false)
    }
    document.addEventListener('click', outside, true)
    document.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('click', outside, true)
      document.removeEventListener('keydown', escape, true)
    }
  }, [pending])
  const label = t(pending ? 'planning.confirmRemoveTarget' : 'planning.removeTarget', { title })
  return (
    <Button ref={button} size="icon" variant={pending ? 'danger' : 'ghost'} className="size-7 shrink-0"
      disabled={disabled} aria-label={label} title={label}
      onBlur={() => setPending(false)}
      onKeyDown={event => {
        if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault()
      }}
      onClick={event => {
        if (!pending) event.currentTarget.focus({ preventScroll: true })
        setPending(!pending)
        if (pending) onConfirm()
      }}>
      {pending ? <Check aria-hidden /> : <CalendarMinus aria-hidden />}
    </Button>
  )
}
