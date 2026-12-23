import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { uploadDraftBookFile, type DraftBookUploadTarget } from '@/api/draftBookUpload'
import { ApiError } from '@/api/errors'

type Entry = { id: number; name: string } & (
  | { status: 'uploading'; controller: AbortController }
  | { status: 'failed'; detail?: string }
  | { status: 'ready'; refs: ReadonlyMap<string, string> }
)

function attachmentLabel(name: string) {
  // Keep the actual filename visible without letting it introduce Markdown or URL syntax.
  return name.replace(/[\r\n]+/g, ' ').replace(/[[\]\\`<>&:]/g, char => `&#${char.charCodeAt(0)};`)
}

export type UploadBusinessFile = (file: File, signal: AbortSignal) => Promise<string>

export function useBusinessUploads(onDenied: (error: ApiError, signal: AbortSignal) => void = () => {}) {
  const nextId = useRef(0)
  const current = useRef<Entry[]>([])
  const [entries, setEntries] = useState<Entry[]>([])
  const replace = useCallback((next: Entry[]) => { current.current = next; setEntries(next) }, [])
  function remove(id: number) {
    const item = current.current.find(entry => entry.id === id)
    if (item?.status === 'uploading') item.controller.abort()
    replace(current.current.filter(entry => entry.id !== id))
  }
  const clear = useCallback(() => {
    for (const item of current.current) if (item.status === 'uploading') item.controller.abort()
    replace([])
  }, [replace])
  useLayoutEffect(() => () => {
    for (const item of current.current) if (item.status === 'uploading') item.controller.abort()
    current.current = []
  }, [])

  function add(files: readonly File[], upload: UploadBusinessFile, locations: readonly string[] = ['']) {
    for (const file of files) {
      const id = ++nextId.current
      const name = file.name
      const controller = new AbortController()
      replace([...current.current, { id, name, status: 'uploading', controller }])
      void (async () => {
        const finish = (result: Entry) => replace(current.current.map(entry => entry.id === id ? result : entry))
        try {
          const refs = new Map<string, string>()
          // An attachment bound to a root cannot be reused by another root.
          for (const location of locations) refs.set(location, await upload(file, controller.signal))
          if (!controller.signal.aborted) finish({ id, name, status: 'ready', refs })
        } catch (error) {
          if (controller.signal.aborted) return
          if (error instanceof ApiError && [401, 403, 404].includes(error.status)) onDenied(error, controller.signal)
          finish({ id, name, status: 'failed', detail: error instanceof ApiError ? error.summary : undefined })
        }
      })()
    }
  }

  function submission() {
    const rows = current.current
    if (rows.some(entry => entry.status !== 'ready')) return null
    function linksAt(location: string) {
      return rows.flatMap(item => {
        const uri = item.status === 'ready' && item.refs.get(location)
        return uri ? [`[${attachmentLabel(item.name)}](${uri})`] : []
      }).join('\n\n')
    }
    return {
      withAttachments(text: string, location = '') {
        const links = linksAt(location)
        // A trailing unterminated Markdown fence must not swallow the attachment link.
        return !links ? text : text ? `${links}\n\n${text}` : links
      },
      fromPreview(text: string, location = '') {
        const links = linksAt(location)
        if (!links) return text
        if (text === links) return ''
        const prefix = `${links}\n\n`
        return text.startsWith(prefix) ? text.slice(prefix.length) : undefined
      },
    }
  }
  return { entries, blocked: entries.some(entry => entry.status !== 'ready'), add, remove, clear, submission }
}

export function useDraftBookUploads(bookId: string, onDenied?: (error: ApiError, signal: AbortSignal) => void) {
  const uploads = useBusinessUploads(onDenied)
  return { ...uploads, add: (files: readonly File[], target: DraftBookUploadTarget, locations?: readonly string[]) =>
    uploads.add(files, (file, signal) => uploadDraftBookFile(bookId, target, file, signal), locations) }
}

export type DraftBookUploads = Omit<ReturnType<typeof useBusinessUploads>, 'add'>
