import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { I18nContext } from '@/i18n/context'
import { translate } from '@/i18n'
import { TreeExpansionControls } from './tree-expansion-controls'

describe('TreeExpansionControls', () => {
  it.each(['zh-CN', 'en-US'] as const)('shows only the action for the current expansion state in %s', (locale) => {
    for (const allExpanded of [true, false]) {
      const html = renderToStaticMarkup(<I18nContext.Provider value={{ locale, setLocale: () => undefined, t: (key, params) => translate(locale, key, params) }}>
        <TreeExpansionControls allExpanded={allExpanded} expandAll={() => undefined} collapseAll={() => undefined} />
      </I18nContext.Provider>)
      expect(html.match(/<button\b/g)).toHaveLength(1)
      expect(html).toContain(translate(locale, allExpanded ? 'common.collapseAll' : 'common.expandAll'))
      expect(html).not.toContain(translate(locale, allExpanded ? 'common.expandAll' : 'common.collapseAll'))
      expect(html).toContain(allExpanded ? 'lucide-chevrons-down-up' : 'lucide-chevrons-up-down')
    }
  })
})
