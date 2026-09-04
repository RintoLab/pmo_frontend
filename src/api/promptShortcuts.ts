import { api } from '@/api/client'
import type { DataResponse, ListResponse } from '@/types/api'
import type {
  PromptShortcut,
  PromptShortcutInput,
  PromptShortcutUpdateInput,
} from '@/types/promptShortcuts'

export function listPromptShortcuts(signal?: AbortSignal) {
  return api.get<ListResponse<PromptShortcut>>('/prompt_shortcuts', signal)
}

export function getPromptShortcut(id: string, signal?: AbortSignal) {
  return api.get<DataResponse<PromptShortcut>>(
    `/prompt_shortcuts/${encodeURIComponent(id)}`,
    signal,
  )
}

export function createPromptShortcut(input: PromptShortcutInput, signal?: AbortSignal) {
  return api.post<DataResponse<PromptShortcut>>('/prompt_shortcuts', input, signal)
}

export function updatePromptShortcut(
  id: string,
  input: PromptShortcutUpdateInput,
  signal?: AbortSignal,
) {
  return api.patch<DataResponse<PromptShortcut>>(
    `/prompt_shortcuts/${encodeURIComponent(id)}`,
    input,
    signal,
  )
}

export function deletePromptShortcut(id: string, signal?: AbortSignal) {
  return api.delete(`/prompt_shortcuts/${encodeURIComponent(id)}`, signal)
}

export function resetPromptShortcut(id: string, signal?: AbortSignal) {
  return api.post<DataResponse<PromptShortcut>>(
    `/prompt_shortcuts/${encodeURIComponent(id)}/reset`,
    undefined,
    signal,
  )
}
