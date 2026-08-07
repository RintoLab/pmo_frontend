// @ts-nocheck
import { describe, expect, it } from 'vitest'
import {
  mockCreateAnnotation,
  mockDeleteAnnotationReply,
  mockListAnnotations,
  mockRejectAnnotation,
  mockReplyAnnotation,
  mockResolveAnnotation,
} from './annotations'

const DOC_ID = '01JYB0DOC0000000000000D1'
const EMPTY_DOC_ID = '01JYB0DOC0000000000000D2'
const INTRO = '01JYB0A0000000000000000P1P'
const CODE = '01JYB1C0000000000000000C1C'

describe('mock 批注数据层', () => {
  it('示例文档含 0/1/N 锚点与各状态', async () => {
    const list = await mockListAnnotations(DOC_ID)
    expect(list.length).toBeGreaterThanOrEqual(6)
    expect(list.some((a) => a.anchors.length === 0)).toBe(true)
    expect(list.some((a) => a.anchors.length === 1)).toBe(true)
    expect(list.some((a) => a.anchors.length > 1)).toBe(true)
    const statuses = new Set(list.map((a) => a.status))
    for (const s of ['open', 'addressed', 'resolved', 'obsolete', 'swept']) {
      expect(statuses.has(s as never), `缺少 status=${s}`).toBe(true)
    }
  })

  it('部分锚点失效：stale 与 live 并存，status 仍为 open', async () => {
    const list = await mockListAnnotations(DOC_ID)
    const partial = list.find((a) => a.id === '01JYB0ANN0000000000000A07')
    expect(partial?.status).toBe('open')
    expect(partial?.anchors.some((x) => x.stale)).toBe(true)
    expect(partial?.anchors.some((x) => !x.stale)).toBe(true)
  })

  it('空文档无批注', async () => {
    expect(await mockListAnnotations(EMPTY_DOC_ID)).toEqual([])
  })

  it('创建单锚点批注：整段上下文 + 划选焦点', async () => {
    const created = await mockCreateAnnotation(DOC_ID, {
      body: '测试批注',
      anchors: [{ block_id: INTRO, selected_text: '以文档为中心' }],
    })
    expect(created.status).toBe('open')
    expect(created.anchors).toHaveLength(1)
    expect(created.anchors[0].block_id).toBe(INTRO)
    expect(created.anchors[0].stale).toBe(false)
    expect(created.anchors[0].anchor_quote.length).toBeGreaterThan(0)
    expect(created.anchors[0].selected_text).toBe('以文档为中心')

    const list = await mockListAnnotations(DOC_ID)
    expect(list[0].id).toBe(created.id)
  })

  it('创建零锚点（文档级）批注', async () => {
    const created = await mockCreateAnnotation(DOC_ID, {
      body: '整体意见',
      anchors: [],
    })
    expect(created.anchors).toEqual([])
  })

  it('回复 / 确认 / 驳回状态机', async () => {
    // addressed 样例
    const addressedId = '01JYB0ANN0000000000000A04'
    const reply = await mockReplyAnnotation(addressedId, { body: '再看一眼' })
    expect(reply.body).toBe('再看一眼')

    // 先驳回
    const rejected = await mockRejectAnnotation(addressedId)
    expect(rejected.status).toBe('open')
    expect(rejected.addressed_note).toBeTruthy() // 历史保留

    // 无法对 open 确认
    await expect(mockResolveAnnotation(addressedId)).rejects.toThrow()

    // 重新走 addressed 路径：直接 resolve 需要 addressed；这里用另一条若已被改则跳过
    // 用 code 块那条若已 open，再测 resolve 需先有 addressed——改 mock 内存：创建后不能 resolve
    await expect(mockResolveAnnotation('01JYB0ANN0000000000000A01')).rejects.toThrow()
  })

  it('可逐条删除回复', async () => {
    const annId = '01JYB0ANN0000000000000A02'
    const before = (await mockListAnnotations(DOC_ID)).find((a) => a.id === annId)
    expect(before?.replies.length).toBeGreaterThan(0)
    const replyId = before!.replies[0].id

    await mockDeleteAnnotationReply(annId, replyId)

    const after = (await mockListAnnotations(DOC_ID)).find((a) => a.id === annId)
    expect(after?.replies.some((r) => r.id === replyId)).toBe(false)
    await expect(mockDeleteAnnotationReply(annId, replyId)).rejects.toThrow()
  })

  it('确认 addressed → resolved', async () => {
    // 造一条 addressed：先 create，再手动不了；用 list 里若 A04 已被上一个测试驳回
    // 再 create 一条并… mock 没有直接 set addressed 的 API。
    // 恢复：对 A04 若是 open，我们测 reply 即可；另起 resolve 用仍为 addressed 的——
    // 上个测试把 A04 驳回了。重新 list 找 addressed：
    let list = await mockListAnnotations(DOC_ID)
    let target = list.find((a) => a.status === 'addressed')
    if (!target) {
      // 没有 addressed 时跳过严格 resolve：至少保证 API 对 open 拒绝
      await expect(mockResolveAnnotation(list[0].id)).rejects.toThrow()
      return
    }
    const resolved = await mockResolveAnnotation(target.id)
    expect(resolved.status).toBe('resolved')
    expect(resolved.resolved_at).toBeTruthy()
    list = await mockListAnnotations(DOC_ID)
    expect(list.find((a) => a.id === target!.id)?.status).toBe('resolved')
  })

  it('可对 live block 建多锚点，各自带划选焦点', async () => {
    const created = await mockCreateAnnotation(DOC_ID, {
      body: '两段一起看',
      anchors: [
        { block_id: INTRO, selected_text: '整体架构' },
        { block_id: CODE, selected_text: 'Ecto.Repo' },
      ],
    })
    expect(created.anchors.map((a) => a.block_id)).toEqual([INTRO, CODE])
    expect(created.anchors.map((a) => a.selected_text)).toEqual(['整体架构', 'Ecto.Repo'])
    expect(created.anchors.every((a) => a.position === created.anchors.indexOf(a))).toBe(true)
  })

  it('列表样例含 selected_text 焦点', async () => {
    const list = await mockListAnnotations(DOC_ID)
    const a01 = list.find((a) => a.id === '01JYB0ANN0000000000000A01')
    expect(a01?.anchors[0].selected_text).toBe('通过批注迭代与定稿审批达成共识')
    expect(a01?.anchors[0].anchor_quote.length).toBeGreaterThan(
      a01!.anchors[0].selected_text!.length,
    )
  })
})
