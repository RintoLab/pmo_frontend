import { useState } from 'react'
import { ChevronDown, Type } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { DocReaderSettings } from '@/hooks/useDocReaderSettings'
import { DOC_READER_SIZE } from '@/hooks/useDocReaderSettings'
import type { MessageKey } from '@/i18n'
import { useT } from '@/i18n/context'
import type { CodeThemeId } from '@/lib/codeThemes'
import { CODE_THEME_OPTIONS } from '@/lib/codeThemes'
import type { DocFontId } from '@/lib/docFonts'
import { DOC_FONT_OPTIONS, getFontOption } from '@/lib/docFonts'
import type { MermaidThemeId } from '@/lib/mermaidThemes'
import { MERMAID_THEME_OPTIONS } from '@/lib/mermaidThemes'
import { cn } from '@/lib/utils'

/**
 * 文档阅读设置弹层：标题 / 正文 / 代码 三个 tab。
 * 标题/正文：字体下拉 + 字号滑杆；代码：高亮主题 + Mermaid 主题。
 */

type TabId = 'heading' | 'body' | 'code'

function FontSelect({
  value,
  onChange,
  'aria-label': ariaLabel,
}: {
  value: DocFontId
  onChange: (id: DocFontId) => void
  'aria-label': string
}) {
  const t = useT()
  const current = getFontOption(value)

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={ariaLabel}
          className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-md border border-input bg-card px-2.5 py-[9px] text-left text-[0.95rem] text-card-foreground outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/15"
        >
          <span
            className="min-w-0 truncate"
            style={current.stack ? { fontFamily: current.stack } : undefined}
          >
            {t(`doc.reader.font.${value}`)}
          </span>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="min-w-[var(--radix-dropdown-menu-trigger-width)]"
      >
        <DropdownMenuRadioGroup
          value={value}
          onValueChange={(next) => onChange(next as DocFontId)}
        >
          {DOC_FONT_OPTIONS.map((opt) => (
            <DropdownMenuRadioItem
              key={opt.id}
              value={opt.id}
              style={opt.stack ? { fontFamily: opt.stack } : undefined}
            >
              {t(`doc.reader.font.${opt.id}`)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function ThemeSelect<T extends string>({
  value,
  onChange,
  options,
  ariaLabel,
}: {
  value: T
  onChange: (id: T) => void
  options: ReadonlyArray<{ id: T; labelKey: MessageKey }>
  ariaLabel: string
}) {
  const t = useT()
  const current = options.find((o) => o.id === value) ?? options[0]

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={ariaLabel}
          className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-md border border-input bg-card px-2.5 py-[9px] text-left text-[0.95rem] text-card-foreground outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/15"
        >
          <span className="min-w-0 truncate">{t(current.labelKey)}</span>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="max-h-72 min-w-[var(--radix-dropdown-menu-trigger-width)] overflow-y-auto"
      >
        <DropdownMenuRadioGroup
          value={value}
          onValueChange={(next) => onChange(next as T)}
        >
          {options.map((opt) => (
            <DropdownMenuRadioItem key={opt.id} value={opt.id}>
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

function FontTabPanel({
  fontId,
  fontLabel,
  size,
  onFontChange,
  onSizeChange,
}: {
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
        <FontSelect aria-label={fontLabel} value={fontId} onChange={onFontChange} />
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
}: {
  value: DocReaderSettings
  onChange: (patch: Partial<DocReaderSettings>) => void
}) {
  const t = useT()
  const [tab, setTab] = useState<TabId>('heading')

  const tabs = [
    { id: 'heading' as const, label: t('doc.reader.font.heading') },
    { id: 'body' as const, label: t('doc.reader.font.body') },
    { id: 'code' as const, label: t('doc.reader.code') },
  ]

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={t('doc.reader.settings')}
          title={t('doc.reader.settings')}
          className="flex cursor-pointer items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-1.5 text-[0.88rem] text-muted-foreground transition-colors hover:text-heading"
        >
          <Type className="size-4" />
          {t('doc.reader.settings')}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="flex w-72 max-w-none flex-col gap-3"
        onInteractOutside={keepOpenForDropdown}
        onFocusOutside={keepOpenForDropdown}
      >
        <div
          className="flex rounded-full border border-border bg-muted p-0.5"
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
                'flex-1 cursor-pointer rounded-full px-2.5 py-1.5 text-[0.85rem] transition-colors',
                tab === item.id
                  ? 'bg-card font-semibold text-heading shadow-sm'
                  : 'text-muted-foreground hover:text-heading',
              )}
            >
              {item.label}
            </button>
          ))}
        </div>

        {tab === 'heading' ? (
          <FontTabPanel
            fontId={value.heading}
            fontLabel={t('doc.reader.font.heading')}
            size={value.headingSize}
            onFontChange={(id) => onChange({ heading: id })}
            onSizeChange={(headingSize) => onChange({ headingSize })}
          />
        ) : tab === 'body' ? (
          <FontTabPanel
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
              <ThemeSelect<CodeThemeId>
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
              <ThemeSelect<MermaidThemeId>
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
        )}
      </PopoverContent>
    </Popover>
  )
}
