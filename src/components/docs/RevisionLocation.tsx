import { useEffect, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Alert } from '@/components/ui/alert'
import { useT } from '@/i18n/context'
import type { DocBlock } from '@/types/docs'

function sourceRange(source: string, from: string | null, to: string | null) {
  if (from == null || to == null || !/^\d+$/.test(from) || !/^\d+$/.test(to)) return null
  const start = Number(from)
  const end = Number(to)
  const bytes = new TextEncoder().encode(source)
  if (start >= end || end > bytes.length) return null
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
  try {
    return decoder.decode(bytes.subarray(start, end))
  } catch { return null }
}

export function RevisionLocation({ block, revision }: { block: DocBlock; revision: string }) {
  const t = useT()
  const ref = useRef<HTMLDivElement>(null)
  const [params] = useSearchParams()
  const start = params.get('start_byte')
  const end = params.get('end_byte')
  const range = sourceRange(block.content, start, end)
  useEffect(() => {
    ref.current?.focus({ preventScroll: true })
    ref.current?.scrollIntoView({ block: 'center' })
  }, [block.id, revision, start, end])
  return <div ref={ref} tabIndex={-1} aria-current="location" className="my-2 rounded border-s-2 border-primary bg-primary-soft p-3 text-sm [overflow-wrap:anywhere]">
    <p>{revision} · {block.id}</p>
    {range ? <mark className="whitespace-pre-wrap">{range}</mark> : (start !== null || end !== null) &&
      <Alert variant="warning">{t('reference.target.blockUnavailable')}</Alert>}
  </div>
}
