import { useState } from 'react'

// Track only reversible cell intentions; the opening set remains immutable.
export function useCapabilitySelection() {
  const [changes, setChanges] = useState(new Set<string>())
  const [search, filter] = useState('')
  function toggle(id: string) {
    setChanges(prev => {
      const next = new Set(prev)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }
  return { changes, editor: { toggle, search, filter } }
}
