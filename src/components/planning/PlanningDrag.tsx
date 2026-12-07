import { useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { pendingMime, scheduledMime } from './requirementDragData'

export function PlanningDropZone({ children, className, disabled, date, onAdd, onMove }: {
  children: ReactNode
  className?: string
  disabled: boolean
  date?: string
  onAdd?: (id: string) => void
  onMove: (id: string) => void
}) {
  const [over, setOver] = useState(false)
  const accepts = (transfer: DataTransfer) => !disabled && (
    transfer.types.includes(scheduledMime) || (onAdd && transfer.types.includes(pendingMime))
  )
  return <div data-plan-date={date} className={cn('outline-none transition-colors',
    over && !disabled && 'bg-primary-soft/55 ring-2 ring-primary/45 ring-inset', className)}
    onDragEnter={event => {
      if (!accepts(event.dataTransfer)) return
      event.preventDefault()
      setOver(true)
    }}
    onDragOver={event => {
      if (!accepts(event.dataTransfer)) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'move'
    }}
    onDragLeave={event => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false)
    }}
    onDrop={event => {
      setOver(false)
      if (!accepts(event.dataTransfer)) return
      event.preventDefault()
      event.stopPropagation()
      const scheduled = event.dataTransfer.getData(scheduledMime)
      const pending = event.dataTransfer.getData(pendingMime)
      if (scheduled) onMove(scheduled)
      else if (pending) onAdd?.(pending)
    }}>{children}</div>
}
