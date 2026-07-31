import { describe, expect, it } from 'vitest'
import {
  mockGetDiff,
  mockGetDocument,
  mockGetVersion,
  mockListDocuments,
  mockListVersions,
} from './documents'

const DOC_ID = '01JYB0DOC0000000000000D1'
const EMPTY_DOC_ID = '01JYB0DOC0000000000000D2'

describe('mock 文档数据层', () => {
  it('列表包含示例文档与空文档', async () => {
    const docs = await mockListDocuments('any-slug')
    expect(docs.map((d) => d.id).sort()).toEqual([DOC_ID, EMPTY_DOC_ID].sort())
  })

  it('当前文档读出 v5 正文（物化快照路径）', async () => {
    const doc = await mockGetDocument(DOC_ID)
    expect(doc.current_version).toBe(5)
    expect(doc.blocks.length).toBeGreaterThan(0)
    // 七种 kind 在最新版里全部覆盖
    const kinds = new Set(doc.blocks.map((b) => b.kind))
    for (const k of ['heading', 'paragraph', 'list', 'code', 'table', 'quote', 'image']) {
      expect(kinds.has(k as never), `缺少 kind=${k}`).toBe(true)
    }
  })

  it('空文档没有版本与正文', async () => {
    const doc = await mockGetDocument(EMPTY_DOC_ID)
    expect(doc.current_version).toBeNull()
    expect(doc.blocks).toEqual([])
    expect(await mockListVersions(EMPTY_DOC_ID)).toEqual([])
  })

  it('历史版本回放：v1 不含后续版本的 block', async () => {
    const v1 = await mockGetVersion(DOC_ID, 1)
    expect(v1.blocks.some((b) => b.kind === 'table')).toBe(false)
    expect(v1.blocks.some((b) => b.kind === 'image')).toBe(false)
  })

  it('v1→v5 diff 覆盖五种变化之外的确定性：无 unknown', async () => {
    const diff = await mockGetDiff(DOC_ID, 1, 5)
    const kinds = new Set(diff.changes.map((c) => c.change))
    for (const c of kinds) {
      expect(['unchanged', 'added', 'removed', 'modified', 'moved']).toContain(c)
    }
    expect(kinds.has('added')).toBe(true)
    expect(kinds.has('modified')).toBe(true)
  })

  it('v2→v3 diff 能识别 move（组件清单位置变化）', async () => {
    const diff = await mockGetDiff(DOC_ID, 2, 3)
    const moved = diff.changes.filter((c) => c.change === 'moved')
    expect(moved.length).toBe(1)
    expect(moved[0].kind).toBe('list')
    expect(moved[0].before).toBe(moved[0].after)
  })

  it('v3→v4 diff 能识别 removed，且锚回存活前驱之后', async () => {
    const diff = await mockGetDiff(DOC_ID, 3, 4)
    const removed = diff.changes.find((c) => c.change === 'removed')
    expect(removed?.kind).toBe('paragraph')
    // 被删段落（pTopo）在 v3 中紧随 code 之前；diff 里应插在其存活前驱（总体拓扑 heading）之后
    const idx = diff.changes.findIndex((c) => c.change === 'removed')
    const prevIds = diff.changes.slice(0, idx).map((c) => c.block_id)
    expect(prevIds).toContain('01JYB0A0000000000000000H2H')
  })

  it('相邻两版 diff：from_index/to_index 与实际序号一致', async () => {
    const diff = await mockGetDiff(DOC_ID, 4, 5)
    const v4 = await mockGetVersion(DOC_ID, 4)
    const v5 = await mockGetVersion(DOC_ID, 5)
    for (const c of diff.changes) {
      if (c.from_index !== null) expect(v4.blocks[c.from_index].id).toBe(c.block_id)
      if (c.to_index !== null) expect(v5.blocks[c.to_index].id).toBe(c.block_id)
    }
  })
})
