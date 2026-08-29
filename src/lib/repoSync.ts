import type { ProjectRepo } from '@/types/api'

export const REPO_NAME_PATTERN = '[A-Za-z0-9][A-Za-z0-9._-]*'
const REPO_NAME_REGEX = new RegExp(`^${REPO_NAME_PATTERN}$`)
export const REPO_SYNC_POLL_INTERVAL_MS = 4_000
export const REPO_SYNC_TIMEOUT_MS = 120_000

export function isValidRepoName(value: string): boolean {
  return REPO_NAME_REGEX.test(value)
}

/** 从 git URL / scp 路径取出最后一段，并压成合法仓库名。解析不出则返回空串。 */
export function suggestedRepoNameFromGitUrl(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''

  let path = trimmed
  const scp = trimmed.match(/^(?:ssh:\/\/)?git@[^:]+:(.+)$/i)
  if (scp) {
    path = scp[1]
  } else {
    try {
      const href = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
        ? trimmed
        : `https://${trimmed}`
      path = new URL(href).pathname
    } catch {
      path = trimmed
    }
  }

  const last =
    path
      .split(/[\\/]/)
      .filter(Boolean)
      .pop()
      ?.replace(/\.git$/i, '') ?? ''

  let decoded = last
  try {
    decoded = decodeURIComponent(last)
  } catch {
    decoded = last
  }

  return decoded.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[^A-Za-z0-9]+/, '')
}

export type RepoSyncState =
  | 'waiting'
  | 'synced'
  | 'stale'
  | 'unavailable'

export function getRepoSyncState(
  repo: Pick<ProjectRepo, 'last_synced_at' | 'last_sync_error'>,
): RepoSyncState {
  if (repo.last_sync_error) {
    return repo.last_synced_at ? 'stale' : 'unavailable'
  }
  return repo.last_synced_at ? 'synced' : 'waiting'
}

export function repoSyncSnapshotChanged(
  before: Pick<ProjectRepo, 'last_synced_at' | 'last_sync_error'>,
  after: Pick<ProjectRepo, 'last_synced_at' | 'last_sync_error'>,
): boolean {
  return (
    before.last_synced_at !== after.last_synced_at ||
    before.last_sync_error !== after.last_sync_error
  )
}

