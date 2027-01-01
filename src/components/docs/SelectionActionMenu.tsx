import { useEffect, useRef, useState } from 'react'
import {
  Bot,
  Copy,
  MessageSquarePlus,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  X,
  type LucideIcon,
} from 'lucide-react'
import { useT } from '@/i18n/context'
import { cn } from '@/lib/utils'
import type { AnnotationKind } from '@/types/docs'

export type SelectionAction = AnnotationKind | 'chat'

const MENU_ITEMS: {
  kind: SelectionAction
  icon: LucideIcon
  shortcut: string
  className: string
}[] = [
  {
    kind: 'chat',
    icon: Bot,
    shortcut: '1',
    className: 'text-primary hover:bg-primary-soft',
  },
  {
    kind: 'agree',
    icon: ThumbsUp,
    shortcut: '2',
    className: 'text-success hover:bg-success-soft',
  },
  {
    kind: 'comment',
    icon: MessageSquarePlus,
    shortcut: '3',
    className: 'text-primary hover:bg-primary-soft',
  },
  {
    kind: 'disagree',
    icon: ThumbsDown,
    shortcut: '4',
    className: 'text-warning hover:bg-warning-soft',
  },
  {
    kind: 'remove',
    icon: Trash2,
    shortcut: '5',
    className: 'text-destructive hover:bg-destructive-soft',
  },
]

const SHORTCUT_ACTION: Record<string, SelectionAction> = Object.fromEntries(
  MENU_ITEMS.flatMap(({ kind, shortcut }) =>
    [shortcut, `Digit${shortcut}`, `Numpad${shortcut}`].map((key) => [key, kind]),
  ),
)

/**
 * 划选 / 选中已有批注后的轻量动作菜单。
 * - 新建选区：AI 对话 + 4 个意图按钮 + 复制
 * - 已有批注：同上 + 删除批注（快捷键为 6）
 * 快捷键：隐藏 input 持焦接收 1–5（及可选 6 / Delete）/ Esc、Ctrl/Cmd+C
 *
 * 批注动作会「复用同一锚点新建一条同级批注」，只在锚点能指到具体文字
 * 时才成立；指不到时调用方直接不渲染本组件（见 DocumentPage 的 visible）。
 */
export function SelectionActionMenu({
  visible,
  fromSelection,
  anchorRect,
  busy = false,
  authorLoading = false,
  showChat = true,
  showAnnotations = true,
  bottomInset = 0,
  onAction,
  onCopy,
  onClear,
  onDelete,
}: {
  visible: boolean
  fromSelection: boolean
  anchorRect: DOMRect | null
  busy?: boolean
  authorLoading?: boolean
  /** 隐藏 AI 对话项（如未接入对话的宿主） */
  showChat?: boolean
  showAnnotations?: boolean
  /** 底部需要避让的额外高度（如移动端展开态底部批注抽屉） */
  bottomInset?: number
  onAction: (kind: SelectionAction) => void
  onCopy: () => void
  onClear: () => void
  /** 传入时展示「删除批注」按钮（选中已有批注） */
  onDelete?: () => void
}) {
  const t = useT()
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const trapRef = useRef<HTMLInputElement | null>(null)
  const onActionRef = useRef(onAction)
  const onCopyRef = useRef(onCopy)
  const onClearRef = useRef(onClear)
  const onDeleteRef = useRef(onDelete)
  const busyRef = useRef(busy)
  const authorLoadingRef = useRef(authorLoading)
  authorLoadingRef.current = authorLoading
  onActionRef.current = onAction
  onCopyRef.current = onCopy
  onClearRef.current = onClear
  onDeleteRef.current = onDelete
  busyRef.current = busy

  const showDelete = Boolean(onDelete)
  const visibleItems = MENU_ITEMS.filter(item => item.kind === 'chat' ? showChat : showAnnotations)

  useEffect(() => {
    if (!visible) {
      setPos(null)
      return
    }
    const baseWidth = 48 + visibleItems.length * 38
    const width = showDelete ? baseWidth + 60 : baseWidth
    const statusClearance =
      typeof window !== 'undefined' && window.matchMedia('(max-width: 640px)').matches
        ? 44
        : 24
    const maxTop = Math.max(8, window.innerHeight - 56 - statusClearance - bottomInset)
    if (!anchorRect) {
      setPos({ top: Math.min(96, maxTop), left: Math.max(12, window.innerWidth / 2 - width / 2) })
      return
    }
    // anchorRect 退到整个 block 时可能很高、顶部已滚出视口，夹住下界别让
    // 菜单掉出视口，同时避开底部状态栏与底部抽屉。
    let top = Math.max(8, anchorRect.top - 48)
    top = Math.min(top, maxTop)
    let left = anchorRect.left + anchorRect.width / 2 - width / 2
    left = Math.min(window.innerWidth - width - 12, Math.max(12, left))
    setPos({ top, left })
  }, [visible, anchorRect, showDelete, visibleItems.length, bottomInset])

  // 高亮重绘和隐藏输入框聚焦都会改变原生选区，不能靠选区是否折叠判断外部点击。
  useEffect(() => {
    if (!visible || !fromSelection) return
    const dismissOutside = (event: PointerEvent) => {
      if (menuRef.current?.contains(event.target as Node)) return
      onClearRef.current()
    }
    // 焦点转移到快捷键输入框之前，Esc 也应能关闭选区菜单。
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return
      event.preventDefault()
      event.stopPropagation()
      onClearRef.current()
    }
    document.addEventListener('pointerdown', dismissOutside, true)
    document.addEventListener('keydown', dismissOnEscape, true)
    return () => {
      document.removeEventListener('pointerdown', dismissOutside, true)
      document.removeEventListener('keydown', dismissOnEscape, true)
    }
  }, [visible, fromSelection])

  // 隐藏 input 持焦，菜单统一处理按键，Tab 移到按钮后快捷键仍可用。
  useEffect(() => {
    if (!visible || !pos) return
    const input = trapRef.current
    const menu = menuRef.current
    if (!input || !menu) return

    const onKeyDown = (e: KeyboardEvent) => {
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.altKey &&
        !e.shiftKey &&
        (e.code === 'KeyC' || e.key.toLowerCase() === 'c')
      ) {
        e.preventDefault()
        e.stopPropagation()
        if (!e.repeat && !busyRef.current) onCopyRef.current()
        return
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (e.repeat) return

      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClearRef.current()
        return
      }

      if (
        onDeleteRef.current &&
        (e.key === '6' ||
          e.code === 'Digit6' ||
          e.code === 'Numpad6' ||
          e.key === 'Delete' ||
          e.key === 'Backspace')
      ) {
        if (busyRef.current) return
        e.preventDefault()
        e.stopPropagation()
        onDeleteRef.current()
        return
      }

      const kind = SHORTCUT_ACTION[e.code] ?? SHORTCUT_ACTION[e.key]
      if (!kind || (kind === 'chat' ? !showChat : !showAnnotations) || busyRef.current || authorLoadingRef.current) return

      e.preventDefault()
      e.stopPropagation()
      onActionRef.current(kind)
    }

    menu.addEventListener('keydown', onKeyDown)

    // 两帧后 focus，避开划选 mouseup 同帧的焦点争抢
    let id2 = 0
    const id1 = window.requestAnimationFrame(() => {
      id2 = window.requestAnimationFrame(() => {
        input.focus({ preventScroll: true })
      })
    })

    return () => {
      window.cancelAnimationFrame(id1)
      window.cancelAnimationFrame(id2)
      menu.removeEventListener('keydown', onKeyDown)
    }
  }, [visible, pos, showDelete, showChat, showAnnotations])

  if (!visible || !pos) return null

  return (
    <div
      ref={menuRef}
      role="toolbar"
      aria-label={t('ann.menu.label')}
      data-ann-composer="1"
      className={cn(
        'fixed z-50 flex items-center gap-0.5 rounded-full border border-border bg-card p-1 shadow-lg',
      )}
      style={{ top: pos.top, left: pos.left }}
      onMouseDown={(e) => e.stopPropagation()}
      onMouseUp={(e) => e.stopPropagation()}
    >
      {/* 快捷键接收器：持焦；不用 sr-only（部分浏览器对 clip 掉的 input 不派发键） */}
      <input
        ref={trapRef}
        type="text"
        inputMode="none"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        aria-label={t('ann.menu.label')}
        tabIndex={0}
        value=""
        onChange={() => {
          /* controlled empty — 按键只走 keydown */
        }}
        className="pointer-events-none absolute top-1 left-1 h-px w-px opacity-0"
      />

      {visibleItems.map((item) => {
        const label = item.kind === 'chat' ? t('ann.menu.chat') : t(`ann.kind.${item.kind}`)
        const hint = `${label} (${item.shortcut})`
        return (
          <button
            key={item.kind}
            type="button"
            data-ann-kind={item.kind}
            disabled={busy || authorLoading}
            title={hint}
            aria-keyshortcuts={item.shortcut}
            aria-label={hint}
            onClick={() => onAction(item.kind)}
            className={cn(
              'relative flex size-9 cursor-pointer items-center justify-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50',
              item.className,
            )}
          >
            <item.icon className="size-4" />
            <kbd
              aria-hidden
              className="pointer-events-none absolute right-0.5 bottom-0.5 rounded px-0.5 text-[0.55rem] leading-none font-semibold text-current opacity-55"
            >
              {item.shortcut}
            </kbd>
          </button>
        )
      })}

      <button
        type="button"
        disabled={busy}
        title={`${t('ann.menu.copy')} (Ctrl+C / ⌘C)`}
        aria-keyshortcuts="Control+c Meta+c"
        aria-label={`${t('ann.menu.copy')} (Ctrl+C / ⌘C)`}
        onClick={onCopy}
        className="relative flex size-9 cursor-pointer items-center justify-center rounded-full text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Copy className="size-4" />
      </button>

      {showDelete ? (
        <>
          <span
            aria-hidden
            className="mx-0.5 h-5 w-px shrink-0 bg-border"
          />
          <button
            type="button"
            data-ann-kind="delete-annotation"
            disabled={busy}
            title={`${t('ann.delete')} (6)`}
            aria-keyshortcuts="6 Delete"
            aria-label={`${t('ann.delete')} (6)`}
            onClick={() => onDelete?.()}
            className={cn(
              'relative flex size-9 cursor-pointer items-center justify-center rounded-full transition-colors',
              'text-destructive hover:bg-destructive-soft',
              'disabled:cursor-not-allowed disabled:opacity-50',
            )}
          >
            <X className="size-4" strokeWidth={2.25} />
            <kbd
              aria-hidden
              className="pointer-events-none absolute right-0.5 bottom-0.5 rounded px-0.5 text-[0.55rem] leading-none font-semibold text-current opacity-55"
            >
              6
            </kbd>
          </button>
        </>
      ) : null}
    </div>
  )
}
