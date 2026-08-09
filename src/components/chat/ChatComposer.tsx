import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { Loader2, SendHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useT } from '@/i18n/context'
import { cn } from '@/lib/utils'

export function ChatComposer({
  disabled,
  busy,
  onSend,
}: {
  disabled?: boolean
  busy?: boolean
  onSend: (message: string) => unknown
}) {
  const t = useT()
  const [value, setValue] = useState('')
  const [sending, setSending] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = '0px'
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`
  }, [value])

  const canSend = !disabled && !sending && value.trim().length > 0

  async function submit() {
    if (!canSend) return
    const text = value
    setValue('')
    setSending(true)
    try {
      await onSend(text)
    } finally {
      setSending(false)
      textareaRef.current?.focus()
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault()
    void submit()
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      void submit()
    }
  }

  return (
    <form onSubmit={onSubmit} className="shrink-0 border-t border-border px-3 pt-2 pb-3">
      <div
        className={cn(
          'flex items-end gap-1.5 rounded-2xl border border-input bg-background px-2 py-2 transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/15',
          disabled && 'opacity-60',
        )}
      >
        <textarea
          ref={textareaRef}
          rows={2}
          value={value}
          disabled={disabled || sending}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={busy ? t('chat.placeholderBusy') : t('chat.placeholder')}
          className="max-h-28 min-h-[40px] flex-1 resize-none bg-transparent py-1.5 text-[0.9rem] leading-normal text-heading outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
        />
        <Button
          type="submit"
          variant="primary"
          size="icon"
          disabled={!canSend}
          aria-label={t('chat.send')}
          className="shrink-0"
        >
          {sending ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <SendHorizontal className="size-4" />
          )}
        </Button>
      </div>
    </form>
  )
}
