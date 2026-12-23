import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Search } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { Modal } from '@/components/ui/modal'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/api/errors'
import { knowledgeRevisionPath, readKnowledgeExact } from '@/api/knowledgeRevisions'
import { draftBookRevisionPath, readDraftBookExact } from '@/api/draftBookBusiness'
import { readExactRequirementBody, requirementRevisionPath } from '@/api/requirementBody'
import { readBusinessSearch } from '@/api/businessSearch'
import { availableBusinessSources, businessSearchController, businessSearchQuery, hitKey, type BusinessSource, type BusinessSearchHit, type BusinessSearchState } from '@/lib/businessSearch'
import { readChainProblem, sameRevision } from '@/lib/businessRevision'
import { useT } from '@/i18n/context'
import { useDraftBookCredentialLoss } from '@/hooks/draftBookWorkspace'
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
  const ordinaryQuery = useRef<AbortController | null>(null)
  const businessTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [recording, setRecording] = useState(false)
  const [text, setText] = useState('')
  const [type, setType] = useState<SearchType | 'all' | 'business'>('all')
  const [sources, setSources] = useState<readonly BusinessSource[]>(availableBusinessSources)
  const sourceLabel = (source: BusinessSource) => t({ draft_book_item: 'draftBusiness.searchSource', requirement_body: 'requirementBody.title',
    fact: 'knowledge.facts', habit: 'knowledge.habits' }[source] as 'draftBusiness.searchSource' | 'requirementBody.title' | 'knowledge.facts' | 'knowledge.habits')
  const [business, setBusiness] = useState<BusinessSearchState>({ kind: 'idle' })
  const credentialLoss = useDraftBookCredentialLoss()
  const businessSearch = useMemo(() => businessSearchController(readBusinessSearch, next => {
    if (next.kind !== 'ready') { resolving.current?.abort(); setSelected(0); setMessage('') }
    setBusiness(next)
    if (next.kind === 'unauthenticated') credentialLoss?.report(next.error)
  }), [credentialLoss])
  const [hits, setHits] = useState<(SearchHit & { scope: SearchType })[]>([])
  const [selected, setSelected] = useState(0)
  const [message, setMessage] = useState('')
  const query = text.trim()
  const isBusiness = type === 'business'
  const page = isBusiness && business.kind === 'ready' ? business.page : null
  const resultCount = isBusiness ? page?.items.length ?? 0 : hits.length
  const cancelPending = useCallback(() => {
    resolving.current?.abort()
    ordinaryQuery.current?.abort()
    if (businessTimer.current !== null) clearTimeout(businessTimer.current)
    businessSearch.clear()
  }, [businessSearch])
  const clearForCredentialLoss = useCallback(() => {
    cancelPending()
    setHits([])
    setMessage(t('draftBusiness.searchDenied'))
  }, [cancelPending, t])
  const reportUnauthorized = useCallback((error: unknown, signal: AbortSignal) => {
    if (signal.aborted || !(error instanceof ApiError) || error.status !== 401) return false
    if (credentialLoss) credentialLoss.report(error)
    else clearForCredentialLoss()
    return true
  }, [credentialLoss, clearForCredentialLoss])
  useLayoutEffect(() => credentialLoss?.subscribe(clearForCredentialLoss), [credentialLoss, clearForCredentialLoss])
  useLayoutEffect(() => () => { resolving.current?.abort(); ordinaryQuery.current?.abort() }, [])
  function dismiss() { cancelPending(); close() }
  useEffect(() => {
    if (!isBusiness) return
    const params = businessSearchQuery(query, sources)
    const timer = params ? setTimeout(() => { void businessSearch.setQuery(params) }, 300) : null
    businessTimer.current = timer
    return () => {
      if (timer !== null) clearTimeout(timer)
      businessTimer.current = null
      businessSearch.clear()
    }
  }, [isBusiness, query, sources, businessSearch])
  useEffect(() => {
    setHits([]); setSelected(0); setMessage('')
    if (isBusiness || !query || address.test(query)) return
    const controller = new AbortController()
    ordinaryQuery.current = controller
    const timer = setTimeout(async () => {
      if (controller.signal.aborted) return
      setMessage(t('common.loading'))
      const scopes = type === 'all' ? searchTypes : [type]
      const responses = await Promise.allSettled(scopes.map(async scope => {
        try {
          const result = await searchResources(query, scope, controller.signal)
          return { index: result.index_status, hits: result.data.map(hit => ({ ...hit, scope })) }
        } catch (error) {
          // A 401 belongs to the credential, not just one source. Stop the
          // batch immediately so a slower success cannot repopulate results.
          reportUnauthorized(error, controller.signal)
          throw error
        }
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
    return () => { clearTimeout(timer); controller.abort(); ordinaryQuery.current = null }
  }, [query, type, isBusiness, reportUnauthorized, t])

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
      dismiss(); navigate(path)
    } catch (error) {
      if (controller.signal.aborted || reportUnauthorized(error, controller.signal)) return
      setMessage(error instanceof ApiError ? error.summary : t('globalSearch.failed'))
    }
  }
  async function openBusinessHit(hit: BusinessSearchHit) {
    resolving.current?.abort()
    const controller = new AbortController()
    resolving.current = controller
    setMessage(t('common.loading'))
    try {
      const revision = hit.revision
      const snapshot = revision.source === 'draft_book_item'
        ? await readDraftBookExact(revision, revision.revisionId, controller.signal)
        : revision.source === 'requirement_body'
          ? await readExactRequirementBody(revision, controller.signal)
          : await readKnowledgeExact(revision, controller.signal)
      if (controller.signal.aborted) return
      if (!sameRevision(snapshot.revision, revision) ||
          ((revision.source === 'draft_book_item' || revision.source === 'requirement_body') && snapshot.format !== 'dedicated')) {
        businessSearch.clear(); setMessage(t('draftBusiness.hitUnavailable')); return
      }
      restoreFocus.current = false
      dismiss(); navigate(revision.source === 'draft_book_item' ? draftBookRevisionPath(revision) :
        revision.source === 'requirement_body' ? requirementRevisionPath(revision) : knowledgeRevisionPath(revision))
    } catch (error) {
      if (controller.signal.aborted || reportUnauthorized(error, controller.signal)) return
      if (readChainProblem(error) === 'access-lost') businessSearch.clear()
      setMessage(t('draftBusiness.hitUnavailable'))
    }
  }
  function update(value: string) {
    resolving.current?.abort(); setMessage('')
    if (value.trim() !== query) { cancelPending(); setHits([]); setSelected(0) }
    setText(value)
  }
  const businessMessage = business.kind === 'denied' || business.kind === 'unauthenticated' ? t('draftBusiness.searchDenied')
    : business.kind === 'request-too-long' ? t('knowledge.c.searchTooLong')
    : business.kind === 'failed' ? t('globalSearch.searchFailed')
      : business.kind === 'loading' ? t('common.loading')
        : page ? `${t('requirementBody.searchTotal', { n: page.total })} · ${page.appliedSources.map(source => `${sourceLabel(source)}: ${page.counts[source]}`).join(' · ')}`
          : !sources.length ? t('draftBusiness.chooseSource') : query && !businessSearchQuery(query, sources) ? t('draftBusiness.queryLength') : ''
  return <Modal open title={t('globalSearch.title')} onClose={dismiss} onOpenAutoFocus={e => { e.preventDefault(); input.current?.focus() }}
    onCloseAutoFocus={e => {
      e.preventDefault()
      if (restoreFocus.current && opener?.isConnected) opener.focus({ preventScroll: true })
    }}
    onEscapeKeyDown={e => { if (recording || text) { e.preventDefault(); if (recording) setRecording(false); else update(''); input.current?.focus() } }}>
    <Input ref={input} role="combobox" aria-expanded={resultCount > 0} aria-controls="global-results" aria-activedescendant={resultCount ? `global-hit-${Math.min(selected, resultCount - 1)}` : undefined}
      aria-label={t('globalSearch.hint')} placeholder={t('globalSearch.hint')} value={text} onChange={e => update(e.target.value)} onKeyDown={e => {
        if (e.nativeEvent.isComposing) return
        const ctrl = e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey
        const step = e.key === 'ArrowDown' || (ctrl && e.key === 'n') ? 1 : e.key === 'ArrowUp' || (ctrl && e.key === 'p') ? -1 : 0
        if (step && resultCount) {
          e.preventDefault(); const next = (Math.min(selected, resultCount - 1) + step + resultCount) % resultCount
          setSelected(next); document.getElementById(`global-hit-${next}`)?.scrollIntoView({ block: 'nearest' })
        } else if (e.key === 'Enter') {
          e.preventDefault()
          if (isBusiness) {
            const hit = page?.items[Math.min(selected, resultCount - 1)]
            if (hit) void openBusinessHit(hit)
            return
          }
          const hit = address.test(query) ? undefined : hits[selected]
          const value = hit?.uri ?? (address.test(query) ? query : '')
          if (value) void openResource(value, hit)
        }
      }} />
    <label>{t('globalSearch.scope')} <select value={type} onChange={e => {
      cancelPending(); setHits([]); setMessage(''); setSelected(0)
      setType(e.target.value as typeof type); input.current?.focus()
    }}>
      {(['all', ...searchTypes] as const).map(item => <option key={item} value={item}>{t(`globalSearch.${item}`)}</option>)}
      <option value="business">{t('draftBusiness.searchScope')}</option>
    </select></label>
    {isBusiness && <div className="flex flex-wrap gap-3">{availableBusinessSources.map(source => <label className="flex items-center gap-2" key={source}>
      <input type="checkbox" checked={sources.includes(source)} onChange={event => {
        cancelPending(); setMessage(''); setSources(event.target.checked ? [...sources, source] : sources.filter(item => item !== source))
      }} />{sourceLabel(source)}</label>)}</div>}
    <p role="status">{message || (isBusiness ? businessMessage : '')}</p>
    <ul role="listbox" aria-label={t('globalSearch.title')} id="global-results" className="max-h-[45vh] overflow-y-auto">{isBusiness ? page?.items.map((hit, i) =>
      <li key={`${hitKey(hit)}:${hit.revision.revisionId}`} id={`global-hit-${i}`} role="option" aria-selected={Math.min(selected, resultCount - 1) === i}
        className="cursor-pointer border-b p-2 aria-selected:bg-muted" onMouseDown={e => e.preventDefault()} onClick={() => void openBusinessHit(hit)}>
        <small>{sourceLabel(hit.revision.source)} · {hit.revision.source === 'draft_book_item' ? t('worksets.version', { n: hit.revision.version }) : hit.revision.revisionId}</small> <strong>{hit.title}</strong><span className="block line-clamp-2">{hit.excerpt}</span>
      </li>) : hits.map((hit, i) => <li key={`${hit.uri}:${hit.revision_id ?? ''}:${i}`} id={`global-hit-${i}`} role="option" aria-selected={selected === i}
      className="cursor-pointer border-b p-2 aria-selected:bg-muted" onMouseDown={e => e.preventDefault()} onClick={() => void openResource(hit.uri, hit)}>
      <small>{t(`globalSearch.${hit.scope}`)}</small> <strong>{hit.title || hit.uri}</strong>
      {hit.scope !== 'task' && hit.revision_id && <small className="block break-all text-muted-foreground">{hit.revision_id}{hit.block_id && <> · {hit.block_id}</>}</small>}
      {hit.excerpt && <span className="block line-clamp-2">{hit.excerpt}</span>}
    </li>)}</ul>
    {page?.nextCursor && <Button size="sm" loading={business.kind === 'ready' && business.loadingMore} onClick={() => { setMessage(''); void businessSearch.more() }}>{t('draftBusiness.moreResults')}</Button>}
    <Button variant="ghost" className="max-w-full whitespace-normal text-left [overflow-wrap:anywhere]" aria-pressed={recording}
      onBlur={() => setRecording(false)} onClick={() => setRecording(true)} onKeyDown={e => {
      if (!recording || e.key === 'Tab' || e.key === 'Escape') return
      e.preventDefault(); const key = chord(e.nativeEvent)
      if (key) { configure(key); setRecording(false); input.current?.focus() }
    }}>{recording ? t('globalSearch.record') : `${t('globalSearch.shortcut')}: ${shortcutLabel(shortcut)}`}</Button>
  </Modal>
}
