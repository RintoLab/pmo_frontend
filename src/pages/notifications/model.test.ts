import { describe, expect, it } from 'vitest'
import { translate, type LocaleId, type MessageKey } from '@/i18n'
import data from '../../../scripts/notification-integration/management.json'
import type { Rule, Selection, Target } from '@/types/notifications'
import { isEnqueued, canRetryDelivery, capabilitiesKnown, editable, targetDisplayName, draftFor, draftGroups, scopeSnapshot, eventScopeKey, eventKey, eventName, eventScope, needsSplitRule, ruleOptions, sourceName } from './model'

describe('rule input options', () => {
  const source = 'external/gitea'
  const type = 'gitea.workflow_run.started'
  const legacy = { source, type }
  const sources = data.sources.inbound_webhooks.map(s => ({ ...s, events: s.supported_events }))
  const [a, b] = sources

  it('offers only explicit external choices, independently of order and new addresses', () => {
    const options = ruleOptions(data.catalog.events, sources)
    expect(options.filter(e => e.type === type).map(e => e.sourceId)).toEqual([a.id, b.id])
    expect(options.filter(e => e.type === 'agent.notification').map(e => e.sourceId)).toEqual([a.id, b.id])
    const more = ruleOptions([...data.catalog.events].reverse(), [...sources,
      { ...data.createdSource, events: data.createdSource.supported_events }])
    expect(more.filter(e => e.sourceId !== data.createdSource.id).map(eventKey).sort()).toEqual(options.map(eventKey).sort())
    expect(ruleOptions(data.catalog.events, []).every(e => e.source === 'pmo' && e.sourceId === null)).toBe(true)
    expect(capabilitiesKnown(data.catalog.events, a)).toBe(true)
    expect(capabilitiesKnown([legacy], a)).toBe(false)
  })

  it('retains selected missing identities but never transfers them to a replacement with the same name', () => {
    const selected = ruleOptions(data.catalog.events, sources).filter(e => e.type === type)
    const scopes = new Map(selected.map(e => [eventScopeKey(e), scopeSnapshot(sources.find(s => s.id === e.sourceId))]))
    const replacement = { ...a, id: data.createdSource.id }
    for (const live of [[b, replacement], [replacement], []]) {
      const options = ruleOptions(data.catalog.events, live)
      const { groups, invalid } = draftGroups(options, live, scopes, selected)
      expect(groups.get(eventScopeKey(selected[0]))).toMatchObject({
        label: a.name + ' · ' + a.id, missing: true, events: [selected[0]],
      })
      expect(invalid.has(eventKey(selected[0]))).toBe(true)
      expect(invalid.has(eventKey(selected[1]))).toBe(!live.includes(b))
      expect(scopes.has(eventScopeKey({ ...legacy, sourceId: replacement.id }))).toBe(false)
    }
  })

  it('distinguishes a removed event, an empty chosen group and an unselected source', () => {
    const all = ruleOptions(data.catalog.events, sources)
    const selected = all.filter(e => e.sourceId === a.id && e.type === type)
    const scopes = new Map(selected.map(e => [eventScopeKey(e), scopeSnapshot(a)]))
    const key = eventScopeKey(selected[0])
    const live = all.filter(e => e.sourceId !== b.id)
    expect(draftGroups(live, [a], scopes, selected).invalid.size).toBe(0)
    const partial = draftGroups(live.filter(e => e.type !== type), [a], scopes, selected)
    expect(partial.groups.get(key)?.missing).toBe(false)
    expect(partial.invalid.has(eventKey(selected[0]))).toBe(true)
    expect(draftGroups([], [], scopes, []).groups.get(key)).toMatchObject({ missing: true, events: [] })
  })

  it('starts a retired-only edit with all steps empty and switch off', () => {
    expect(draftFor({ name: 'Old', enabled: false, id: 'old', active: [], retired: [legacy], targetIds: ['x'] }))
      .toEqual({ name: 'Old', enabled: false, events: [], targetIds: [] })
  })

  it('distinguishes duplicate names and unavailable instances without implying all sources', () => {
    const t = (key: MessageKey) => translate('en-US', key)
    expect(eventScope({ ...legacy, sourceId: b.id }, sources, t)).toBe('CI · ' + b.id + ' · Gitea')
    expect(eventScope({ ...legacy, sourceId: 'missing' }, sources, t)).toBe('Source unavailable · missing')
    expect(eventScope(legacy, sources, t)).toBe('Gitea')
  })

  it.each(['skill.created', 'skill.updated', 'skill.source_review_needed'])(
    'treats stored %s as editable, excludes it from new options, and flags it for replacement',
    type => {
      const stored: Selection = { source: 'pmo', sourceId: null, type }
      const catalogWithLegacy = [...data.catalog.events, { source: 'pmo', type }]
      const options = ruleOptions(catalogWithLegacy, sources)
      expect(options.some(o => o.type === type)).toBe(false)

      const target: Target = { id: 't1', name: 'Ops', kind: 'webhook', ready: true }
      const rule: Rule = { id: 'r1', name: 'Legacy Skill', enabled: true, active: [stored], retired: [], targetIds: [target.id] }
      expect(editable(rule, options, [target])).toBe(true)

      const scopes = new Map([[eventScopeKey(stored), scopeSnapshot(undefined)]])
      const { groups, invalid } = draftGroups(options, sources, scopes, [stored])
      expect(invalid.has(eventKey(stored))).toBe(true)
      expect(groups.get(eventScopeKey(stored))?.events.some(e => eventKey(e) === eventKey(stored))).toBe(true)
    },
  )
})

describe('notification channel compatibility', () => {
  const agent = { source: 'external/multica', type: 'agent.notification' }
  it.each(['status_changed', 'created', 'updated', 'archived'])('splits requirement.%s from bots only', (suffix) => {
    const events = [agent, { source: 'pmo', type: `requirement.${suffix}` }]
    expect(needsSplitRule(events, [{ kind: 'webhook' }, { kind: 'bot' }])).toBe(true)
    expect(needsSplitRule(events, [{ kind: 'webhook' }])).toBe(false)
    expect(needsSplitRule(events, [{ kind: 'persistent' }])).toBe(false)
    expect(needsSplitRule(events, [{ kind: 'persistent' }, { kind: 'webhook' }])).toBe(false)
    expect(needsSplitRule(events, [{ kind: 'persistent' }, { kind: 'bot' }])).toBe(true)
    expect(needsSplitRule([agent, { ...agent, type: 'conversation.stage_completed' }], [{ kind: 'bot' }])).toBe(false)
  })
})

describe('legacy target identity in a mixed list', () => {
  it('uses the ID for display without invalidating an existing rule or changing target readiness', () => {
    const old: Target = { id: 'legacy-hook', name: null, kind: 'webhook', ready: false }
    const queue: Target = { id: 'queue', name: 'Ops', kind: 'persistent', ready: true }
    const active: Selection[] = [{ source: 'pmo', sourceId: null, type: 'requirement.created' }]
    const rule: Rule = { id: 'old-rule', name: 'Release', enabled: true, active, retired: [], targetIds: [old.id] }
    expect(targetDisplayName(old)).toBe(old.id)
    expect(targetDisplayName(queue)).toBe('Ops')
    expect(editable(rule, active, [queue, old])).toBe(true)
    expect(editable(rule, active, [queue])).toBe(false)
    expect(draftFor(rule).targetIds).toEqual([old.id])
    expect(old).toMatchObject({ name: null, kind: 'webhook', ready: false })
    expect(needsSplitRule(active, [old, queue])).toBe(false)
  })
})

describe('persistent delivery evidence', () => {
  it('labels only a confirmed persistent success as enqueued', () => {
    expect(isEnqueued('persistent', 'succeeded')).toBe(true)
    expect(isEnqueued('persistent', 'succeeded', true)).toBe(false)
    for (const state of ['pending', 'retrying', 'failed', 'unconfirmed'])
      expect(isEnqueued('persistent', state)).toBe(false)
    for (const channel of ['webhook', 'feishu', 'unknown'])
      expect(isEnqueued(channel, 'succeeded')).toBe(false)
  })
  it('requires a known usable persistent target and a definite failure to retry', () => {
    const target = { id: 'id', name: 'Ops', kind: 'persistent', ready: true } as const
    const row = { channel: 'persistent', state: 'failed', uncertain: false }
    expect(canRetryDelivery(row, 'requirement.created', target)).toBe(true)
    expect(canRetryDelivery(row, 'requirement.created', undefined)).toBe(false)
    expect(canRetryDelivery(row, 'requirement.created', { ...target, kind: 'webhook' })).toBe(false)
    expect(canRetryDelivery(row, 'requirement.created', { ...target, ready: false })).toBe(false)
    expect(canRetryDelivery({ ...row, uncertain: true }, 'requirement.created', target)).toBe(false)
    expect(canRetryDelivery({ ...row, state: 'pending' }, 'requirement.created', target)).toBe(false)
    expect(canRetryDelivery(row, 'conversation.stage_completed', target)).toBe(false)
    expect(canRetryDelivery({ ...row, channel: 'webhook' }, 'document.published', undefined)).toBe(true)
  })
})

describe('Gitea notification labels', () => {
  const source = 'external/gitea'

  it('names the registered source Gitea', () => {
    expect(sourceName(source)).toBe('Gitea')
  })

  const labels = [
    ['zh-CN', '工作流开始', '工作流结束'],
    ['en-US', 'Workflow started', 'Workflow completed'],
  ] as const satisfies ReadonlyArray<readonly [LocaleId, string, string]>

  it.each(labels)('localizes both registered workflow events in %s', (locale, started, completed) => {
    const t = (key: MessageKey) => translate(locale, key)
    expect(eventName({ source, type: 'gitea.workflow_run.started' }, t)).toBe(started)
    expect(eventName({ source, type: 'gitea.workflow_run.completed' }, t)).toBe(completed)
  })
})
