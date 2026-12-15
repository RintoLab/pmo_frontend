import { describe, expect, it } from 'vitest'
import { translate, type LocaleId, type MessageKey } from '@/i18n'
import data from '../../../scripts/notification-integration/management.json'
import { capabilitiesKnown, draftFor, eventKey, eventName, eventScope, needsSplitRule, ruleOptions, sourceName } from './model'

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
})

describe('notification channel compatibility', () => {
  const agent = { source: 'external/multica', type: 'agent.notification' }
  it.each(['status_changed', 'created', 'updated', 'archived'])('splits requirement.%s from bots only', (suffix) => {
    const events = [agent, { source: 'pmo', type: `requirement.${suffix}` }]
    expect(needsSplitRule(events, [{ kind: 'webhook' }, { kind: 'bot' }])).toBe(true)
    expect(needsSplitRule(events, [{ kind: 'webhook' }])).toBe(false)
    expect(needsSplitRule([agent, { ...agent, type: 'conversation.stage_completed' }], [{ kind: 'bot' }])).toBe(false)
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
