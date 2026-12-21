import { useRef } from 'react'
import { Paperclip } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { DraftBookUploads } from '@/hooks/useDraftBookUploads'
import { useT } from '@/i18n/context'

export function DraftBookAttachmentPicker({ queue, disabled, onSelect }: {
  queue: DraftBookUploads
  disabled?: boolean
  onSelect: (files: readonly File[]) => void
}) {
  const t = useT()
  const input = useRef<HTMLInputElement>(null)
  const picker = useRef<HTMLButtonElement>(null)
  return <div className="flex min-w-0 flex-col items-start gap-2">
    <input ref={input} type="file" multiple hidden disabled={disabled} onChange={event => {
      const files = Array.from(event.currentTarget.files ?? [])
      event.currentTarget.value = '' // The same file can be selected again after failure.
      if (!disabled && files.length) onSelect(files)
    }} />
    <Button ref={picker} size="sm" className="min-h-11" disabled={disabled} onClick={() => input.current?.click()}>
      <Paperclip aria-hidden />{t('draftBusiness.chooseFiles')}
    </Button>
    {queue.entries.length > 0 && <ul className="w-full min-w-0 space-y-1">
      {queue.entries.map(item => <li key={item.id} className="flex min-w-0 flex-wrap items-center gap-x-2 rounded-md border border-border px-2 text-sm">
        <div className="min-w-0 flex-1 basis-36 py-1 wrap-anywhere">
          <span dir="auto">{item.name}</span>
          <p role="status" className={item.status === 'failed' ? 'text-destructive' : 'text-muted-foreground'}>
            {t(`draftBusiness.upload.${item.status}`)}
            {item.status === 'failed' && item.detail ? ` ${item.detail}` : ''}
          </p>
        </div>
        <Button variant="ghost" size="sm" className="min-h-11" disabled={disabled} aria-label={t('draftBusiness.removeFile', { name: item.name })}
          onClick={() => { queue.remove(item.id); picker.current?.focus() }}>{t('draftBusiness.remove')}</Button>
      </li>)}
    </ul>}
  </div>
}
