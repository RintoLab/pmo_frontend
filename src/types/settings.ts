import type { Actor } from '@/types/api'

/** 后端定义的系统级角色设置。读取时返回完整 Actor，避免二次查询。 */
export type SystemSettings = {
  /** 为空时，自动命名回退到 Conversation 自己的 assistant actor。 */
  title_actor: Actor | null
  /**
   * 负责把正式文档拆成任务文档的 AI。
   * 为空时拆解会被拒绝（没有回退）。
   */
  decomposition_actor: Actor | null
  /**
   * 负责给任务打难度 / 补估时的 AI。
   * 为空时估算会被拒绝（没有回退）。
   */
  estimation_actor: Actor | null
  /**
   * 负责按需回复批注的 AI。
   * 为空时“让 AI 回复”会被拒绝（没有回退）。
   */
  annotation_actor: Actor | null
  /**
   * 负责 AI read through 的 AI。
   * 为空时 AI read through 会被拒绝（没有回退）。
   */
  review_actor: Actor | null
}

/** 系统角色 key；PUT /settings/:key */
export type SettingActorKey =
  | 'title_actor'
  | 'decomposition_actor'
  | 'estimation_actor'
  | 'annotation_actor'
  | 'review_actor'

export type SettingActorUpdateInput = {
  actor_id: string | null
}

/** @deprecated 使用 SettingActorUpdateInput */
export type TitleActorUpdateInput = SettingActorUpdateInput
