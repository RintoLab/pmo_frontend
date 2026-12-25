export type MobilePanelDismisser = {
  mobilePanelOpen?: boolean
  dismissMobilePanel?: () => void
} | null | undefined

/**
 * Dismiss the narrow-screen context drawer before opening a modal dialog
 * (such as CasePicker) so Radix Dialog never competes with the z-20 drawer
 * or main[inert].
 */
export function dismissMobilePanelBefore<T extends unknown[]>(
  workbench: MobilePanelDismisser,
  action: (...args: T) => void,
): (...args: T) => void {
  return (...args: T) => {
    if (workbench?.mobilePanelOpen) workbench.dismissMobilePanel?.()
    action(...args)
  }
}
