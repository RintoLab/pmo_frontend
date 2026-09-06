import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ProposalOperationBadge } from '@/components/docs/ProposalOperationBadge'
import { I18nContext } from '@/i18n/context'
import { translate } from '@/i18n'
import type { ProposalOperation } from '@/types/docs'

function render(operation: ProposalOperation) {
  return renderToStaticMarkup(
    <I18nContext.Provider
      value={{
        locale: 'zh-CN',
        setLocale: () => undefined,
        t: (key, params) => translate('zh-CN', key, params),
      }}
    >
      <ProposalOperationBadge operation={operation} />
    </I18nContext.Provider>,
  )
}

describe('ProposalOperationBadge', () => {
  it.each([
    ['update', '改写'],
    ['insert', '新增'],
    ['delete', '删除'],
    ['move', '移动'],
  ] as const)('renders the %s operation', (operation, label) => {
    expect(render(operation)).toContain(label)
  })
})
