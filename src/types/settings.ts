import type { Actor } from '@/types/api'

/** 后端定义的系统级角色设置。读取时返回完整 Actor，避免二次查询。 */
export type SystemSettings = {
  /** 为空时，自动命名回退到 Conversation 自己的 assistant actor。 */
  title_actor: Actor | null
}

export type TitleActorUpdateInput = {
  actor_id: string | null
}
