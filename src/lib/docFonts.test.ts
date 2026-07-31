import { describe, expect, it } from 'vitest'
import {
  parseStoredSettings,
  reconcileThemeOverrides,
  DOC_READER_DEFAULTS,
} from '@/hooks/useDocReaderSettings'
import {
  DOC_FONT_OPTIONS,
  firstAvailableFont,
  getFontOption,
  parseFontCandidates,
} from './docFonts'

describe('parseFontCandidates', () => {
  it('拆分回退链并去除引号与空白', () => {
    expect(parseFontCandidates('"Songti SC", "Noto Serif SC", serif')).toEqual([
      'Songti SC',
      'Noto Serif SC',
      'serif',
    ])
  })

  it('无引号名字原样保留', () => {
    expect(parseFontCandidates('-apple-system, sans-serif')).toEqual([
      '-apple-system',
      'sans-serif',
    ])
  })
})

describe('firstAvailableFont', () => {
  it('无 DOM 环境（Node）返回 null', () => {
    expect(firstAvailableFont('"Songti SC", serif')).toBeNull()
  })
})

describe('getFontOption', () => {
  it('未知 id 回落到 theme（第一个选项）', () => {
    expect(getFontOption('nope' as never).id).toBe('theme')
  })

  it('theme 选项没有 stack（不覆盖主题字体）', () => {
    expect(getFontOption('theme').stack).toBeNull()
  })

  it('每个非 theme 选项的回退链都以通用族收尾', () => {
    for (const opt of DOC_FONT_OPTIONS) {
      if (!opt.stack) continue
      const last = parseFontCandidates(opt.stack).at(-1)
      expect(['serif', 'sans-serif'], `${opt.id} 链尾应为通用族`).toContain(last)
    }
  })
})

describe('parseStoredSettings', () => {
  it('null / 非法 JSON / 非法 id 都回落默认值', () => {
    expect(parseStoredSettings(null)).toEqual({
      ...DOC_READER_DEFAULTS,
    })
    expect(parseStoredSettings('not json')).toEqual({
      ...DOC_READER_DEFAULTS,
    })
    expect(parseStoredSettings('{"body":"virus","heading":42}')).toEqual({
      ...DOC_READER_DEFAULTS,
    })
  })

  it('合法值按原样读出，缺省字段补默认', () => {
    expect(parseStoredSettings('{"body":"serif","heading":"kai"}')).toEqual({
      ...DOC_READER_DEFAULTS,
      body: 'serif',
      heading: 'kai',
    })
    expect(
      parseStoredSettings(
        '{"body":"round","size":18,"headingSize":20,"codeTheme":"dracula","mermaidTheme":"forest","boundAppThemeId":"dark"}',
      ),
    ).toEqual({
      ...DOC_READER_DEFAULTS,
      body: 'round',
      size: 18,
      headingSize: 20,
      codeTheme: 'dracula',
      mermaidTheme: 'forest',
      boundAppThemeId: 'dark',
    })
    expect(parseStoredSettings('{"codeTheme":"nope"}').codeTheme).toBe('auto')
    expect(parseStoredSettings('{"mermaidTheme":"nope"}').mermaidTheme).toBe('auto')
  })

  it('字号越界被夹到 12–28，非数字回落默认', () => {
    expect(parseStoredSettings('{"size":40}').size).toBe(28)
    expect(parseStoredSettings('{"size":10}').size).toBe(12)
    expect(parseStoredSettings('{"headingSize":99}').headingSize).toBe(28)
    expect(parseStoredSettings('{"size":"big"}').size).toBe(15)
    expect(parseStoredSettings('{"size":16.5}').size).toBe(16.5)
  })
})

describe('reconcileThemeOverrides', () => {
  const base = {
    ...DOC_READER_DEFAULTS,
    codeTheme: 'dracula' as const,
    mermaidTheme: 'forest' as const,
    boundAppThemeId: 'dark',
  }

  it('应用主题未变时保留覆盖', () => {
    expect(reconcileThemeOverrides(base, 'dark')).toEqual(base)
  })

  it('应用主题一变则取消覆盖', () => {
    expect(reconcileThemeOverrides(base, 'nord')).toEqual({
      ...DOC_READER_DEFAULTS,
      boundAppThemeId: null,
    })
  })

  it('旧数据有覆盖但无 bound：绑定到当前主题', () => {
    const legacy = { ...base, boundAppThemeId: null }
    expect(reconcileThemeOverrides(legacy, 'solarized')).toEqual({
      ...legacy,
      boundAppThemeId: 'solarized',
    })
  })

  it('无覆盖时清空残余 bound', () => {
    expect(
      reconcileThemeOverrides(
        { ...DOC_READER_DEFAULTS, boundAppThemeId: 'dark' },
        'dark',
      ),
    ).toEqual(DOC_READER_DEFAULTS)
  })
})
