import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Modal } from '@/components/ui/modal'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/api/errors'
import { useT } from '@/i18n/context'
import { searchDestination, searchResources, searchTypes, type SearchHit, type SearchType } from '@/lib/globalSearch'

const storageKey = 'pmo.global-search.shortcut'
function readShortcut() {
  try { return localStorage.getItem(storageKey) || 'K' } catch { return 'K' }
}
function chord(e: KeyboardEvent) {
  if (e.isComposing || e.repeat || !(e.ctrlKey || e.metaKey || e.altKey) || ['Control', 'Meta', 'Shift', 'Alt', 'Escape', 'Dead', 'Unidentified'].includes(e.key)) return null
  return [e.ctrlKey && 'Ctrl', e.metaKey && 'Meta', e.altKey && 'Alt', e.shiftKey && 'Shift', e.key === ' ' ? 'Space' : e.key.toUpperCase()].filter(Boolean).join('+')
}
function matches(shortcut: string, pressed: string | null) {
  // Existing preferences represented the platform modifier implicitly.
  if (['K', 'Shift+K', 'Shift+F'].includes(shortcut)) return pressed === `Meta+${shortcut}` || pressed === `Ctrl+${shortcut}`
  return pressed === shortcut
}
export function GlobalSearch() {
  const [shortcut, setShortcut] = useState(readShortcut)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    function handle(event: KeyboardEvent) {
      if (open || !matches(shortcut, chord(event))) return
      event.preventDefault(); setOpen(true)
    }
    window.addEventListener('keydown', handle, true)
    return () => window.removeEventListener('keydown', handle, true)
  }, [open, shortcut])
  return open ? <SearchDialog close={() => setOpen(false)} shortcut={shortcut} configure={key => {
    setShortcut(key)
    try { localStorage.setItem(storageKey, key) } catch { /* session only */ }
  }} /> : null
}

const address = /^(?:[a-z][\w+.-]*:\/\/|\/)/i
function SearchDialog({ close, shortcut, configure }: { close: () => void; shortcut: string; configure: (key: string) => void }) {
  const t = useT()
  const navigate = useNavigate()
  const input = useRef<HTMLInputElement>(null)
  const resolving = useRef<AbortController | null>(null)
  const [recording, setRecording] = useState(false)
  const [text, setText] = useState('')
  const [type, setType] = useState<SearchType | 'all'>('all')
  const [hits, setHits] = useState<(SearchHit & { scope: SearchType })[]>([])
  const [selected, setSelected] = useState(0)
  const [message, setMessage] = useState('')
  const query = text.trim()
  useEffect(() => () => resolving.current?.abort(), [])
  useEffect(() => {
    setHits([]); setSelected(0); setMessage('')
    if (!query || address.test(query)) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      setMessage(t('common.loading'))
      const scopes = type === 'all' ? searchTypes : [type]
      const responses = await Promise.allSettled(scopes.map(async scope =>
        (await searchResources(query, scope, controller.signal)).data.map(hit => ({ ...hit, scope }))))
      if (controller.signal.aborted) return
      const results = responses.flatMap(response => response.status === 'fulfilled' ? response.value : [])
      const failure = responses.find(response => response.status === 'rejected')
      setHits(results)
      setMessage(failure ? failure.reason instanceof ApiError ? failure.reason.summary : t('globalSearch.searchFailed') : results.length ? '' : t('globalSearch.empty'))
    }, 300)
    return () => { clearTimeout(timer); controller.abort() }
  }, [query, type, t])

  async function openResource(value: string) {
    resolving.current?.abort()
    const controller = new AbortController()
    resolving.current = controller
    setMessage(t('common.loading'))
    try {
      const path = await searchDestination(value, controller.signal)
      if (controller.signal.aborted) return
      if (!path) { setMessage(t('globalSearch.invalid')); return }
      close(); navigate(path)
    } catch (error) { if (!controller.signal.aborted) setMessage(error instanceof ApiError ? error.summary : t('globalSearch.failed')) }
  }
  function update(value: string) { resolving.current?.abort(); setText(value) }
  return <Modal open title={t('globalSearch.title')} onClose={close} onOpenAutoFocus={e => { e.preventDefault(); input.current?.focus() }}
    onEscapeKeyDown={e => { if (recording || text) { e.preventDefault(); if (recording) setRecording(false); else update(''); input.current?.focus() } }}>
    <Input ref={input} role="combobox" aria-expanded={!!hits.length} aria-controls="global-results" aria-activedescendant={hits.length ? `global-hit-${selected}` : undefined}
      aria-label={t('globalSearch.hint')} placeholder={t('globalSearch.hint')} value={text} onChange={e => update(e.target.value)} onKeyDown={e => {
        if (e.nativeEvent.isComposing) return
        const ctrl = e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey
        const step = e.key === 'ArrowDown' || (ctrl && e.key === 'n') ? 1 : e.key === 'ArrowUp' || (ctrl && e.key === 'p') ? -1 : 0
        if (step && hits.length) {
          e.preventDefault(); const next = (selected + step + hits.length) % hits.length
          setSelected(next); document.getElementById(`global-hit-${next}`)?.scrollIntoView({ block: 'nearest' })
        } else if (e.key === 'Enter') {
          e.preventDefault(); const value = address.test(query) ? query : hits[selected]?.uri
          if (value) void openResource(value)
        }
      }} />
    <label>{t('globalSearch.scope')} <select value={type} onChange={e => { resolving.current?.abort(); setType(e.target.value as typeof type); input.current?.focus() }}>
      {(['all', ...searchTypes] as const).map(item => <option key={item} value={item}>{t(`globalSearch.${item}`)}</option>)}
    </select></label>
    <p role="status">{message}</p>
    <ul role="listbox" aria-label={t('globalSearch.title')} id="global-results" className="max-h-[45vh] overflow-y-auto">{hits.map((hit, i) => <li key={hit.uri} id={`global-hit-${i}`} role="option" aria-selected={selected === i}
      className="cursor-pointer border-b p-2 aria-selected:bg-muted" onMouseDown={e => e.preventDefault()} onClick={() => void openResource(hit.uri)}>
      <small>{t(`globalSearch.${hit.scope}`)}</small> <strong>{hit.title || hit.uri}</strong>{hit.excerpt && <span className="block line-clamp-2">{hit.excerpt}</span>}
    </li>)}</ul>
    <Button variant="ghost" aria-pressed={recording} onBlur={() => setRecording(false)} onClick={() => setRecording(true)} onKeyDown={e => {
      if (!recording || e.key === 'Tab' || e.key === 'Escape') return
      e.preventDefault(); const key = chord(e.nativeEvent)
      if (key) { configure(key); setRecording(false); input.current?.focus() }
    }}>{recording ? t('globalSearch.record') : `${t('globalSearch.shortcut')}: ${['K', 'Shift+K', 'Shift+F'].includes(shortcut) ? '⌘ / Ctrl + ' : ''}${shortcut}`}</Button>
  </Modal>
}
