import { useEffect, useRef, useState } from 'react'
import { ApiError } from '@/api/errors'
import { appendPrototype, createPrototype, type PrototypeSummary } from '@/api/worksetPrototypes'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Field, TextInput } from '@/components/ui/field'
import { Modal } from '@/components/ui/modal'
import { useT } from '@/i18n/context'
import { assetPath, bundleError, encodeBundle, validPath } from './prototypeBundle'

export function PrototypeUpload({ book, saved, onArchived, onClose, onCloseAutoFocus, onSaved }: {
  book: string; onArchived: () => void; saved?: PrototypeSummary; onClose: () => void; onCloseAutoFocus?: (event: Event) => void; onSaved: (item: PrototypeSummary) => void
}) {
  const t = useT()
  const [title, setTitle] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [folder, setFolder] = useState(false)
  const [directory, setDirectory] = useState('')
  const [customEntry, setCustomEntry] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const mounted = useRef(false)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const pages = files.map(f => assetPath(f, directory)).filter(path => /\.html?$/i.test(path))
  const entry = customEntry ?? (pages.includes('index.html') ? 'index.html' : pages[0] ?? 'index.html')

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (busy) return
    const invalid = bundleError(files, directory, saved)
    if (invalid) { setError(t(invalid)); return }
    if (!saved && !(validPath(entry) && /\.html?$/i.test(entry))) { setError(t('prototypes.badEntry')); return }
    setBusy(true); setError('')
    try {
      const bundle = await encodeBundle(files, directory)
      if (!mounted.current) return
      const item = saved ? await appendPrototype(book, saved.id, bundle) : await createPrototype(book, title.trim(), entry, bundle)
      if (!mounted.current) return
      if (saved && saved.id !== item.id) { setError(t('prototypes.invalidResponse')); return }
      onSaved(item)
    } catch (err) {
      if (!mounted.current) return
      if (err instanceof ApiError && err.code === 'review_archived') onArchived()
      else setError(err instanceof ApiError ? err.summary : t('common.saveFailed'))
    }
    finally { if (mounted.current) setBusy(false) }
  }

  return <Modal open title={t(saved ? 'prototypes.append' : 'prototypes.new')}
    className="prototype-upload"
    onClose={() => { if (!busy) onClose() }} onCloseAutoFocus={onCloseAutoFocus}>
    <form className="flex min-w-0 flex-col gap-4 wrap-anywhere" onSubmit={submit}>
      {saved && <p className="wrap-anywhere">{t('prototypes.appendTo', { title: saved.title })}</p>}
      {!saved && <Field label={t('prototypes.name')}><TextInput required maxLength={255} value={title} disabled={busy} onChange={e => setTitle(e.target.value)} /></Field>}
      <p className="text-sm text-muted-foreground">{t('prototypes.bundleHint')}</p>
      <label className="flex items-center gap-2"><input type="checkbox" checked={folder} disabled={busy} onChange={e => { setFolder(e.target.checked); setFiles([]) }} />{t('prototypes.folder')}</label>
      <Field label={t('prototypes.files')}><input className="min-w-0 max-w-full file:cursor-pointer" key={String(folder)} type="file" multiple required disabled={busy} {...(folder ? { webkitdirectory: '' } : {})} onChange={e => setFiles(Array.from(e.target.files ?? []))} /></Field>
      <Field label={t('prototypes.directory')}><TextInput value={directory} placeholder="assets/images" disabled={busy} onChange={e => setDirectory(e.target.value)} /></Field>
      {!saved && <Field label={t('prototypes.entry')} hint={t('prototypes.entryHint')}><TextInput list="prototype-entries" value={entry} disabled={busy} required onChange={e => setCustomEntry(e.target.value)} /><datalist id="prototype-entries">{pages.map((path, i) => <option key={i} value={path} />)}</datalist></Field>}
      {saved && <p className="text-sm">{t('prototypes.entry')}: <code className="wrap-anywhere">{saved.entry_path}</code></p>}
      {files.length > 0 && <details><summary>{t('prototypes.selected', { n: files.length })}</summary><ul className="max-h-36 overflow-auto">{files.slice(0, 200).map((file, i) => <li key={i}><code>{assetPath(file, directory)}</code></li>)}</ul></details>}
      {error && <Alert variant="error">{error}</Alert>}
      <Button type="submit" variant="primary" loading={busy} disabled={!files.length || (!saved && !title.trim())}>{t('common.save')}</Button>
    </form>
  </Modal>
}
