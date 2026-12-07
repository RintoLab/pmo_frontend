import { describe, expect, it } from 'vitest'
import { habitBreadcrumbName, habitDisplayName, habitDisplaySummary } from './habitDisplayName'

describe('habitDisplayName', () => {
  it.each([
    ['\r\n## 回归测试\r\n执行全部测试', '回归测试'],
    ['- 完成 **回归测试**\n- 保存记录', '完成 回归测试'],
    ['> 按[核对清单](https://example.test/list)检查', '按核对清单检查'],
    ['\\*星号\\* 与 `run`', '*星号* 与 run'],
    ['   \n  ', 'habit-id'],
  ])('uses the first readable body line for %j', (body, expected) => {
    const habit = { id: 'habit-id', body, subject: 'Different revision subject' }
    expect(habitDisplayName(habit)).toBe(expected)
  })

  it('preserves the inline Markdown for list rendering while exposing one plain label', () => {
    const summary = habitDisplaySummary({ id: 'habit-id', body: '- **发布说明**保存到*团队文档*（`release`）。\n- 下一个条目' })
    expect(summary).toEqual({
      format: 'markdown',
      text: '**发布说明**保存到*团队文档*（`release`）。',
      label: '发布说明保存到团队文档（release）。',
    })
  })

  it('limits only the breadcrumb to 80 Unicode characters', () => {
    const body = 'a'.repeat(79) + '😀继续'
    const habit = { id: 'habit-id', body }
    expect(habitDisplayName(habit)).toBe(body)
    expect(habitBreadcrumbName(habit)).toBe('a'.repeat(79) + '😀')
  })
})
