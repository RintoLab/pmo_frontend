import { useState } from 'react'

export function useTreeExpansion(initialExpanded = true) {
  const [state, setState] = useState(() => ({ defaultExpanded: initialExpanded, overrides: new Map<string, boolean>() }))
  return {
    allExpanded: state.defaultExpanded && ![...state.overrides.values()].includes(false),
    isExpanded: (id: string) => state.overrides.get(id) ?? state.defaultExpanded,
    toggle: (id: string) => setState((previous) => ({
      ...previous,
      overrides: new Map(previous.overrides).set(id, !(previous.overrides.get(id) ?? previous.defaultExpanded)),
    })),
    expandAll: () => setState({ defaultExpanded: true, overrides: new Map() }),
    collapseAll: () => setState({ defaultExpanded: false, overrides: new Map() }),
  }
}
