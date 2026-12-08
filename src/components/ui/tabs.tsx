import * as TabsPrimitive from '@radix-ui/react-tabs'
import { cva, type VariantProps } from 'class-variance-authority'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

/**
 * Tabs：同一页面内的内容切片切换。
 * - pill：独立胶囊条（默认）
 * - line：底边下划线，更省纵向空间，适合资源详情等紧凑顶栏
 */
export function Tabs({
  className,
  ...props
}: ComponentProps<typeof TabsPrimitive.Root>) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      className={cn('flex flex-col gap-4', className)}
      {...props}
    />
  )
}

const tabsListVariants = cva('', {
  variants: {
    variant: {
      pill: 'inline-flex w-fit max-w-full flex-wrap items-center gap-0.5 rounded-full border border-border bg-muted/60 p-1',
      line: 'inline-flex w-full max-w-full flex-wrap items-center gap-0 border-b border-border',
      menu: 'flex flex-col gap-0.5 p-2',
    },
  },
  defaultVariants: {
    variant: 'pill',
  },
})

const tabsTriggerVariants = cva(
  [
    'inline-flex cursor-pointer items-center justify-center gap-1.5 font-medium whitespace-nowrap transition-colors outline-none',
    'focus-visible:ring-3 focus-visible:ring-ring/25',
    'disabled:pointer-events-none disabled:opacity-50',
    "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-3.5",
  ].join(' '),
  {
    variants: {
      variant: {
        menu: 'workbench-filter justify-start whitespace-normal',
        pill: [
          'rounded-full px-3.5 py-1.5 text-[0.9rem] text-muted-foreground',
          'hover:text-card-foreground',
          'data-[state=active]:bg-card data-[state=active]:text-heading data-[state=active]:shadow-sm',
          'data-[state=active]:[&_svg]:text-primary',
        ].join(' '),
        line: [
          '-mb-px rounded-none border-b-2 border-transparent px-3 py-2 text-[0.9rem] text-muted-foreground',
          'hover:text-card-foreground',
          'data-[state=active]:border-primary data-[state=active]:text-heading',
          'data-[state=active]:[&_svg]:text-primary',
        ].join(' '),
      },
    },
    defaultVariants: {
      variant: 'pill',
    },
  },
)

export function TabsList({
  className,
  variant = 'pill',
  ...props
}: ComponentProps<typeof TabsPrimitive.List> &
  VariantProps<typeof tabsListVariants>) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      data-variant={variant}
      className={cn(tabsListVariants({ variant }), className)}
      {...props}
    />
  )
}

export function TabsTrigger({
  className,
  variant = 'pill',
  ...props
}: ComponentProps<typeof TabsPrimitive.Trigger> &
  VariantProps<typeof tabsTriggerVariants>) {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(tabsTriggerVariants({ variant }), className)}
      {...props}
    />
  )
}

export function TabsContent({
  className,
  ...props
}: ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      className={cn(
        'min-w-0 outline-none focus-visible:ring-3 focus-visible:ring-ring/25',
        className,
      )}
      {...props}
    />
  )
}
