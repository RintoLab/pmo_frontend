/** Share one scope across protected reads/results for the current document binding and session.
 * On loss of access, clear protected UI data and invalidate; on route/session change replace the scope.
 * A request abort only stops waiting, never cancels a server-side write.
 */
export function createPendingRequestScope() {
  let controller = new AbortController()
  function isCurrent(signal: AbortSignal) {
    return controller.signal === signal && !signal.aborted
  }
  function invalidate() {
    controller.abort()
    controller = new AbortController()
  }
  return {
    capture: () => controller.signal,
    isCurrent,
    invalidate,
    // A late rejection from a previous view must not clear a newer authorized read.
    clearAccess(signal: AbortSignal) {
      if (!isCurrent(signal)) return false
      invalidate()
      return true
    },
  }
}
