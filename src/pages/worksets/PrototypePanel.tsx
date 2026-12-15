import type { RefCallback } from 'react'
import type { PrototypeSummary } from '@/api/worksetPrototypes'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { useT } from '@/i18n/context'
import type { usePrototypePreview } from './usePrototypePreview'

export function PrototypePanel({ prototype, preview, headingRef, onAppend }: {
  prototype: PrototypeSummary
  preview: ReturnType<typeof usePrototypePreview>
  headingRef?: RefCallback<HTMLHeadingElement>
  onAppend?: (trigger: HTMLButtonElement) => void
}) {
  const t = useT()
  return <section className="flex min-h-0 min-w-0 flex-1 flex-col has-[h1:focus]:outline-2 has-[h1:focus]:-outline-offset-2 has-[h1:focus]:outline-ring">
    <h1 className="sr-only" ref={headingRef} tabIndex={-1}>{prototype.title}</h1>
    {preview.url ? <iframe className="block min-h-0 w-full flex-1 border-0 bg-white" title={prototype.title}
      sandbox="allow-scripts" referrerPolicy="no-referrer" src={preview.url} /> :
      <div className="min-h-0 overflow-auto p-4 wrap-anywhere motion-reduce:[&_svg]:animate-none">
        {!prototype.ready ? <Alert>
          {t(onAppend ? 'prototypes.notReady' : 'prototypes.archivedMissing', { path: prototype.entry_path })}
          {onAppend && <Button className="mt-3 block scroll-my-1 focus-visible:outline-solid [@media(width<=640px)]:min-h-11" onClick={event => onAppend(event.currentTarget)}>{t('prototypes.append')}</Button>}
        </Alert> : preview.error ? <Alert variant="error">
          {preview.error}
          <Button className="mt-3 block focus-visible:outline-solid [@media(width<=640px)]:min-h-11" onClick={preview.refresh}>{t('common.retry')}</Button>
        </Alert> : <Spinner label={t('prototypes.opening')} />}
      </div>}
  </section>
}
