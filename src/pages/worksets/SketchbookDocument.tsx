import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { MarkdownContent } from '@/components/docs/MarkdownContent'
import { Button } from '@/components/ui/button'
import { config } from '@/config'
import { useT } from '@/i18n/context'
import { isolatedPreviewOrigin, readSketchbook } from './sketchbook'

function DesignFrame({ title, html, origin }: { title: string; html: string; origin: string }) {
  const t = useT()
  const frame = useRef<HTMLIFrameElement>(null)
  const [failed, setFailed] = useState(false)
  useLayoutEffect(() => {
    const timer = window.setTimeout(() => setFailed(true), 10000)
    function onMessage(event: MessageEvent) {
      if (event.origin === origin && event.source === frame.current?.contentWindow && event.data === 'sketchbook:mounted') {
        window.clearTimeout(timer)
      }
    }
    window.addEventListener('message', onMessage)
    return () => { window.clearTimeout(timer); window.removeEventListener('message', onMessage) }
  }, [origin])
  if (failed) return <p role="alert">{t('sketchbook.failed')}</p>
  return <iframe ref={frame} title={title} className="h-96 w-full resize-y rounded border border-border bg-white"
    src={origin} sandbox="allow-scripts allow-same-origin" referrerPolicy="no-referrer" {...{ credentialless: '' }}
    onLoad={() => frame.current?.contentWindow?.postMessage({ type: 'sketchbook:render', html }, origin)} />
}

export function SketchbookDocument({ markdown }: { markdown: string }) {
  const t = useT()
  const book = useMemo(() => readSketchbook(markdown), [markdown])
  const [index, select] = useState<number | null>(null)
  if (!book.designs.length) return <MarkdownContent text={markdown} />
  const origin = isolatedPreviewOrigin(config.sketchbookOrigin, window.location.origin)
  const active = index === null ? undefined : book.designs[index]
  return <>
    <section aria-label={t('sketchbook.title')} className="mb-5 flex flex-col gap-3 font-sans text-[13px] [--doc-font-heading:var(--sans)] [--doc-heading-size:15px]">
      <h3 className="font-semibold">{t('sketchbook.title')}</h3>
      <div className="flex flex-wrap gap-2">
        {book.designs.map((design, i) => <Button key={i} size="sm" aria-pressed={index === i}
          disabled={!origin} variant={index === i ? 'primary' : 'secondary'} onClick={() => select(i)}>{design.title}</Button>)}
        {active && <Button size="sm" onClick={() => select(null)}>{t('common.close')}</Button>}
      </div>
      {!origin && <p role="status">{t('sketchbook.disabled')}</p>}
      {origin && active && <DesignFrame key={index} title={active.title} html={active.html} origin={origin} />}
    </section>
    <MarkdownContent text={book.markdown} />
  </>
}
