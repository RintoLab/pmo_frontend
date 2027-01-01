import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export function ReviewToolbar({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-wrap items-center justify-between gap-2 bg-background', className)}>
      {children}
    </div>
  )
}
