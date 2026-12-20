import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Search } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { Modal } from '@/components/ui/modal'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/api/errors'
import { useT } from '@/i18n/context'
import { documentSearchDestination, searchDestination, searchResources, searchTypes, type SearchHit, type SearchType } from '@/lib/globalSearch'
import { implicitShortcuts, shortcutAriaKeys } from '@/lib/globalSearchShortcut'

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
  if (implicitShortcuts.includes(shortcut)) return pressed === `Meta+${shortcut}` || pressed === `Ctrl+${shortcut}`
  return pressed === shortcut
}
function shortcutLabel(shortcut: string) {
  return implicitShortcuts.includes(shortcut) ? `⌘ / Ctrl + ${shortcut}` : shortcut
}

const SearchLauncherContext = createContext<{
  shortcut: string
  openSearch: (opener: HTMLElement | null) => void
} | null>(null)

export function GlobalSearch({ children }: { children: ReactNode }) {
  const [shortcut, setShortcut] = useState(readShortcut)
  const [launch, setLaunch] = useState<{ opener: HTMLElement | null } | null>(null)
  const openSearch = useCallback((opener: HTMLElement | null) => setLaunch({ opener }), [])
  const launcher = useMemo(() => ({ shortcut, openSearch }), [shortcut, openSearch])
  useEffect(() => {
    function handle(event: KeyboardEvent) {
      if (launch || !matches(shortcut, chord(event))) return
      event.preventDefault()
      const active = document.activeElement
      openSearch(active instanceof HTMLElement ? active : null)
    }
    window.addEventListener('keydown', handle, true)
    return () => window.removeEventListener('keydown', handle, true)
  }, [launch, openSearch, shortcut])
  return <SearchLauncherContext value={launcher}>
    {children}
    {launch && <SearchDialog close={() => setLaunch(null)} opener={launch.opener} shortcut={shortcut} configure={key => {
      setShortcut(key)
      try { localStorage.setItem(storageKey, key) } catch { /* session only */ }
    }} />}
  </SearchLauncherContext>
}

export function GlobalSearchButton() {
  const launcher = useContext(SearchLauncherContext)
  const t = useT()
  if (!launcher) return null
  const title = t('globalSearch.title')
  const keys = shortcutLabel(launcher.shortcut)
  return <button type="button" className="workbench-status-action" aria-label={title} aria-haspopup="dialog"
    aria-keyshortcuts={shortcutAriaKeys(launcher.shortcut)} title={`${title} (${keys})`}
    onClick={event => launcher.openSearch(event.currentTarget)}>
    <Search aria-hidden />
    <span className="hidden min-[641px]:inline">{title}</span>
    <kbd aria-hidden className="ml-0.5 hidden max-w-36 truncate rounded-sm border border-white/30 px-1 font-mono leading-tight min-[641px]:inline-block">{keys}</kbd>
  </button>
}

const address = /^(?:[a-z][\w+.-]*:\/\/|\/)/i

function documentHitPath(hit: SearchHit, scope: Exclude<SearchType, 'task'>) {
  if (scope === 'annotation') {
    // Native search names the annotation in its canonical URI, not a separate ID field.
    const id = /^rinto:\/\/annotation\/([a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})$/i.exec(hit.uri)?.[1]
    if (!id || (hit.annotation_id != null && hit.annotation_id !== id)) return null
    return documentSearchDestination({ ...hit, annotation_id: id }, 'annotation')
  }
  return documentSearchDestination(hit, hit.block_id ? 'block' : scope)
}

function SearchDialog({ close, opener, shortcut, configure }: { close: () => void; opener: HTMLElement | null; shortcut: string; configure: (key: string) => void }) {
  const t = useT()
  const navigate = useNavigate()
  const input = useRef<HTMLInputElement>(null)
  const restoreFocus = useRef(true)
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
      const responses = await Promise.allSettled(scopes.map(async scope => {
        const result = await searchResources(query, scope, controller.signal)
        return { index: result.index_status, hits: result.data.map(hit => ({ ...hit, scope })) }
      }))
      if (controller.signal.aborted) return
      const results = responses.flatMap(response => response.status === 'fulfilled' ? response.value.hits : [])
      const incomplete = responses.some(response => response.status === 'fulfilled' &&
        (response.value.index === 'building' || response.value.index === 'incomplete'))
      const failure = responses.find(response => response.status === 'rejected')
      setHits(results)
      const unavailable = responses.some(r => r.status === 'rejected' && r.reason instanceof ApiError && r.reason.status === 503)
      const warning = unavailable ? t('pub.searchUnavailable') : failure
        ? failure.reason instanceof ApiError ? failure.reason.summary : t('globalSearch.searchFailed') : ''
      setMessage([warning, incomplete && t('globalSearch.incomplete')].filter(Boolean).join(' ') || (results.length ? '' : t('globalSearch.empty')))
    }, 300)
    return () => { clearTimeout(timer); controller.abort() }
  }, [query, type, t])

  async function openResource(value: string, hit?: SearchHit & { scope: SearchType }) {
    resolving.current?.abort()
    const controller = new AbortController()
    resolving.current = controller
    setMessage(t('common.loading'))
    try {
      const path = hit && hit.scope !== 'task' ? documentHitPath(hit, hit.scope) :
        await searchDestination(value, controller.signal)
      if (controller.signal.aborted) return
      if (!path) { setMessage(t('globalSearch.invalid')); return }
      restoreFocus.current = false
      close(); navigate(path)
    } catch (error) { if (!controller.signal.aborted) setMessage(error instanceof ApiError ? error.summary : t('globalSearch.failed')) }
  }
  function update(value: string) { resolving.current?.abort(); setText(value) }
  return <Modal open title={t('globalSearch.title')} onClose={close} onOpenAutoFocus={e => { e.preventDefault(); input.current?.focus() }}
    onCloseAutoFocus={e => {
      e.preventDefault()
      if (restoreFocus.current && opener?.isConnected) opener.focus({ preventScroll: true })
    }}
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
          e.preventDefault()
          const hit = address.test(query) ? undefined : hits[selected]
          const value = hit?.uri ?? (address.test(query) ? query : '')
          if (value) void openResource(value, hit)
        }
      }} />
    <label>{t('globalSearch.scope')} <select value={type} onChange={e => { resolving.current?.abort(); setType(e.target.value as typeof type); input.current?.focus() }}>
      {(['all', ...searchTypes] as const).map(item => <option key={item} value={item}>{t(`globalSearch.${item}`)}</option>)}
    </select></label>
    <p role="status">{message}</p>
    <ul role="listbox" aria-label={t('globalSearch.title')} id="global-results" className="max-h-[45vh] overflow-y-auto">{hits.map((hit, i) => <li key={`${hit.uri}:${hit.revision_id ?? ''}:${i}`} id={`global-hit-${i}`} role="option" aria-selected={selected === i}
      className="cursor-pointer border-b p-2 aria-selected:bg-muted" onMouseDown={e => e.preventDefault()} onClick={() => void openResource(hit.uri, hit)}>
      <small>{t(`globalSearch.${hit.scope}`)}</small> <strong>{hit.title || hit.uri}</strong>
      {hit.scope !== 'task' && hit.revision_id && <small className="block break-all text-muted-foreground">{hit.revision_id}{hit.block_id && <> · {hit.block_id}</>}</small>}
      {hit.excerpt && <span className="block line-clamp-2">{hit.excerpt}</span>}
    </li>)}</ul>
    <Button variant="ghost" className="max-w-full whitespace-normal text-left [overflow-wrap:anywhere]" aria-pressed={recording}
      onBlur={() => setRecording(false)} onClick={() => setRecording(true)} onKeyDown={e => {
      if (!recording || e.key === 'Tab' || e.key === 'Escape') return
      e.preventDefault(); const key = chord(e.nativeEvent)
      if (key) { configure(key); setRecording(false); input.current?.focus() }
    }}>{recording ? t('globalSearch.record') : `${t('globalSearch.shortcut')}: ${shortcutLabel(shortcut)}`}</Button>
  </Modal>
}
