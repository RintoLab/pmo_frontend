/**
 * 文档域 API。
 *
 * 后端端点（design/08 §3）尚未实现，当前由 mock 数据层驱动（T9.3 先行）。
 * 端点就绪后把 USE_MOCK 置 false 并核对响应包装即可，函数签名保持不变：
 *
 *   GET /projects/:slug/documents            → listDocuments
 *   GET /documents/:id                       → getDocument
 *   GET /documents/:id/versions              → listVersions
 *   GET /documents/:id/versions/:number      → getVersion
 *   GET /documents/:id/diff?from=&to=        → getDiff
 */
import { api } from '@/api/client'
import {
  mockGetDiff,
  mockGetDocument,
  mockGetVersion,
  mockListDocuments,
  mockListVersions,
} from '@/api/mock/documents'
import type { DataResponse, ListResponse } from '@/types/api'
import type {
  DocDetail,
  DocDiff,
  DocSummary,
  DocVersion,
  DocVersionDetail,
} from '@/types/docs'

const USE_MOCK = true

export async function listDocuments(
  projectSlug: string,
  signal?: AbortSignal,
): Promise<ListResponse<DocSummary>> {
  if (USE_MOCK) {
    void signal
    return { data: await mockListDocuments(projectSlug) }
  }
  return api.get<ListResponse<DocSummary>>(
    `/projects/${encodeURIComponent(projectSlug)}/documents`,
    signal,
  )
}

export async function getDocument(
  docId: string,
  signal?: AbortSignal,
): Promise<DataResponse<DocDetail>> {
  if (USE_MOCK) {
    void signal
    return { data: await mockGetDocument(docId) }
  }
  return api.get<DataResponse<DocDetail>>(`/documents/${encodeURIComponent(docId)}`, signal)
}

export async function listVersions(
  docId: string,
  signal?: AbortSignal,
): Promise<ListResponse<DocVersion>> {
  if (USE_MOCK) {
    void signal
    return { data: await mockListVersions(docId) }
  }
  return api.get<ListResponse<DocVersion>>(
    `/documents/${encodeURIComponent(docId)}/versions`,
    signal,
  )
}

export async function getVersion(
  docId: string,
  number: number,
  signal?: AbortSignal,
): Promise<DataResponse<DocVersionDetail>> {
  if (USE_MOCK) {
    void signal
    return { data: await mockGetVersion(docId, number) }
  }
  return api.get<DataResponse<DocVersionDetail>>(
    `/documents/${encodeURIComponent(docId)}/versions/${number}`,
    signal,
  )
}

export async function getDiff(
  docId: string,
  from: number,
  to: number,
  signal?: AbortSignal,
): Promise<DataResponse<DocDiff>> {
  if (USE_MOCK) {
    void signal
    return { data: await mockGetDiff(docId, from, to) }
  }
  return api.get<DataResponse<DocDiff>>(
    `/documents/${encodeURIComponent(docId)}/diff?from=${from}&to=${to}`,
    signal,
  )
}
