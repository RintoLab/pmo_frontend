import { useState } from 'react'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { useI18n } from '@/i18n/context'
import type { BlockCollabCluster } from '@/lib/annCollab'
import { truncateQuote } from '@/lib/annotations'
import { cn } from '@/lib/utils'
import type { Annotation } from '@/types/docs'

/**
 * 段旁协作态 gutter：按 block 聚合色点。
 * 多条 → 最高优先级点 + 数字；点开列出本段各条。
 */
export function BlockCollabGutter({
  cluster,
  onSelect,
}: {
  cluster: BlockCollabCluster
  onSelect: (ann: Annotation) => void
}) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const label = t(`ann.collab.${cluster.visual}`)
  const countLabel =
    cluster.count > 1
      ? t('ann.gutter.count', { n: cluster.count })
      : label

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            'doc-ann-gutter-btn',
            `doc-ann-collab--${cluster.visual}`,
          )}
          title={countLabel}
          aria-label={countLabel}
          onMouseDown={(e) => e.preventDefault()}
        >
          <span className="doc-ann-collab__dot" aria-hidden />
          {cluster.count > 1 ? (
            <span className="doc-ann-gutter-btn__n">
              {cluster.count > 9 ? '9+' : cluster.count}
            </span>
          ) : null}
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="left"
        align="start"
        sideOffset={6}
        className="w-64 p-2"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <div className="px-1.5 pb-1.5 text-[0.72rem] font-semibold tracking-wide text-muted-foreground uppercase">
          {t('ann.gutter.title', { n: cluster.count })}
        </div>
        <ul className="flex max-h-64 flex-col gap-0.5 overflow-y-auto">
          {cluster.items.map(({ annotation, visual }) => (
            <li key={annotation.id}>
              <button
                type="button"
                className="flex w-full cursor-pointer items-start gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-muted"
                onClick={() => {
                  setOpen(false)
                  onSelect(annotation)
                }}
              >
                <span
                  className={cn(
                    'ann-collab-glyph mt-1',
                    `ann-collab-glyph--${visual}`,
                  )}
                  title={t(`ann.collab.${visual}`)}
                >
                  <span className="doc-ann-collab__dot" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[0.7rem] text-muted-foreground">
                    {t(`ann.collab.${visual}`)}
                  </span>
                  <span className="line-clamp-2 text-[0.82rem] leading-snug text-heading">
                    {truncateQuote(annotation.body, 72)}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  )
}
