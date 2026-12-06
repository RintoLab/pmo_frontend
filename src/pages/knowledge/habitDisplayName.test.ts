import { describe, expect, it } from 'vitest'
import { habitDisplayName } from './habitDisplayName'

describe('habitDisplayName', () => {
  it.each([
    ['\r\n## 回归测试\r\n执行全部测试', '回归测试'],
    ['- 完成 **回归测试**\n- 保存记录', '完成 回归测试'],
    ['> 按[核对清单](https://example.test/list)检查', '按核对清单检查'],
    ['   \n  ', 'habit-id'],
  ])('uses the first readable body line for %j', (body, expected) => {
    const habit = { id: 'habit-id', body, subject: 'Different revision subject' }
    expect(habitDisplayName(habit)).toBe(expected)
  })
})
