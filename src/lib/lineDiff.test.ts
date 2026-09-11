import { describe, expect, it } from 'vitest'
import { diffLines, diffWords, pairDiffLines } from './lineDiff'

describe('diffLines', () => {
  it('全同文本输出全 same', () => {
    const rows = diffLines('a\nb\nc', 'a\nb\nc')
    expect(rows).toEqual([
      { type: 'same', text: 'a' },
      { type: 'same', text: 'b' },
      { type: 'same', text: 'c' },
    ])
  })

  it('单行替换输出一 del 一 add', () => {
    const rows = diffLines('a\nb\nc', 'a\nx\nc')
    expect(rows).toEqual([
      { type: 'same', text: 'a' },
      { type: 'del', text: 'b' },
      { type: 'add', text: 'x' },
      { type: 'same', text: 'c' },
    ])
  })

  it('中间插入行只产生 add', () => {
    const rows = diffLines('a\nb', 'a\nx\ny\nb')
    expect(rows).toEqual([
      { type: 'same', text: 'a' },
      { type: 'add', text: 'x' },
      { type: 'add', text: 'y' },
      { type: 'same', text: 'b' },
    ])
  })

  it('删除行只产生 del', () => {
    const rows = diffLines('a\nx\ny\nb', 'a\nb')
    expect(rows.map((r) => r.type)).toEqual(['same', 'del', 'del', 'same'])
  })

  it('空到非空：全部 add', () => {
    expect(diffLines('', 'a').every((r) => r.type === 'add')).toBe(true)
  })
})

describe('diffWords', () => {
  it('标记拉丁词级改动', () => {
    const { before, after } = diffWords('the quick brown fox', 'the quick red fox')
    expect(before.filter((s) => s.changed).map((s) => s.text)).toEqual(['brown'])
    expect(after.filter((s) => s.changed).map((s) => s.text)).toEqual(['red'])
  })

  it('标记 CJK 字级改动', () => {
    const { before, after } = diffWords('系统以文档为中心', '系统以任务为中心')
    expect(before.filter((s) => s.changed).map((s) => s.text)).toEqual(['文档'])
    expect(after.filter((s) => s.changed).map((s) => s.text)).toEqual(['任务'])
  })

  it('全同行没有 changed 片段', () => {
    const { before, after } = diffWords('一样的内容', '一样的内容')
    expect(before.every((s) => !s.changed)).toBe(true)
    expect(after.every((s) => !s.changed)).toBe(true)
  })

  it('跨行插入只标记换行，保留相同文字', () => {
    const { before, after } = diffWords('第一句。第二句。', '第一句。\n第二句。')
    expect(before.filter((segment) => segment.changed)).toEqual([])
    expect(after.filter((segment) => segment.changed)).toEqual([{ text: '\n', changed: true }])
  })

  it('长篇文档只标记修改的字，保留公共首尾', () => {
    const prefix = '前文内容。\n'.repeat(2000)
    const suffix = '\n后文内容。'.repeat(2000)
    const { before, after } = diffWords(`${prefix}旧值${suffix}`, `${prefix}新值${suffix}`)
    expect(before.filter((segment) => segment.changed)).toEqual([{ text: '旧', changed: true }])
    expect(after.filter((segment) => segment.changed)).toEqual([{ text: '新', changed: true }])
    expect(before.map((segment) => segment.text).join('')).toBe(`${prefix}旧值${suffix}`)
  })

  it('大范围重写仍完整保留两侧文本', () => {
    const oldText = '甲'.repeat(5000)
    const newText = '乙'.repeat(5000)
    const { before, after } = diffWords(oldText, newText)
    expect(before).toEqual([{ text: oldText, changed: true }])
    expect(after).toEqual([{ text: newText, changed: true }])
  })
})

describe('pairDiffLines', () => {
  it('一删一增相邻时配对出词级高亮', () => {
    const rows = pairDiffLines(diffLines('保留\n旧句子\n保留', '保留\n新句子\n保留'))
    expect(rows[1].type).toBe('del')
    expect(rows[2].type).toBe('add')
    expect(rows[1].words?.filter((w) => w.changed).map((w) => w.text)).toEqual(['旧'])
    expect(rows[2].words?.filter((w) => w.changed).map((w) => w.text)).toEqual(['新'])
  })

  it('数量不等时按较小数配对', () => {
    const rows = pairDiffLines(diffLines('a\nb\nc', 'x\ny'))
    const paired = rows.filter((r) => r.words !== null)
    expect(paired.length).toBe(4) // 2 del + 2 add 配对，第 3 条 del 不配
    expect(rows.filter((r) => r.type === 'del' && r.words === null).length).toBe(1)
  })
})
