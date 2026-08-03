/**
 * 话题 mock（文档工作台 UI 示意用）。
 * 批注 id 与 src/api/mock/annotations.ts 对齐。
 */
import type {
  Conversation,
  ConversationAnswerInput,
  ConversationCreateInput,
  ConversationMessage,
  ConversationSendInput,
} from '@/types/conversations'
import { DEMO_ANNOTATION_DOC_ID } from '@/api/mock/documents'

const DOC_ID = DEMO_ANNOTATION_DOC_ID

const A = {
  a01: '01JYB0ANN0000000000000A01',
  a02: '01JYB0ANN0000000000000A02',
  a03: '01JYB0ANN0000000000000A03',
  a04: '01JYB0ANN0000000000000A04',
  a07: '01JYB0ANN0000000000000A07',
} as const

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function nowIso(): string {
  return new Date().toISOString()
}

function newId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10).toUpperCase()
  return `01MOCK${prefix}${rand}`.padEnd(26, '0').slice(0, 26)
}

function daysAgo(n: number): string {
  return new Date(Date.now() - n * 24 * 60 * 60 * 1000).toISOString()
}

let store: Conversation[] = [
  {
    id: '01JYB0CNV0000000000000C01',
    document_id: DOC_ID,
    title: '开篇表述与数据模型边界',
    status: 'waiting',
    waiting_since: daysAgo(3),
    annotation_ids: [A.a01, A.a02],
    refs: [
      {
        id: 'r1',
        kind: 'annotation',
        label: '批注 · 开篇第二句有点绕',
        targetId: A.a01,
      },
      {
        id: 'r2',
        kind: 'annotation',
        label: '批注 · 数据模型与实体表重叠',
        targetId: A.a02,
      },
      {
        id: 'r3',
        kind: 'document',
        label: '文档 · PMO 系统架构设计',
        targetId: DOC_ID,
        truncated: true,
      },
    ],
    messages: [
      {
        id: 'm1',
        role: 'user',
        body: '这两条都在说「表述边界不清」。帮我收一版改法，开篇和数据模型要对齐。',
        inserted_at: daysAgo(3),
      },
      {
        id: 'm2',
        role: 'ai',
        body: '两条其实是同一类问题：概念边界写进了过程描述里。\n\n- 开篇：把「批注迭代 / 定稿审批」拆成两句，过程与目标分开。\n- 数据模型：正文只讲概念边界，表头改成「实体 / 职责 / 不变量」。',
        inserted_at: daysAgo(3),
      },
      {
        id: 'm3',
        role: 'ai',
        body: '动手改之前想确认一下方向：',
        inserted_at: daysAgo(3),
        question: {
          form: 'single',
          prompt: '数据模型一节你更倾向哪种收束？',
          options: [
            '正文缩成边界说明，细节全进表',
            '保留短正文，表只列约束',
            '拆成「概念」与「存储」两小节',
          ],
          answered: null,
        },
      },
    ],
    updated_at: daysAgo(3),
  },
  {
    id: '01JYB0CNV0000000000000C02',
    document_id: DOC_ID,
    title: '拓扑与组件清单对齐',
    status: 'running',
    annotation_ids: [A.a07],
    refs: [
      {
        id: 'r4',
        kind: 'annotation',
        label: '批注 · 拓扑 + 组件清单要一起看',
        targetId: A.a07,
      },
    ],
    messages: [
      {
        id: 'm4',
        role: 'user',
        body: '清单里有 pi Runner，正文里却没交代职责。怎么补？',
        inserted_at: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
      },
      {
        id: 'm5',
        role: 'ai',
        body: '建议在拓扑段补一句：\n\n> pi Runner 进程池负责执行 AI 会话任务，与 Phoenix 请求路径解耦。\n\n组件清单保持现状即可，正文补职责说明。',
        inserted_at: nowIso(),
        streaming: true,
      },
    ],
    updated_at: nowIso(),
  },
  {
    id: '01JYB0CNV0000000000000C03',
    document_id: DOC_ID,
    title: 'Repo 配置补全',
    status: 'unread',
    annotation_ids: [A.a04],
    refs: [
      {
        id: 'r5',
        kind: 'annotation',
        label: '批注 · 补 Repo 配置说明',
        targetId: A.a04,
        resolved: false,
      },
    ],
    messages: [
      {
        id: 'm6',
        role: 'user',
        body: '代码块下面要不要直接给一行 config 示例？',
        inserted_at: new Date(Date.now() - 20 * 60 * 1000).toISOString(),
      },
      {
        id: 'm7',
        role: 'ai',
        body: '要。我已把结论写回批注（addressed）：在代码块下追加 `config :pmo, Pmo.Repo, …` 说明。请你确认是否采纳。',
        inserted_at: new Date(Date.now() - 2 * 60 * 1000).toISOString(),
      },
    ],
    updated_at: new Date(Date.now() - 2 * 60 * 1000).toISOString(),
  },
  {
    id: '01JYB0CNV0000000000000C04',
    document_id: DOC_ID,
    title: '人机职责边界',
    status: 'idle',
    annotation_ids: [A.a03],
    refs: [
      {
        id: 'r6',
        kind: 'annotation',
        label: '批注 · 缺人机职责边界总述',
        targetId: A.a03,
      },
    ],
    messages: [
      {
        id: 'm8',
        role: 'user',
        body: '文档级意见：要不要在引言后加一小节？',
        inserted_at: daysAgo(1),
      },
      {
        id: 'm9',
        role: 'ai',
        body: '建议加「1.1 人机职责」：人做决策与确认，AI 做起草与检索。引用块里的散落表述可链到这一节。',
        inserted_at: daysAgo(1),
      },
    ],
    updated_at: daysAgo(1),
  },
  {
    id: '01JYB0CNV0000000000000C05',
    document_id: DOC_ID,
    title: '早期措辞讨论',
    status: 'cold',
    annotation_ids: [A.a01],
    refs: [
      {
        id: 'r7',
        kind: 'annotation',
        label: '批注 · 开篇第二句有点绕',
        targetId: A.a01,
      },
    ],
    messages: [
      {
        id: 'm10',
        role: 'user',
        body: '这句最早是怎么写的？',
        inserted_at: daysAgo(8),
      },
      {
        id: 'm11',
        role: 'ai',
        body: '初稿更长，后来收成一句，信息密度过高才显得绕。',
        inserted_at: daysAgo(8),
      },
    ],
    updated_at: daysAgo(8),
  },
]

export async function mockListConversations(docId: string): Promise<Conversation[]> {
  return clone(store.filter((c) => c.document_id === docId || c.document_id == null))
}

export async function mockGetConversation(id: string): Promise<Conversation | null> {
  const found = store.find((c) => c.id === id)
  return found ? clone(found) : null
}

export async function mockCreateConversation(
  input: ConversationCreateInput & {
    /** 可选：批注 id → 展示标签 */
    annotation_labels?: Record<string, string>
  },
): Promise<Conversation> {
  const annotationIds = input.annotation_ids ?? []
  const labels = input.annotation_labels ?? {}
  const title =
    input.title?.trim() ||
    (annotationIds.length === 0
      ? '新话题'
      : annotationIds.length === 1
        ? '讨论 1 条批注'
        : `讨论 ${annotationIds.length} 条批注`)

  const conv: Conversation = {
    id: newId('CNV'),
    document_id: input.document_id ?? null,
    title,
    status: 'idle',
    annotation_ids: annotationIds,
    refs: annotationIds.map((aid, i) => {
      const raw = labels[aid]?.trim()
      const short =
        raw && raw.length > 18 ? `${raw.slice(0, 18)}…` : raw || aid.slice(-4)
      return {
        id: `ref-${i}-${aid.slice(-4)}`,
        kind: 'annotation' as const,
        label: `批注 · ${short}`,
        targetId: aid,
      }
    }),
    messages: [],
    updated_at: nowIso(),
  }
  store = [conv, ...store]
  return clone(conv)
}

export async function mockSendMessage(
  conversationId: string,
  input: ConversationSendInput,
): Promise<Conversation> {
  const idx = store.findIndex((c) => c.id === conversationId)
  if (idx < 0) throw new Error('话题不存在')
  const conv = store[idx]

  const bad = conv.refs.find((r) => r.invalid)
  if (bad) {
    const err = new Error(`引用失效：${bad.label}`) as Error & {
      code: string
      refId: string
      refLabel: string
    }
    err.code = 'REF_INVALID'
    err.refId = bad.id
    err.refLabel = bad.label
    throw err
  }

  const userMsg: ConversationMessage = {
    id: newId('MSG'),
    role: 'user',
    body: input.body,
    inserted_at: nowIso(),
  }
  const aiMsg: ConversationMessage = {
    id: newId('MSG'),
    role: 'ai',
    body: '（示意）已收到。我会结合引用的批注继续分析…',
    inserted_at: nowIso(),
    streaming: true,
  }

  const next: Conversation = {
    ...conv,
    status: 'running',
    waiting_since: null,
    messages: [...conv.messages, userMsg, aiMsg],
    updated_at: nowIso(),
  }
  store[idx] = next

  // 模拟流式结束
  window.setTimeout(() => {
    const i = store.findIndex((c) => c.id === conversationId)
    if (i < 0) return
    const cur = store[i]
    store[i] = {
      ...cur,
      status: 'unread',
      messages: cur.messages.map((m) =>
        m.id === aiMsg.id
          ? {
              ...m,
              streaming: false,
              body: '（示意）结合引用内容，建议先改开篇表述，再同步数据模型小节的边界说明。需要我直接写回批注结论吗？',
            }
          : m,
      ),
      updated_at: nowIso(),
    }
  }, 2200)

  return clone(next)
}

export async function mockAnswerQuestion(
  conversationId: string,
  input: ConversationAnswerInput,
): Promise<Conversation> {
  const idx = store.findIndex((c) => c.id === conversationId)
  if (idx < 0) throw new Error('话题不存在')
  const conv = store[idx]

  const messages = conv.messages.map((m) =>
    m.id === input.message_id && m.question
      ? { ...m, question: { ...m.question, answered: input.answer } }
      : m,
  )

  const userMsg: ConversationMessage = {
    id: newId('MSG'),
    role: 'user',
    body: input.answer,
    inserted_at: nowIso(),
  }
  const aiMsg: ConversationMessage = {
    id: newId('MSG'),
    role: 'ai',
    body: `收到「${input.answer}」。按这个方向继续收敛修改建议…`,
    inserted_at: nowIso(),
    streaming: true,
  }

  const next: Conversation = {
    ...conv,
    status: 'running',
    waiting_since: null,
    messages: [...messages, userMsg, aiMsg],
    updated_at: nowIso(),
  }
  store[idx] = next

  window.setTimeout(() => {
    const i = store.findIndex((c) => c.id === conversationId)
    if (i < 0) return
    const cur = store[i]
    store[i] = {
      ...cur,
      status: 'unread',
      messages: cur.messages.map((m) =>
        m.id === aiMsg.id
          ? {
              ...m,
              streaming: false,
              body: `按「${input.answer}」整理完毕。结论已可写回相关批注，请到批注 tab 查看 ★ 待处理项。`,
            }
          : m,
      ),
      updated_at: nowIso(),
    }
  }, 1800)

  return clone(next)
}

export async function mockMarkConversationRead(
  conversationId: string,
): Promise<Conversation> {
  const idx = store.findIndex((c) => c.id === conversationId)
  if (idx < 0) throw new Error('话题不存在')
  const conv = store[idx]
  if (conv.status !== 'unread') return clone(conv)
  const next = { ...conv, status: 'idle' as const, updated_at: nowIso() }
  store[idx] = next
  return clone(next)
}

export async function mockRestoreConversation(
  conversationId: string,
): Promise<Conversation> {
  const idx = store.findIndex((c) => c.id === conversationId)
  if (idx < 0) throw new Error('话题不存在')
  const conv = store[idx]
  // 模拟恢复延迟由调用方处理；这里直接转 idle
  const next = {
    ...conv,
    status: 'idle' as const,
    updated_at: nowIso(),
  }
  store[idx] = next
  return clone(next)
}

export async function mockDeleteConversation(conversationId: string): Promise<void> {
  const conv = store.find((c) => c.id === conversationId)
  if (!conv) return
  // 仅允许删空话题
  if (conv.messages.length > 0) {
    throw new Error('只能删除尚未发过消息的话题')
  }
  store = store.filter((c) => c.id !== conversationId)
}

export async function mockRemoveRef(
  conversationId: string,
  refId: string,
): Promise<Conversation> {
  const idx = store.findIndex((c) => c.id === conversationId)
  if (idx < 0) throw new Error('话题不存在')
  const conv = store[idx]
  const next = {
    ...conv,
    refs: conv.refs.filter((r) => r.id !== refId),
    annotation_ids: conv.annotation_ids.filter((aid) => {
      const ref = conv.refs.find((r) => r.id === refId)
      return !(ref?.kind === 'annotation' && ref.targetId === aid)
    }),
    updated_at: nowIso(),
  }
  store[idx] = next
  return clone(next)
}

/** 演示：把某条引用标为失效 */
export async function mockInvalidateFirstRef(
  conversationId: string,
): Promise<Conversation> {
  const idx = store.findIndex((c) => c.id === conversationId)
  if (idx < 0) throw new Error('话题不存在')
  const conv = store[idx]
  if (conv.refs.length === 0) return clone(conv)
  const next = {
    ...conv,
    refs: conv.refs.map((r, i) =>
      i === 0 ? { ...r, invalid: true, label: `${r.label}（已失效）` } : r,
    ),
    updated_at: nowIso(),
  }
  store[idx] = next
  return clone(next)
}

/** 刷新单条（用于轮询 running 结束） */
export async function mockRefreshConversation(
  conversationId: string,
): Promise<Conversation | null> {
  return mockGetConversation(conversationId)
}
