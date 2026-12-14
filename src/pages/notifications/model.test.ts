import { describe, expect, it } from 'vitest'
import { translate, type LocaleId, type MessageKey } from '@/i18n'
import { eventKey, eventName, eventScope, needsSplitRule, ruleOptions, sourceName } from './model'

describe('rule input options', () => {
  const source = 'external/gitea'
  const type = 'gitea.workflow_run.started'
  const legacy = { source, type }
  const sources = ['a', 'b'].map((id) => ({ id, name: 'CI', source, url: null, events: [type] }))
  const unavailable = { source, type, sourceId: 'missing' }

  it('offers distinct instance keys and only retains a type-wide Gitea choice on old rules', () => {
    expect(ruleOptions([legacy], sources, [])).toEqual([
      { ...legacy, sourceId: 'a' }, { ...legacy, sourceId: 'b' },
    ])
    const options = ruleOptions([legacy], sources, [legacy, unavailable])
    expect(options.slice(2)).toEqual([legacy, unavailable])
    expect(new Set(options.map(eventKey)).size).toBe(4)
  })

  it('distinguishes duplicate names, unavailable instances and type-wide subscriptions', () => {
    const t = (key: MessageKey) => translate('en-US', key)
    expect(eventScope({ ...legacy, sourceId: 'b' }, sources, t)).toBe('CI · b · Gitea')
    expect(eventScope(unavailable, sources, t)).toBe('Source unavailable · missing')
    expect(eventScope(legacy, sources, t)).toBe('Gitea (legacy · all Gitea sources)')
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
