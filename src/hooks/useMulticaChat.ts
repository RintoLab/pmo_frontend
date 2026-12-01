import { useEffect, useState, useSyncExternalStore } from 'react'
import { ChatWindowController } from '@/lib/chatWindow'

/** Keep one controller per mounted chat window; use showList() when closing a retained panel. */
export function useMulticaChat() {
  const [controller] = useState(() => new ChatWindowController())
  const state = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState)
  useEffect(() => () => controller.close(), [controller])
  return { controller, state }
}
