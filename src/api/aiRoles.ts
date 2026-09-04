import { api } from '@/api/client'
import type { DataResponse } from '@/types/api'
import type { AIRoleKey, AIRolePutInput, AIRoles } from '@/types/aiRoles'

export function listAIRoles(signal?: AbortSignal) {
  return api.get<DataResponse<AIRoles>>('/ai_roles', signal)
}

export function putAIRole(
  key: AIRoleKey,
  input: AIRolePutInput,
  signal?: AbortSignal,
) {
  return api.put<DataResponse<AIRoles>>(
    `/ai_roles/${encodeURIComponent(key)}`,
    input,
    signal,
  )
}
