import { useState, type RefCallback } from 'react'
import { PrototypeUpload } from './PrototypeUpload'
import type { PrototypeSummary } from '@/api/worksetPrototypes'
import { grantPreview } from '@/api/worksetPrototypes'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { useAsync } from '@/hooks/useAsync'
import { useT } from '@/i18n/context'
import { isolatedGrant } from './prototypeBundle'

function Preview({ book, prototype }: { book: string; prototype: PrototypeSummary }) {
  const t = useT()
  const grant = useAsync(async signal => {
    const { data } = await grantPreview(book, prototype.id, signal)
    const url = isolatedGrant(data.url, new URL(window.location.href))
    if (!url) throw new Error(t('prototypes.unsafeGrant'))
    return url
  }, [book, prototype.id])
  return <>
    {grant.status === 'success' ? <iframe className="h-[68vh] w-full rounded-md border border-border bg-white" title={prototype.title}
      sandbox="allow-scripts" referrerPolicy="no-referrer" src={grant.data} />
      : grant.error ? <Alert variant="error">{grant.error.summary}</Alert> : <Spinner />}
    <Button disabled={grant.status === 'loading'} onClick={() => void grant.reload()}>{t('prototypes.reopen')}</Button>
  </>
}

export function PrototypePanel({ book, prototype, archived, headingRef, onAppended, onClose }: {
  book: string; prototype: PrototypeSummary; archived: boolean; headingRef?: RefCallback<HTMLHeadingElement>; onAppended: () => void; onClose: () => void
}) {
  const t = useT()
  const [appending, setAppending] = useState(false)
  return <section className="flex min-w-0 flex-col items-start gap-3 rounded-xl border border-border bg-card p-5 sm:p-6">
    <header className="flex w-full flex-wrap items-center gap-2"><h1 ref={headingRef} tabIndex={-1} className="mr-auto min-w-0 wrap-anywhere text-xl font-semibold">{prototype.title}</h1>
      {!archived && <Button onClick={() => setAppending(true)}>{t('prototypes.append')}</Button>}<Button onClick={onClose}>{t('prototypes.close')}</Button>
    </header>
    {prototype.ready ? <Preview key={prototype.file_count} book={book} prototype={prototype} /> :
      <Alert>{t('prototypes.notReady', { path: prototype.entry_path })}</Alert>}
    {appending && !archived && <PrototypeUpload book={book} saved={prototype} onClose={() => setAppending(false)} onSaved={() => { setAppending(false); onAppended() }} />}
  </section>
}
