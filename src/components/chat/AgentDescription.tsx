import { Anchor, Root } from '@radix-ui/react-popover'
import { useEffect, useRef, useState } from 'react'
import { InlineMarkdown } from '@/components/docs/InlineMarkdown'
import { PopoverContent } from '@/components/ui/popover'
import { cn } from '@/lib/utils'

function overflows(node: HTMLElement | null) {
  return !!node && (node.scrollHeight > node.clientHeight || node.scrollWidth > node.clientWidth)
}

/** The menu item itself owns keyboard focus; its description is a separate touch target. */
export function AgentDescription({ id, description, inMenu, rowFocused }: {
  id?: string
  description?: string | null
  inMenu?: boolean
  rowFocused?: boolean
}) {
  const text = description?.trim()
  const anchor = useRef<HTMLSpanElement>(null)
  const tip = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const showIfClipped = () => setOpen(overflows(anchor.current))

  useEffect(() => {
    setOpen(Boolean(rowFocused) && overflows(anchor.current))
  }, [rowFocused, text])

  if (!text) return null
  return (
    <Root open={open} onOpenChange={setOpen}>
      <Anchor asChild>
        <span ref={anchor} id={id} tabIndex={inMenu ? undefined : 0}
          className={cn('mt-0.5 text-xs leading-snug font-normal text-muted-foreground focus-visible:outline-ring',
            inMenu ? 'line-clamp-2 break-words whitespace-pre-line' : 'block truncate')}
          onFocus={showIfClipped} onBlur={() => setOpen(false)}
          onPointerEnter={(event) => { if (event.pointerType === 'mouse') showIfClipped() }}
          onPointerLeave={(event) => {
            if (event.pointerType === 'mouse' && !tip.current?.contains(event.relatedTarget as Node | null)) setOpen(false)
          }}
          onPointerDown={(event) => event.stopPropagation()}
          onPointerUp={(event) => event.stopPropagation()}
          onClick={(event) => { event.stopPropagation(); showIfClipped() }}
        ><InlineMarkdown text={text} renderLinks={false} /></span>
      </Anchor>
      <PopoverContent ref={tip} role="tooltip" side={inMenu ? 'bottom' : 'top'} sideOffset={0} collisionPadding={8}
        className="z-[70] data-[state=closed]:hidden max-h-[var(--radix-popover-content-available-height)] w-max max-w-[min(22rem,calc(100vw-1rem))] overflow-y-auto text-xs leading-relaxed font-normal break-words whitespace-pre-line"
        onOpenAutoFocus={(event) => event.preventDefault()} onCloseAutoFocus={(event) => event.preventDefault()}
        onPointerLeave={(event) => {
          if (event.pointerType === 'mouse' && !anchor.current?.contains(event.relatedTarget as Node | null)) setOpen(false)
        }}
        onPointerDown={(event) => event.stopPropagation()} onPointerUp={(event) => event.stopPropagation()}
        onClick={(event) => event.stopPropagation()}
      ><InlineMarkdown text={text} renderLinks={false} /></PopoverContent>
    </Root>
  )
}
