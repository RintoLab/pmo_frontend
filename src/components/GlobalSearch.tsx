import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Modal } from '@/components/ui/modal'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { useT } from '@/i18n/context'
import { searchDestination, searchResources, searchTypes, type SearchHit, type SearchType } from '@/lib/globalSearch'

const storageKey = 'pmo.global-search.shortcut'
const shortcuts = ['K', 'Shift+K', 'Shift+F']
function readShortcut() {
  try { const key = localStorage.getItem(storageKey); if (key && shortcuts.includes(key)) return key } catch { /* session only */ }
  return 'K'
}

export function GlobalSearch() {
  const [shortcut, setShortcut] = useState(readShortcut)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    function handle(event: KeyboardEvent) {
      if (event.isComposing || event.repeat || event.altKey || event.metaKey === event.ctrlKey) return
      if ((event.shiftKey ? 'Shift+' : '') + event.key.toUpperCase() !== shortcut) return
      event.preventDefault()
      setOpen(true)
    }
    window.addEventListener('keydown', handle, true)
    return () => window.removeEventListener('keydown', handle, true)
  }, [shortcut])
  return open ? <SearchDialog close={() => setOpen(false)} shortcut={shortcut} configure={key => {
    setShortcut(key)
    try { localStorage.setItem(storageKey, key) } catch { /* still applies for this session */ }
  }} /> : null
}

function SearchDialog({ close, shortcut, configure }: { close: () => void; shortcut: string; configure: (key: string) => void }) {
  const t = useT()
  const navigate = useNavigate()
  const input = useRef<HTMLInputElement>(null)
  const active = useRef<AbortController | null>(null)
  const [text, setText] = useState('')
  const [type, setType] = useState<SearchType>('document')
  const [hits, setHits] = useState<SearchHit[]>([])
  const [status, setStatus] = useState<'loading' | 'empty' | 'failed' | 'invalid' | null>(null)
  useEffect(() => () => active.current?.abort(), [])
  function reset() { active.current?.abort(); setStatus(null); setHits([]) }
  async function submit(value: string) {
    if (!value) return
    reset()
    const controller = new AbortController()
    active.current = controller
    const { signal } = controller
    setStatus('loading')
    try {
      if (/^(?:[a-z][\w+.-]*:\/\/|\/)/i.test(value)) {
        const path = await searchDestination(value, signal)
        if (signal.aborted) return
        if (!path) { setStatus('invalid'); return }
        close(); navigate(path)
      } else {
        const { data } = await searchResources(value, type, signal)
        if (!signal.aborted) { setHits(data); setStatus(data.length ? null : 'empty') }
      }
    } catch { if (!signal.aborted) setStatus('failed') }
  }
  return <Modal open title={t('globalSearch.title')} onClose={close} onOpenAutoFocus={e => { e.preventDefault(); input.current?.focus() }}>
    <form className="grid gap-3" onSubmit={e => { e.preventDefault(); void submit(text.trim()) }}>
      <Input ref={input} aria-label={t('globalSearch.hint')} placeholder={t('globalSearch.hint')} value={text} onChange={e => { reset(); setText(e.target.value) }} />
      <div className="flex items-center justify-between gap-2"><label>{t('globalSearch.scope')} <select value={type} onChange={e => { reset(); setType(e.target.value as SearchType) }}>
        {searchTypes.map(item => <option key={item} value={item}>{t(`globalSearch.${item}`)}</option>)}
      </select></label><Button type="submit" disabled={!text.trim() || status === 'loading'}>{t('globalSearch.submit')}</Button></div>
    </form>
    <p role="status">{status && t(status === 'loading' ? 'common.loading' : `globalSearch.${status}`)}</p>
    {hits.length > 0 && <ul>{hits.map(hit => <li key={hit.uri}><button className="block w-full border-b p-2 text-left hover:bg-muted" onClick={() => void submit(hit.uri)}>
      <strong>{hit.title || hit.uri}</strong>{hit.excerpt && <span className="block line-clamp-2">{hit.excerpt}</span>}
    </button></li>)}</ul>}
    <label className="mt-4 block text-xs text-muted-foreground">{t('globalSearch.shortcut')} <select value={shortcut} onChange={e => configure(e.target.value)}>
      {shortcuts.map(key => <option key={key} value={key}>⌘ / Ctrl + {key}</option>)}
    </select></label>
  </Modal>
}
