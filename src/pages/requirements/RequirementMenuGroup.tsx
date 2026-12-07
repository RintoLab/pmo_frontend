import { useId, type ReactNode } from 'react'

// Row padding and group-heading padding share the same title column. The active
// indicator is inset so it doesn't shift the title or the trailing metadata.
export const menuRow = 'flex min-h-8 max-[640px]:min-h-11 w-full items-center justify-between gap-2 rounded-sm px-2 py-1 text-left text-[13px] text-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:bg-primary/10 aria-[current=page]:text-primary aria-[current=page]:shadow-[inset_2px_0_var(--color-primary)]'

export function RequirementMenuGroup({ title, count, empty, children }: {
  title: string; count: number; empty?: string; children: ReactNode
}) {
  const id = useId()
  return <section aria-labelledby={id}>
    <h3 id={id} className="flex items-baseline justify-between gap-2 px-2 font-[family-name:var(--ui)] text-[13px] font-semibold text-heading">
      {title} <span className="shrink-0 text-xs font-normal tabular-nums text-muted-foreground">{count}</span>
    </h3>
    {count ? <ul>{children}</ul> : <p className="px-2 pt-1 text-xs text-muted-foreground">{empty}</p>}
  </section>
}
