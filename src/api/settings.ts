import { api } from '@/api/client'
import type { DataResponse } from '@/types/api'
import type { SystemSettings, TitleActorUpdateInput } from '@/types/settings'

export function getSettings(signal?: AbortSignal) {
  return api.get<DataResponse<SystemSettings>>('/settings', signal)
}

/**
 * 指定系统的话题命名 AI。传 null 表示不指定，命名时回退到话题自己的 assistant。
 * 后端返回完整 settings，调用方应直接替换本地状态。
 */
export function updateTitleActor(actorId: string | null, signal?: AbortSignal) {
  const input: TitleActorUpdateInput = { actor_id: actorId }
  return api.put<DataResponse<SystemSettings>>('/settings/title_actor', input, signal)
}
