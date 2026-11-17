import { Fragment } from 'react'
import { ReferenceResolutionProvider, RintoReference } from '@/components/docs/ReferenceResolution'
import { worksetTextLinks } from '@/lib/worksetLinks'

/** User messages keep their plain-text layout and existing mention chips. */
export function WorksetReferenceText({ text }: { text: string }) {
  const normalized = text.replace(/\r\n?/g, '\n')
  const links = worksetTextLinks(normalized)
  if (links.length === 0) return <>{text}</>
  let end = 0
  const parts = links.map((link) => {
    const before = normalized.slice(end, link.start)
    end = link.end
    return <Fragment key={link.start}>{before}<RintoReference uri={link.uri} label={link.label} /></Fragment>
  })
  return <ReferenceResolutionProvider sources={[{ content: normalized }]}>
    {parts}{normalized.slice(end)}
  </ReferenceResolutionProvider>
}
