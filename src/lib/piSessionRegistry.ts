import { createSessionId } from '@/api/piSession'

const REGISTRY_KEY = 'pmo-pi-sessions'
const ACTIVE_KEY = 'pmo-pi-active-session'

export type StoredPiSession = {
  id: string
  /** 展示标题；空则 UI 用占位文案 */
  title: string
  /** 最近一条用户/助手摘要 */
  preview: string
  createdAt: number
  updatedAt: number
  /**
   * 本地标记：join 得到 not_found / 已 close / 进程 exit。
   * 服务端不持久化，BEAM 重启后本地仍可能残留「活着」的记录，
   * 真正连上失败时再标 dead。
   */
  dead?: boolean
}

function canUseStorage(): boolean {
  try {
    return typeof localStorage !== 'undefined'
  } catch {
    return false
  }
}

function readList(): StoredPiSession[] {
  if (!canUseStorage()) return []
  try {
    const raw = localStorage.getItem(REGISTRY_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed
      .map(normalizeSession)
      .filter((s): s is StoredPiSession => s !== null)
      .sort((a, b) => b.updatedAt - a.updatedAt)
  } catch {
    return []
  }
}

function writeList(list: StoredPiSession[]): void {
  if (!canUseStorage()) return
  try {
    localStorage.setItem(REGISTRY_KEY, JSON.stringify(list))
  } catch {
    /* ignore quota */
  }
}

function normalizeSession(value: unknown): StoredPiSession | null {
  if (!value || typeof value !== 'object') return null
  const rec = value as Record<string, unknown>
  if (typeof rec.id !== 'string' || !rec.id) return null
  return {
    id: rec.id,
    title: typeof rec.title === 'string' ? rec.title : '',
    preview: typeof rec.preview === 'string' ? rec.preview : '',
    createdAt: typeof rec.createdAt === 'number' ? rec.createdAt : Date.now(),
    updatedAt: typeof rec.updatedAt === 'number' ? rec.updatedAt : Date.now(),
    dead: Boolean(rec.dead) || undefined,
  }
}

export function listStoredSessions(): StoredPiSession[] {
  return readList()
}

export function getStoredSession(id: string): StoredPiSession | null {
  return readList().find((s) => s.id === id) ?? null
}

export function getActiveSessionId(): string | null {
  if (!canUseStorage()) return null
  try {
    return localStorage.getItem(ACTIVE_KEY)
  } catch {
    return null
  }
}

export function setActiveSessionId(id: string | null): void {
  if (!canUseStorage()) return
  try {
    if (id) localStorage.setItem(ACTIVE_KEY, id)
    else localStorage.removeItem(ACTIVE_KEY)
  } catch {
    /* ignore */
  }
}

export function upsertStoredSession(
  patch: Partial<StoredPiSession> & { id: string },
): StoredPiSession {
  const list = readList()
  const idx = list.findIndex((s) => s.id === patch.id)
  const now = Date.now()
  let next: StoredPiSession
  if (idx >= 0) {
    next = {
      ...list[idx],
      ...patch,
      updatedAt: patch.updatedAt ?? now,
    }
    list[idx] = next
  } else {
    next = {
      id: patch.id,
      title: patch.title ?? '',
      preview: patch.preview ?? '',
      createdAt: patch.createdAt ?? now,
      updatedAt: patch.updatedAt ?? now,
      dead: patch.dead,
    }
    list.unshift(next)
  }
  writeList(list)
  return next
}

export function removeStoredSession(id: string): void {
  writeList(readList().filter((s) => s.id !== id))
  if (getActiveSessionId() === id) {
    const rest = readList()
    setActiveSessionId(rest[0]?.id ?? null)
  }
}

export function createStoredSession(partial?: {
  title?: string
  id?: string
}): StoredPiSession {
  const now = Date.now()
  const session: StoredPiSession = {
    id: partial?.id ?? createSessionId(),
    title: partial?.title ?? '',
    preview: '',
    createdAt: now,
    updatedAt: now,
  }
  const list = readList()
  list.unshift(session)
  writeList(list)
  setActiveSessionId(session.id)
  return session
}

/** 从首条用户消息生成标题 */
export function titleFromPrompt(message: string): string {
  const compact = message.replace(/\s+/g, ' ').trim()
  if (!compact) return ''
  return compact.length > 36 ? `${compact.slice(0, 36)}…` : compact
}

export function previewFromText(text: string): string {
  const compact = text.replace(/\s+/g, ' ').trim()
  if (!compact) return ''
  return compact.length > 80 ? `${compact.slice(0, 80)}…` : compact
}
