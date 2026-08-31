import { api } from '@/api/client'
import type { DataResponse } from '@/types/api'
import type {
  SettingActorKey,
  SettingActorUpdateInput,
  SystemSettings,
} from '@/types/settings'

export function getSettings(signal?: AbortSignal) {
  return api.get<DataResponse<SystemSettings>>('/settings', signal)
}

/**
 * 指定系统角色的 AI。传 null 表示清空。
 * 后端返回完整 settings，调用方应直接替换本地状态。
 */
export function updateSettingActor(
  key: SettingActorKey,
  actorId: string | null,
  signal?: AbortSignal,
) {
  const input: SettingActorUpdateInput = { actor_id: actorId }
  return api.put<DataResponse<SystemSettings>>(
    `/settings/${encodeURIComponent(key)}`,
    input,
    signal,
  )
}

/** 指定系统的话题命名 AI。传 null 表示不指定，命名时回退到话题自己的 assistant。 */
export function updateTitleActor(actorId: string | null, signal?: AbortSignal) {
  return updateSettingActor('title_actor', actorId, signal)
}

/** 指定负责拆解正式文档的 AI。传 null 表示清空；清空后拆解会被拒绝。 */
export function updateDecompositionActor(
  actorId: string | null,
  signal?: AbortSignal,
) {
  return updateSettingActor('decomposition_actor', actorId, signal)
}

/** 指定给任务打难度 / 补估时的 AI。传 null 表示清空；清空后估算会被拒绝。 */
export function updateEstimationActor(
  actorId: string | null,
  signal?: AbortSignal,
) {
  return updateSettingActor('estimation_actor', actorId, signal)
}

/** 指定按需回复批注的 AI。传 null 表示清空；清空后请求会被拒绝。 */
export function updateAnnotationActor(
  actorId: string | null,
  signal?: AbortSignal,
) {
  return updateSettingActor('annotation_actor', actorId, signal)
}

/** 指定 AI read through 使用的 AI。传 null 表示清空；清空后请求会被拒绝。 */
export function updateReviewActor(actorId: string | null, signal?: AbortSignal) {
  return updateSettingActor('review_actor', actorId, signal)
}
