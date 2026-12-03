import { parseMarkdownSegments } from '@/lib/markdownSegments'

export function readSketchbook(markdown: string) {
  const normalized = markdown.replace(/\r\n?/g, '\n')
  const designs: { title: string; html: string }[] = []
  const prose: string[] = []
  let offset = 0
  for (const segment of parseMarkdownSegments(normalized)) {
    if (segment.kind !== 'code') continue
    const lines = segment.content.split('\n')
    const open = /^ {0,3}(`{3,}|~{3,})\s*html\s+title=(?:"([^"]+)"|'([^']+)')\s*$/i.exec(lines[0])
    if (!open) continue
    const title = (open[2] ?? open[3]).trim()
    const fence = open[1]
    if (!title || lines.length < 2 || !new RegExp(`^ {0,3}${fence[0]}{${fence.length},}\\s*$`).test(lines[lines.length - 1])) continue
    designs.push({ title, html: lines.slice(1, -1).join('\n') })
    prose.push(normalized.slice(offset, segment.sourceStart))
    offset = segment.sourceEnd
  }
  prose.push(normalized.slice(offset))
  return { designs, markdown: prose.join('\n\n') }
}

/** A different port is not a cookie boundary. Conservatively reject sibling hosts too. */
export function isolatedPreviewOrigin(value: string | undefined, parentOrigin: string) {
  if (!value) return null
  try {
    const preview = new URL(value)
    if (value !== preview.origin || (preview.protocol !== 'https:' &&
      !(preview.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(preview.hostname)))) return null
    const host = preview.hostname.replace(/\.$/, '')
    const parent = new URL(parentOrigin).hostname.replace(/\.$/, '')
    const tail = (hostname: string) => hostname.split('.').slice(-2).join('.')
    if (tail(host) === tail(parent) || host.endsWith('.' + parent) || parent.endsWith('.' + host)) return null
    return preview.origin
  } catch { return null }
}
