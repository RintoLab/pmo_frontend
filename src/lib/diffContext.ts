export type DiffContextWindow = {
  start: number
  end: number
  hiddenBefore: number
  hiddenAfter: number
}

export function getDiffContextWindow<T>(
  items: readonly T[],
  isChanged: (item: T) => boolean,
  contextBefore = 0,
  contextAfter = 0,
): DiffContextWindow {
  const firstChanged = items.findIndex(isChanged)
  if (firstChanged === -1) {
    return { start: 0, end: items.length, hiddenBefore: 0, hiddenAfter: 0 }
  }

  let lastChanged = items.length - 1
  while (!isChanged(items[lastChanged])) lastChanged--

  const start = Math.max(0, firstChanged - contextBefore)
  const end = Math.min(items.length, lastChanged + 1 + contextAfter)
  return {
    start,
    end,
    hiddenBefore: start,
    hiddenAfter: items.length - end,
  }
}
