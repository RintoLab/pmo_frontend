import { chmodSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { assertLiveBinding, readBinding } from './dev-pair.mjs'

const fixture = {
  instance_id: 'pilot-a',
  sha: '1'.repeat(40),
  container_id: '2'.repeat(64),
  host: '127.0.0.1',
  port: 49172,
  api_proxy_target: 'http://api-pilot-a:4000',
  pairing_network: 'pmo-be-a_pairing',
}
let dir

function publish(roles) {
  dir ??= mkdtempSync(join(tmpdir(), 'pmo-dev-test-'))
  const path = join(dir, 'bindings.json')
  const pending = join(dir, 'pending')
  writeFileSync(pending, JSON.stringify({ roles }), { mode: 0o600 })
  renameSync(pending, path)
  return path
}

afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
  dir = undefined
})

describe('reading task bindings', () => {
  it('selects exactly the requested role and re-reads after replacement', () => {
    const path = publish({ pmo: fixture, other: { ...fixture, port: 50000 } })
    expect(readBinding(path, 'pmo')).toEqual(fixture)
    expect(readBinding(path, 'other').port).toBe(50000)
    publish({ pmo: { ...fixture, port: 50001 } })
    expect(readBinding(path, 'pmo').port).toBe(50001)
    expect(() => readBinding(path, 'other')).toThrow('No active binding')
  })

  it('rejects missing, malformed or readable-by-other-user records', () => {
    const path = publish({ pmo: fixture })
    expect(() => readBinding('', 'pmo')).toThrow('RINTO_DEV_BINDINGS')
    expect(() => readBinding(join(dir, 'missing'), 'pmo')).toThrow('Cannot read RINTO_DEV_BINDINGS')
    chmodSync(path, 0o644)
    expect(() => readBinding(path, 'pmo')).toThrow('not private')
    writeFileSync(path, 'invalid json')
    chmodSync(path, 0o600)
    expect(() => readBinding(path, 'pmo')).toThrow('Cannot read RINTO_DEV_BINDINGS')
  })

  it.each([
    ['host', '0.0.0.0'], ['port', '49172'], ['port', 0], ['port', 65536],
    ['container_id', '2'.repeat(12)], ['sha', 'main'],
    ['api_proxy_target', 'http://127.0.0.1:49172'], ['api_proxy_target', 'http://api-pilot-b:4000'],
    ['pairing_network', 'preview-ingress'],
  ])('rejects invalid %s = %s without fallback', (key, value) => {
    const path = publish({ main: fixture, pmo: { ...fixture, [key]: value } })
    expect(() => readBinding(path, 'pmo')).toThrow('Invalid backend binding')
  })
})

describe('checking the current container', () => {
  function container() {
    return {
      Id: fixture.container_id,
      State: { Running: true, Health: { Status: 'healthy' } },
      Config: {
        Hostname: fixture.container_id.slice(0, 12),
        Env: [`RINTO_INSTANCE_ID=${fixture.instance_id}`, `RINTO_WORKTREE_SHA=${fixture.sha}`],
        Labels: { 'com.docker.compose.project': 'pmo-be-a', 'com.docker.compose.service': 'api' },
      },
      NetworkSettings: {
        Networks: { [fixture.pairing_network]: { Aliases: ['api-pilot-a'] } },
        Ports: { '4000/tcp': [{ HostIp: fixture.host, HostPort: String(fixture.port) }] },
      },
    }
  }

  it('requires the selected running container, private alias and exact mapping', () => {
    expect(() => assertLiveBinding(fixture, container())).not.toThrow()
    expect(() => assertLiveBinding({ ...fixture, port: 50000 }, container())).toThrow('no longer matches')
    expect(() => assertLiveBinding({ ...fixture, pairing_network: 'other_pairing' }, container())).toThrow('no longer matches')
    expect(() => assertLiveBinding({ ...fixture, sha: '3'.repeat(40) }, container())).toThrow('no longer matches')
    const unhealthy = container()
    unhealthy.State.Health.Status = 'unhealthy'
    expect(() => assertLiveBinding(fixture, unhealthy)).toThrow('no longer matches')
    const ambiguous = container()
    ambiguous.NetworkSettings.Ports['4000/tcp'].push({ HostIp: '::1', HostPort: '49172' })
    expect(() => assertLiveBinding(fixture, ambiguous)).toThrow('no longer matches')
  })
})
