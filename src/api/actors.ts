import { api } from '@/api/client'
import type {
  Actor,
  ActorCreateInput,
  ActorUpdateInput,
  DataResponse,
  ListResponse,
} from '@/types/api'

export function listActors(signal?: AbortSignal) {
  return api.get<ListResponse<Actor>>('/actors', signal)
}

export function getActor(id: string, signal?: AbortSignal) {
  return api.get<DataResponse<Actor>>(`/actors/${id}`, signal)
}

export function createActor(actor: ActorCreateInput, signal?: AbortSignal) {
  return api.post<DataResponse<Actor>>('/actors', { actor }, signal)
}

export function updateActor(id: string, actor: ActorUpdateInput, signal?: AbortSignal) {
  return api.patch<DataResponse<Actor>>(`/actors/${id}`, { actor }, signal)
}
