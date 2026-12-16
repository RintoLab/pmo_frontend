import { expect, it, vi } from 'vitest'
import { ApiError } from '@/api/errors'
import type { McpCredential, McpTokenCatalog, McpTokenChange } from '@/api/mcpTokens'
import { execute, preview, type Outcome, type Review } from './changes'
import { approved, isAction, knownKeys, protocolName, retired } from './permissions'
import { snapshot, validateCatalog, type Snapshot } from './snapshot'

function fixtures() {
  const actor = { id: 'agent', name: 'Twin', kind: 'agent' as const }
  const human = { ...actor, id: 'human', kind: 'human' as const }
  const catalog: McpTokenCatalog = {
    catalog_version: 'v', mapping_version: 'r8.1', completion_enabled: true,
    actors: [actor, human], tools: [], prompts: [], resources: [], resource_templates: [],
    cells: approved.map(cell => ({ ...cell, capability_keys: [...cell.capability_keys] })),
  }
  for (const key of [...knownKeys, 'tool:future']) {
    const kind = key.startsWith('prompt:') ? 'prompt' : key.startsWith('tool:') ? 'tool' : 'resource_template'
    catalog[`${kind}s`].push({ key, kind, name: isAction(key) ? protocolName(key) : 'future', description: '', aliases: [] })
  }
  const row = (id: string, ...capability_keys: string[]): McpCredential => ({
    id, actor, capability_keys, baseline: id, grant_revision: '9007199254740993', status: 'active',
    issued_at: '2026-01-01T00:00:00Z', revoked_at: null, write_block: null, unknown_capability_keys: [], retired_capability_keys: [],
  })
  const tokens: McpCredential[] = [
    row('a', 'tool:document-show', 'tool:requirement_update', 'tool:future'),
    { ...row('b', 'tool:document-bind_label'), retired_capability_keys: [retired[0]] },
    row('c', 'tool:document-reply_annotation'),
    { ...row('d', 'tool:requirement_update'), actor: human },
    { ...row('e'), retired_capability_keys: [...retired] },
    { ...row('f', 'tool:document-show'), write_block: 'restricted' },
    { ...row('g', 'tool:document-show'), unknown_capability_keys: ['tool:old'] },
    { ...row('h', 'tool:document-show'), status: 'actor_unavailable' },
    row('i', 'tool:future'), row('j'), row('k', 'tool:label-list'),
  ]
  const data = snapshot(catalog, { tokens, catalog_version: 'v', complete: true })!
  const review: Review = { data, mode: 'batch', ...preview(data) }
  const live = structuredClone(data)
  const outcomes = new Map<string, Outcome>()
  const read = vi.fn(async () => live)
  const patch = vi.fn(async (id: string, change: McpTokenChange) => {
    const target = live.byId.get(id)!
    target.capability_keys = [...change.capability_keys]
    target.grant_revision = String(BigInt(target.grant_revision) + 1n)
    target.baseline = 'next-' + id
    return structuredClone(target)
  })
  const run = (stop = () => false) => execute(review, new AbortController().signal, stop,
    (id, state) => outcomes.set(id, state), { read, patch })
  return { data, live, review, read, patch, run, outcomes }
}

it('rejects changed cell identity, duplicates, family and protocol mismatches', () => {
  const { data } = fixtures()
  for (const breakIt of [
    (c: McpTokenCatalog) => { c.cells[0].capability_keys[0] = 'tool:future' },
    (c: McpTokenCatalog) => { c.cells[0].capability_keys.reverse(); c.cells.push(c.cells[0]) },
    (c: McpTokenCatalog) => { c.tools.push(c.tools[0]) },
    (c: McpTokenCatalog) => { c.tools[0].name = 'wrong' },
    (c: McpTokenCatalog) => { c.prompts[0].kind = 'tool' },
    (c: McpTokenCatalog) => { c.mapping_version = 'r8.2' },
  ]) {
    const catalog = structuredClone(data.catalog)
    breakIt(catalog)
    expect(validateCatalog(catalog)).toBeNull()
  }
  expect(snapshot(data.catalog, { ...data.list, complete: false })).toBeNull()
  expect(snapshot(data.catalog, { ...data.list, catalog_version: 'stale' })).toBeNull()
})

it('keeps history out of all targets, scopes by public ID and checks each new revision', async () => {
  const { review, run, patch, outcomes, read, live } = fixtures()
  expect(review.changes.map(c => c.token.id)).toEqual(['a','b','c'])
  expect(review.changes[0].target).toHaveLength(12)
  expect(review.changes[1].target).toEqual(['tool:document-bind_label','tool:document-unbind_label'])
  await run()
  expect(patch).toHaveBeenCalledTimes(3)
  expect(read).toHaveBeenCalledTimes(4)
  expect([...outcomes.values()].map(x => x.state)).toEqual(['verified','verified','verified'])
  expect(preview(live).changes).toEqual([])
  expect(live.byId.get('a')?.grant_revision).toBe('9007199254740994')
  for (const history of [[], [retired[0]], [retired[1]], [...retired]]) {
    live.byId.get('a')!.retired_capability_keys = history
    expect(preview(live).changes).toEqual([])
  }
})

it('refuses stale preflight including ABA, flipped policy, drift in exclusions, or an extra ID', async () => {
  const cases: ((s: Snapshot) => void)[] = [
    s => { s.byId.get('a')!.grant_revision = '9007199254740995' },
    s => { s.byId.get('a')!.capability_keys[0] = 'tool:document-list' },
    s => { s.byId.get('e')!.retired_capability_keys = [] },
    s => { s.catalog.completion_enabled = false },
    s => { s.catalog.catalog_version = 'new' },
    s => { s.byId.set('new', s.list.tokens[0]) },
  ]
  for (const change of cases) {
    const { run, patch, live } = fixtures()
    change(live)
    await expect(run()).rejects.toThrow()
    expect(patch).not.toHaveBeenCalled()
  }
})

const fail = (status: number, code: string) => new ApiError({ status, code, message: '' })
it.each([
  [409, 'grant_target_unavailable', 'rejected', 3], [409, 'grant_conflict', 'rejected', 3],
  [409, 'grant_blocked', 'rejected', 3], [422, 'invalid_completion', 'rejected', 3],
  [409, 'catalog_changed', 'rejected', 2], [409, 'completion_disabled', 'rejected', 2],
  [422, 'invalid_capability_keys', 'rejected', 2], [404, 'not_found', 'unknown', 2],
  [404, 'http_404', 'unknown', 2], [404, 'grant_conflict', 'unknown', 2], [503, 'http_503', 'unknown', 2],
  [409, 'http_409', 'unknown', 2], [0, 'network_error', 'unknown', 2],
] as const)('second PATCH: %i %s → %s, sends %i', async (status, code, state, count) => {
  const { run, outcomes, patch } = fixtures()
  patch.mockImplementationOnce(patch.getMockImplementation()!).mockRejectedValueOnce(fail(status, code))
  await run()
  expect(patch.mock.calls.map(([id]) => id)).toEqual(['a','b','c'].slice(0,count))
  expect(outcomes.get('a')?.state).toBe('verified')
  expect(outcomes.get('b')?.state).toBe(state)
  expect(outcomes.get('c')?.state).toBe(count === 3 ? 'verified' : undefined)
})

it('never continues after an uncertain read, even on a known single-target refusal', async () => {
  for (const fault of ['revision','actor','history','baseline','version','read']) {
    const { run, patch, read, outcomes, live } = fixtures()
    read.mockResolvedValueOnce(live).mockImplementationOnce(async () => {
      const first = live.byId.get('a')!
      if (fault === 'read') throw fail(409,'grant_conflict')
      if (fault === 'revision') first.grant_revision = '1'
      if (fault === 'actor') first.actor.id = 'human'
      if (fault === 'history') first.retired_capability_keys = [retired[1]]
      if (fault === 'baseline') first.baseline = 'drift'
      if (fault === 'version') live.catalog.catalog_version = 'other'
      return live
    })
    await run()
    expect(outcomes.get('a')?.state).toBe('unknown')
    expect(patch).toHaveBeenCalledTimes(1)
  }
})

it('stopping does not cancel verification of the in-flight item', async () => {
  const { run, patch, outcomes } = fixtures()
  await run(() => patch.mock.calls.length > 0)
  expect([...outcomes.values()]).toEqual([{ state: 'verified' }])
})
