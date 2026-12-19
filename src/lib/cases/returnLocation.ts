export interface CaseReturnState {
  returnTo: string
  returnLabel?: string
}

/** Reject protocol-relative or external URLs when restoring in-app navigation. */
export function isSafeReturnPath(value: unknown): value is string {
  return typeof value === 'string' && /^\/(?![\\/])/.test(value)
}

export function buildCaseReturnState(
  pathname: string,
  search = '',
  returnLabel?: string,
): CaseReturnState | undefined {
  const target = `${pathname}${search}`
  if (!isSafeReturnPath(target)) return undefined
  return returnLabel ? { returnTo: target, returnLabel } : { returnTo: target }
}

export function readCaseReturnTarget(
  locationState: unknown,
  fallbackPath = '/cases',
): { to: string; label: string | null; isCustom: boolean } {
  if (
    typeof locationState === 'object' &&
    locationState !== null &&
    'returnTo' in locationState
  ) {
    const record = locationState as { returnTo?: unknown; returnLabel?: unknown }
    if (isSafeReturnPath(record.returnTo)) {
      return {
        to: record.returnTo,
        label: typeof record.returnLabel === 'string' && record.returnLabel.trim()
          ? record.returnLabel
          : null,
        isCustom: true,
      }
    }
  }
  return { to: fallbackPath, label: null, isCustom: false }
}
