import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { cva } from 'class-variance-authority'
import { CheckCircle2, CircleAlert, Info, TriangleAlert, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useT } from '@/i18n/context'
import type { MessageKey } from '@/i18n'
import { Button } from '@/components/ui/button'

type FlashVariant = 'error' | 'info' | 'success' | 'warning'

type FlashInput = {
  message: string
  title?: string
  variant?: FlashVariant
  /** 自动关闭毫秒数；0 表示不自动关闭。默认 success/info 3200，error/warning 5000 */
  duration?: number
}

type FlashItem = {
  id: string
  message: string
  title?: string
  variant: FlashVariant
  duration: number
}

type FlashApi = {
  show: (input: FlashInput) => string
  success: (message: string, opts?: Omit<FlashInput, 'message' | 'variant'>) => string
  error: (message: string, opts?: Omit<FlashInput, 'message' | 'variant'>) => string
  info: (message: string, opts?: Omit<FlashInput, 'message' | 'variant'>) => string
  warning: (message: string, opts?: Omit<FlashInput, 'message' | 'variant'>) => string
  dismiss: (id: string) => void
  clear: () => void
}

const FlashContext = createContext<FlashApi | null>(null)

const DEFAULT_DURATION: Record<FlashVariant, number> = {
  success: 3200,
  info: 3200,
  warning: 5000,
  error: 5000,
}

const flashVariants = cva(
  'pointer-events-auto flex w-[min(360px,calc(100vw-2rem))] items-start gap-2.5 rounded-lg border bg-card px-3.5 py-3 text-card-foreground shadow-card outline-none',
  {
    variants: {
      variant: {
        error: 'border-destructive/25',
        info: 'border-info/25',
        success: 'border-success/25',
        warning: 'border-warning/25',
      } satisfies Record<FlashVariant, string>,
    },
    defaultVariants: {
      variant: 'info',
    },
  },
)

const iconClass: Record<FlashVariant, string> = {
  error: 'text-destructive',
  info: 'text-info',
  success: 'text-success',
  warning: 'text-warning',
}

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

let idSeq = 0
function nextId() {
  idSeq += 1
  return `flash-${idSeq}`
}

export function FlashProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<FlashItem[]>([])

  const dismiss = useCallback((id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id))
  }, [])

  const clear = useCallback(() => setItems([]), [])

  const show = useCallback((input: FlashInput) => {
    const variant = input.variant ?? 'info'
    const id = nextId()
    const item: FlashItem = {
      id,
      message: input.message,
      title: input.title,
      variant,
      duration: input.duration ?? DEFAULT_DURATION[variant],
    }
    setItems((prev) => [...prev, item].slice(-5))
    return id
  }, [])

  const api = useMemo<FlashApi>(
    () => ({
      show,
      dismiss,
      clear,
      success: (message, opts) => show({ ...opts, message, variant: 'success' }),
      error: (message, opts) => show({ ...opts, message, variant: 'error' }),
      info: (message, opts) => show({ ...opts, message, variant: 'info' }),
      warning: (message, opts) => show({ ...opts, message, variant: 'warning' }),
    }),
    [show, dismiss, clear],
  )

  return (
    <FlashContext.Provider value={api}>
      {children}
      <FlashViewport items={items} onDismiss={dismiss} />
    </FlashContext.Provider>
  )
}

export function useFlash(): FlashApi {
  const ctx = useContext(FlashContext)
  if (!ctx) {
    throw new Error('useFlash must be used within FlashProvider')
  }
  return ctx
}

function FlashViewport({
  items,
  onDismiss,
}: {
  items: FlashItem[]
  onDismiss: (id: string) => void
}) {
  if (typeof document === 'undefined') return null

  return createPortal(
    <div
      className="pointer-events-none fixed top-4 right-4 z-[80] flex flex-col items-end gap-2"
      aria-live="polite"
      aria-relevant="additions text"
    >
      {items.map((item) => (
        <FlashToast key={item.id} item={item} onDismiss={onDismiss} />
      ))}
    </div>,
    document.body,
  )
}

function FlashToast({
  item,
  onDismiss,
}: {
  item: FlashItem
  onDismiss: (id: string) => void
}) {
  const t = useT()
  const Icon = icons[item.variant]
  const leavingRef = useRef(false)
  const [leaving, setLeaving] = useState(false)

  const close = useCallback(() => {
    if (leavingRef.current) return
    leavingRef.current = true
    setLeaving(true)
    window.setTimeout(() => onDismiss(item.id), 150)
  }, [item.id, onDismiss])

  useEffect(() => {
    if (item.duration <= 0) return
    const timer = window.setTimeout(close, item.duration)
    return () => window.clearTimeout(timer)
  }, [item.duration, close])

  return (
    <div
      role="status"
      data-slot="flash"
      className={cn(
        flashVariants({ variant: item.variant }),
        leaving
          ? 'animate-out fade-out-0 slide-out-to-right-2 fill-mode-forwards duration-150'
          : 'animate-in fade-in-0 slide-in-from-right-2 duration-200',
      )}
    >
      <Icon className={cn('mt-0.5 size-4 shrink-0', iconClass[item.variant])} aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="text-[0.84rem] font-semibold leading-snug">
          {item.title ?? t(labelKeys[item.variant])}
        </div>
        <div className="mt-0.5 text-[0.9rem] leading-snug text-muted-foreground">{item.message}</div>
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-7 shrink-0 text-muted-foreground"
        onClick={close}
        aria-label={t('common.close')}
      >
        <X className="size-3.5" />
      </Button>
    </div>
  )
}

export type { FlashApi, FlashInput, FlashVariant, FlashItem }
