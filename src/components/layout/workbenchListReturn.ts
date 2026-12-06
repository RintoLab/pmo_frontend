import type { Location, To } from 'react-router-dom'

/** Keep list filters in history state without changing shareable detail URLs. */
export function workbenchListState({ pathname, search, hash }: Pick<Location, 'pathname' | 'search' | 'hash'>) {
  return search || hash ? { workbenchList: { pathname: pathname.replace(/\/+$/, '') || '/', search, hash } } : undefined
}

export function workbenchListReturn(pathname: string, state: unknown): To {
  const origin = (state as { workbenchList?: Partial<Location> } | null)?.workbenchList
  return origin?.pathname === pathname && typeof origin.search === 'string' && typeof origin.hash === 'string'
    ? { pathname, search: origin.search, hash: origin.hash }
    : pathname
}
