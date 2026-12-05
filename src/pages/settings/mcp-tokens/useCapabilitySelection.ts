import { useState } from 'react'

export function useCapabilitySelection(initialKeys: readonly string[]) {
  const [selected, setSelected] = useState(() => new Set(initialKeys))
  function onSetChecked(keys: readonly string[], checked: boolean) {
    setSelected(current => {
      const next = new Set(current)
      for (const key of keys) {
        if (checked) next.add(key)
        else next.delete(key)
      }
      return next
    })
  }
  return { selected, onSetChecked }
}
