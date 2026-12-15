import { useRef, useState } from 'react'
import { BookOpen, ChevronDown, X } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  DOC_READER_SIZE,
  type DocReaderSettings,
} from '@/lib/docReaderSettings'
import type { MessageKey } from '@/i18n'
import { useT } from '@/i18n/context'
import type { CodeThemeId } from '@/lib/codeThemes'
import { CODE_THEME_OPTIONS } from '@/lib/codeThemes'
import type { DocFontId } from '@/lib/docFonts'
import { DOC_FONT_OPTIONS } from '@/lib/docFonts'
import type { MermaidThemeId } from '@/lib/mermaidThemes'
import { MERMAID_THEME_OPTIONS } from '@/lib/mermaidThemes'
import { cn } from '@/lib/utils'

/**
 * 文档阅读设置弹层：标题 / 正文 / 代码 三个 tab。
 * 标题/正文：字体下拉 + 字号滑杆；代码：高亮主题 + Mermaid 主题。
 */

type TabId = 'heading' | 'body' | 'code'

function revealSelected(menu: HTMLDivElement | null) {
  if (!menu) return
  const frame = requestAnimationFrame(() => {
    if (!menu.isConnected || menu.dataset.state !== 'open') return
    const item = menu.querySelector<HTMLElement>('[aria-checked=true]')
    item?.focus({ preventScroll: true })
    item?.scrollIntoView({ block: 'nearest' })
  })
  return () => cancelAnimationFrame(frame)
}

type MenuState = { onMenuChange?: (open: boolean) => void }

function ReaderChoice<T extends string>({
  value, onChange, options, ariaLabel, onMenuChange, font = false,
}: MenuState & {
  font?: boolean
  value: T
  onChange: (id: T) => void
  options: ReadonlyArray<{ id: T; labelKey: MessageKey; stack?: string }>
  ariaLabel: string
}) {
  const t = useT()
  const current = options.find((o) => o.id === value) ?? options[0]
  const draft = !!onMenuChange
  return (
    <DropdownMenu modal={draft} onOpenChange={onMenuChange}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={ariaLabel}
          className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-md border border-input bg-card px-2.5 py-[9px] text-left text-[0.95rem] text-card-foreground outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/15"
        >
          <span className="min-w-0 truncate" style={{ fontFamily: current.stack }}>{t(current.labelKey)}</span>
          <ChevronDown className="size-4 shrink-0" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        ref={draft ? revealSelected : undefined}
        collisionPadding={draft ? 8 : undefined}
        className={draft
          ? 'max-h-[var(--radix-dropdown-menu-content-available-height)] w-[var(--radix-dropdown-menu-trigger-width)] min-w-0 overflow-y-auto overscroll-contain'
          : cn('min-w-[var(--radix-dropdown-menu-trigger-width)]', !font && 'max-h-72 overflow-y-auto')}
      >
        <DropdownMenuRadioGroup value={value} onValueChange={(next) => onChange(next as T)}>
          {options.map((opt) => (
            <DropdownMenuRadioItem key={opt.id} value={opt.id} style={{ fontFamily: opt.stack }}
              onPointerLeave={draft ? e => {
                // Layout shifts under a parked pointer must not steal keyboard focus.
                if (e.currentTarget !== document.activeElement || e.currentTarget.matches(':focus-visible')) e.preventDefault()
              } : undefined}
              className={draft ? 'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring [@media(width<=640px)]:min-h-11' : undefined}>
              {t(opt.labelKey)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function SizeSlider({
  value,
  onChange,
}: {
  value: number
  onChange: (size: number) => void
}) {
  const t = useT()
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between">
        <span className="text-[0.8rem] font-semibold text-muted-foreground">
          {t('doc.reader.size')}
        </span>
        <span className="text-[0.8rem] text-muted-foreground tabular-nums">{value}px</span>
      </div>
      <input
        type="range"
        min={DOC_READER_SIZE.min}
        max={DOC_READER_SIZE.max}
        step={DOC_READER_SIZE.step}
        value={value}
        aria-label={t('doc.reader.size')}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full cursor-pointer accent-primary"
      />
    </div>
  )
}

const fonts = DOC_FONT_OPTIONS.map(({ id, stack }) => ({ id, stack: stack ?? undefined, labelKey: `doc.reader.font.${id}` as const }))

function FontTabPanel({
  fontId,
  fontLabel,
  size,
  onFontChange,
  onSizeChange,
  onMenuChange,
}: MenuState & {
  fontId: DocFontId
  fontLabel: string
  size: number
  onFontChange: (id: DocFontId) => void
  onSizeChange: (size: number) => void
}) {
  const t = useT()
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <span className="text-[0.8rem] font-semibold text-muted-foreground">
          {t('doc.reader.font')}
        </span>
        <ReaderChoice<DocFontId> font ariaLabel={fontLabel} value={fontId} onChange={onFontChange} options={fonts} onMenuChange={onMenuChange} />
      </div>
      <SizeSlider value={size} onChange={onSizeChange} />
    </div>
  )
}

/** 嵌套下拉的 portal 在 popover 外，需阻止 popover 把点击当成 outside 关掉 */
function keepOpenForDropdown(event: Event) {
  const target = event.target
  if (
    target instanceof Element &&
    target.closest('[data-slot="dropdown-menu-content"]')
  ) {
    event.preventDefault()
  }
}

export function ReaderSettings({
  value,
  onChange,
  draftBook,
}: {
  draftBook?: { hint: string; onOpen: () => void }
  value: DocReaderSettings
  onChange: (patch: Partial<DocReaderSettings>) => void
}) {
  const t = useT()
  const [tab, setTab] = useState<TabId>('heading')

  // While a portaled picker owns the pointer, dismiss only that layer.
  const [choosing, setChoosing] = useState(false)
  const onMenuChange = draftBook ? setChoosing : undefined
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)

  const tabs = [
    { id: 'heading' as const, label: t('doc.reader.font.heading') },
    { id: 'body' as const, label: t('doc.reader.font.body') },
    { id: 'code' as const, label: t('doc.reader.code') },
  ]

  const content = tab === 'heading' ? (
    <FontTabPanel
      onMenuChange={onMenuChange}
      fontId={value.heading}
      fontLabel={t('doc.reader.font.heading')}
      size={value.headingSize}
      onFontChange={(id) => onChange({ heading: id })}
      onSizeChange={(headingSize) => onChange({ headingSize })}
    />
  ) : tab === 'body' ? (
    <FontTabPanel
      onMenuChange={onMenuChange}
      fontId={value.body}
      fontLabel={t('doc.reader.font.body')}
      size={value.size}
      onFontChange={(id) => onChange({ body: id })}
      onSizeChange={(size) => onChange({ size })}
    />
  ) : (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <span className="text-[0.8rem] font-semibold text-muted-foreground">
          {t('doc.reader.codeTheme')}
        </span>
        <ReaderChoice<CodeThemeId>
          onMenuChange={onMenuChange}
          value={value.codeTheme}
          onChange={(codeTheme) => onChange({ codeTheme })}
          options={CODE_THEME_OPTIONS}
          ariaLabel={t('doc.reader.codeTheme')}
        />
        <p className="text-[0.75rem] leading-snug text-muted-foreground">
          {t('doc.reader.codeTheme.hint')}
        </p>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="text-[0.8rem] font-semibold text-muted-foreground">
          {t('doc.reader.mermaidTheme')}
        </span>
        <ReaderChoice<MermaidThemeId>
          onMenuChange={onMenuChange}
          value={value.mermaidTheme}
          onChange={(mermaidTheme) => onChange({ mermaidTheme })}
          options={MERMAID_THEME_OPTIONS}
          ariaLabel={t('doc.reader.mermaidTheme')}
        />
        <p className="text-[0.75rem] leading-snug text-muted-foreground">
          {t('doc.reader.mermaidTheme.hint')}
        </p>
      </div>
    </div>
  )

  function outside(event: Event) {
    if (draftBook && choosing) event.preventDefault()
    else keepOpenForDropdown(event)
  }

  return (
    <Popover open={open} onOpenChange={next => {
      if (next) draftBook?.onOpen()
      setOpen(next)
    }}>
      <PopoverTrigger asChild>
        <button ref={trigger}
          type="button"
          aria-label={t('doc.reader.settings')}
          title={t('doc.reader.settings')}
          className="workbench-status-action border-l border-white/25"
        >
          <BookOpen aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        side="top"
        sideOffset={6}
        className={cn('flex w-72 max-w-none flex-col gap-2 rounded-[10px] p-2', draftBook &&
          'max-h-[var(--radix-popover-content-available-height)] max-w-[var(--radix-popover-content-available-width)]')}
        ref={panel}
        aria-label={t('doc.reader.settings')}
        collisionPadding={draftBook ? 8 : undefined}
        onOpenAutoFocus={draftBook ? event => {
          event.preventDefault()
          panel.current?.querySelector<HTMLElement>('[aria-selected=true]')?.focus({ preventScroll: true })
        } : undefined}
        onCloseAutoFocus={draftBook ? event => {
          event.preventDefault()
          trigger.current?.focus({ preventScroll: true })
        } : undefined}
        onInteractOutside={outside}
        onFocusOutside={outside}
      >
        {draftBook ? (
          <Tabs value={tab} onValueChange={id => setTab(id as TabId)} className="min-h-0 gap-2">
            <div className="flex shrink-0 items-center gap-1">
              <TabsList aria-label={t('doc.reader.settings')} className="min-w-0 flex-1 flex-nowrap rounded-md p-0.5">
                {tabs.map(item => (
                  <TabsTrigger key={item.id} value={item.id}
                    className="flex-1 rounded-sm px-1 text-[0.82rem] [@media(width<=640px)]:min-h-11">
                    {item.label}
                  </TabsTrigger>
                ))}
              </TabsList>
              <button type="button" aria-label={t('common.close')} onClick={() => setOpen(false)}
                className="grid size-8 shrink-0 place-items-center rounded-md hover:bg-muted focus-visible:outline-ring [@media(width<=640px)]:size-11">
                <X aria-hidden className="size-4" />
              </button>
            </div>
            <TabsContent value={tab} key={tab} className="min-h-0 overflow-y-auto overscroll-contain px-1 pb-1 [@media(width<=640px)]:[&_:is(input,button)]:min-h-11">
              <p className="mb-2 text-xs text-muted-foreground">{draftBook.hint}</p>
              {content}
            </TabsContent>
          </Tabs>
        ) : (
          <>
            <div
              className="flex rounded-md border border-border bg-muted/70 p-0.5"
              role="tablist"
              aria-label={t('doc.reader.settings')}
            >
              {tabs.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.id}
                  onClick={() => setTab(item.id)}
                  className={cn(
                    'flex-1 cursor-pointer rounded-[5px] px-2.5 py-1.5 text-[0.82rem] transition-colors',
                    tab === item.id
                      ? 'bg-card text-heading shadow-sm'
                      : 'text-muted-foreground hover:text-heading',
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {content}
          </>
        )}
      </PopoverContent>
    </Popover>
  )
}
