import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { CheckCircle2, CircleAlert, Info, TriangleAlert } from 'lucide-react'
import { useT } from '@/i18n/context'
import type { MessageKey } from '@/i18n'
import { FlashContext, type FlashApi, type FlashInput, type FlashVariant } from '@/components/ui/flashContext'

type FlashItem = FlashInput & { id: string; variant: FlashVariant }

const FlashItemContext = createContext<FlashItem | null>(null)
const FlashScopeContext = createContext<{
  activeModal: string | undefined
  registerModal: (id: string) => () => void
} | null>(null)
const labelKeys: Record<FlashVariant, MessageKey> = {
  error: 'alert.error',
  info: 'alert.info',
  success: 'alert.success',
  warning: 'alert.warning',
}
const icons = {
  error: CircleAlert,
  info: Info,
  success: CheckCircle2,
  warning: TriangleAlert,
} as const

export function FlashProvider({ children }: { children: ReactNode }) {
  const [item, setItem] = useState<FlashItem | null>(null)
  const [scopes, setScopes] = useState<string[]>([])
  const registerModal = useCallback((id: string) => {
    setScopes((current) => [...current, id])
    return () => setScopes((current) => current.filter((scope) => scope !== id))
  }, [])
  const activeModal = scopes.at(-1)
  const scope = useMemo(() => ({ activeModal, registerModal }), [activeModal, registerModal])
  const idSeq = useRef(0)
  const show = useCallback((input: FlashInput) => {
    const id = `flash-${++idSeq.current}`
    setItem({ ...input, id, variant: input.variant ?? 'info' })
    return id
  }, [])
  const dismiss = useCallback((id: string) => {
    setItem((current) => current?.id === id ? null : current)
  }, [])
  const clear = useCallback(() => setItem(null), [])

  const api = useMemo<FlashApi>(() => ({
    show,
    dismiss,
    clear,
    success: (message, opts) => show({ ...opts, message, variant: 'success' }),
    error: (message, opts) => show({ ...opts, message, variant: 'error' }),
    info: (message, opts) => show({ ...opts, message, variant: 'info' }),
    warning: (message, opts) => show({ ...opts, message, variant: 'warning' }),
  }), [show, dismiss, clear])

  return <FlashContext.Provider value={api}>
    <FlashScopeContext.Provider value={scope}>
      <FlashItemContext.Provider value={item}>{children}</FlashItemContext.Provider>
    </FlashScopeContext.Provider>
  </FlashContext.Provider>
}

/** Put the single flash surface in the shell unless a participating modal owns focus. */
export function FlashViewport() {
  const scope = useContext(FlashScopeContext)
  return scope?.activeModal ? null : <FlashContents />
}

/** Keep flash keyboard- and screen-reader-accessible inside Radix's focus scope,
 * while pinning it visually to the workbench status row, not the modal body. */
export function ModalFlashViewport() {
  const id = useId()
  const scope = useContext(FlashScopeContext)
  const registerModal = scope?.registerModal
  useLayoutEffect(() => registerModal?.(id), [id, registerModal])

  if (scope?.activeModal !== id) return null
  return <div className="workbench-flash-overlay workbench-status fixed inset-s-0 bottom-0 z-10 flex w-max max-w-[calc(100%-0.5rem)] items-center pl-2">
    <FlashContents />
  </div>
}

function FlashContents() {
  const t = useT()
  const item = useContext(FlashItemContext)
  const dismiss = useContext(FlashContext)?.dismiss
  const region = useRef<HTMLDivElement>(null)
  const message = useRef<HTMLDivElement>(null)
  const [interacting, setInteracting] = useState(false)

  useEffect(() => {
    if (!item?.duration || item.duration < 0 || interacting) return
    const timer = window.setTimeout(() => dismiss?.(item.id), item.duration)
    return () => window.clearTimeout(timer)
  }, [item, dismiss, interacting])

  const Icon = item ? icons[item.variant] : null
  const label = item ? item.title ?? t(labelKeys[item.variant]) : null

  return <div
    ref={region}
    tabIndex={-1}
    className="flex h-full min-w-0 items-center focus:outline-none"
    data-slot={item ? 'flash' : undefined}
    onFocus={() => setInteracting(true)}
    onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setInteracting(false)
    }}
  >
    <div
      ref={message}
      role="status"
      aria-atomic="true"
      tabIndex={item ? 0 : undefined}
      title={item && label ? `${label}: ${item.message}` : undefined}
      className="min-w-0 overflow-x-auto whitespace-nowrap [scrollbar-width:none] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white"
    >
      {item && Icon && <span key={item.id} className="inline-flex items-center gap-1.5" ref={(element) => {
        if (element && message.current) message.current.scrollLeft = 0
      }}>
        <Icon className="size-3.5 shrink-0" aria-hidden />
        <strong className="max-[640px]:sr-only">{label}:</strong>
        <span>{item.message}</span>
      </span>}
    </div>
    {item && <button type="button" className="workbench-status-action shrink-0 underline underline-offset-2" onClick={() => {
      region.current?.focus()
      dismiss?.(item.id)
    }}>
      {t('flash.clear')}
    </button>}
  </div>
}
