import { describe, expect, it } from 'vitest'
import { translate, type LocaleId, type MessageKey } from '@/i18n'
import { eventName, sourceName } from './model'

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
