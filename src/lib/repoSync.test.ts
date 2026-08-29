import { describe, expect, it } from 'vitest'
import {
  getRepoSyncState,
  isValidRepoName,
  repoSyncSnapshotChanged,
  suggestedRepoNameFromGitUrl,
} from '@/lib/repoSync'

const syncedAt = '2026-08-29T10:00:00Z'
const error = 'git fetch failed (exit 128): fatal: Authentication failed'

describe('repository name validation', () => {
  it.each(['a', '0', 'frontend.web', 'api_v2', 'repo-name'])('accepts %s', (name) => {
    expect(isValidRepoName(name)).toBe(true)
  })

  it.each(['my repo', '../etc', '-x', '_x', '.hidden', ''])('rejects %s', (name) => {
    expect(isValidRepoName(name)).toBe(false)
  })
})

describe('suggestedRepoNameFromGitUrl', () => {
  it.each([
    ['https://github.com/org/repo.git', 'repo'],
    ['https://github.com/org/repo/', 'repo'],
    ['git@github.com:org/my-repo.git', 'my-repo'],
    ['ssh://git@github.com:org/api_v2.git', 'api_v2'],
    ['github.com/org/frontend.web', 'frontend.web'],
    ['https://gitlab.com/group/sub/My Repo.git', 'My-Repo'],
    ['not a url', 'not-a-url'],
    ['', ''],
  ])('parses %s', (url, name) => {
    expect(suggestedRepoNameFromGitUrl(url)).toBe(name)
  })
})

describe('repository sync state', () => {
  it('distinguishes all four field combinations', () => {
    expect(getRepoSyncState({ last_synced_at: null, last_sync_error: null })).toBe(
      'waiting',
    )
    expect(getRepoSyncState({ last_synced_at: syncedAt, last_sync_error: null })).toBe(
      'synced',
    )
    expect(getRepoSyncState({ last_synced_at: syncedAt, last_sync_error: error })).toBe(
      'stale',
    )
    expect(getRepoSyncState({ last_synced_at: null, last_sync_error: error })).toBe(
      'unavailable',
    )
  })

  it('keeps the successful timestamp meaningful when a later sync fails', () => {
    expect(
      getRepoSyncState({ last_synced_at: syncedAt, last_sync_error: error }),
    ).toBe('stale')
  })

  it('detects either sync field changing', () => {
    const waiting = { last_synced_at: null, last_sync_error: null }
    expect(
      repoSyncSnapshotChanged(waiting, {
        last_synced_at: syncedAt,
        last_sync_error: null,
      }),
    ).toBe(true)
    expect(
      repoSyncSnapshotChanged(waiting, {
        last_synced_at: null,
        last_sync_error: error,
      }),
    ).toBe(true)
    expect(repoSyncSnapshotChanged(waiting, waiting)).toBe(false)
  })
})

