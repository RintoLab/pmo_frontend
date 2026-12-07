import type { DragEvent } from 'react'

export const pendingMime = 'application/x-rinto-pending-requirement'
export const scheduledMime = 'application/x-rinto-scheduled-requirement'

export function dragRequirement(event: DragEvent, id: string, scheduled: boolean, busy: boolean) {
  event.stopPropagation()
  if (busy) {
    event.preventDefault()
    return
  }
  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData(scheduled ? scheduledMime : pendingMime, id)
}
