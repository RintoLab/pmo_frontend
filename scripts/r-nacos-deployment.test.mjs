import { describe, expect, it } from 'vitest'
import {
  classifyTrigger,
  decideDeployment,
  validateVersionConsistency,
} from './r-nacos-deployment.mjs'

const base = {
  localVersion: '1.2.3',
  localCommit: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  remoteVersion: '1.2.3',
  remoteCommit: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
}

describe('validateVersionConsistency', () => {
  it('accepts matching VERSION and package.json versions', () => {
    expect(validateVersionConsistency('1.2.3', '1.2.3')).toBe('1.2.3')
  })

  it('rejects mismatched versions', () => {
    expect(() => validateVersionConsistency('1.2.3', '1.2.4')).toThrow(
      'VERSION (1.2.3) must match package.json version (1.2.4)',
    )
  })
})

describe('classifyTrigger', () => {
  it('classifies supported deployment triggers', () => {
    expect(classifyTrigger('push', 'refs/heads/main')).toBe('main')
    expect(classifyTrigger('push', 'refs/tags/v1.2.3')).toBe('tag')
    expect(classifyTrigger('workflow_dispatch', 'refs/heads/feature')).toBe('manual')
  })

  it('rejects unsupported triggers', () => {
    expect(() => classifyTrigger('push', 'refs/heads/feature')).toThrow('Unsupported deployment trigger')
  })
})

describe('decideDeployment', () => {
  it.each([
    ['main skips the same version regardless of commit', { trigger: 'main', remoteCommit: 'b'.repeat(40) }, false],
    ['main deploys a different version', { trigger: 'main', remoteVersion: '1.2.2' }, true],
    ['tag skips the same version and commit', { trigger: 'tag' }, false],
    ['tag deploys the same version at a different commit', { trigger: 'tag', remoteCommit: 'b'.repeat(40) }, true],
    ['tag deploys a different version regardless of commit', { trigger: 'tag', remoteVersion: '1.2.2' }, true],
    [
      'manual deploys regardless of version and commit',
      { trigger: 'manual', remoteVersion: '1.2.3', remoteCommit: 'a'.repeat(40) },
      true,
    ],
  ])('%s', (_name, overrides, expected) => {
    expect(decideDeployment({ ...base, ...overrides }).shouldDeploy).toBe(expected)
  })

  it('deploys a tag when no remote state exists', () => {
    expect(
      decideDeployment({ ...base, trigger: 'tag', remoteVersion: '', remoteCommit: '' }).shouldDeploy,
    ).toBe(true)
  })

  it('compares commits case-insensitively', () => {
    expect(
      decideDeployment({ ...base, trigger: 'tag', localCommit: 'A'.repeat(40) }).shouldDeploy,
    ).toBe(false)
  })
})
