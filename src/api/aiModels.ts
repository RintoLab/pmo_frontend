import { api } from '@/api/client'
import type { AiProviderModels, ListResponse } from '@/types/api'

export function listAiModels(signal?: AbortSignal) {
  return api.get<ListResponse<AiProviderModels>>('/ai_models', signal)
}
