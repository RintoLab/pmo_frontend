/** Reload bookkeeping only. Never persist a message, access token, grant, or file.
 * PMO (not this tab or a matching history row) decides the submission's status. */
export class PendingChatImages {
  private storageUnavailable = false
  private memory = new Map<string, string[]>()
  private key(session: string) { return `pmo:chat:pending-images:${session}` }

  list(session: string): string[] {
    if (this.storageUnavailable) return this.memory.get(session) ?? []
    try {
      const raw: unknown = JSON.parse(sessionStorage.getItem(this.key(session)) ?? '[]')
      if (Array.isArray(raw) && raw.every((id): id is string => typeof id === 'string')) return raw
    } catch { this.storageUnavailable = true }
    return this.memory.get(session) ?? []
  }

  set(session: string, id: string, pending: boolean): void {
    const ids = new Set(this.list(session))
    if (pending) ids.add(id)
    else ids.delete(id)
    const next = [...ids]
    if (next.length) this.memory.set(session, next)
    else this.memory.delete(session)
    if (this.storageUnavailable) return
    try {
      if (next.length) sessionStorage.setItem(this.key(session), JSON.stringify(next))
      else sessionStorage.removeItem(this.key(session))
    } catch { this.storageUnavailable = true }
  }
}
