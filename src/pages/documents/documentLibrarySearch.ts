import { librarySorts, type DocumentLibraryQuery } from '@/api/documentLibrary'
import { DOCUMENT_KINDS } from '@/types/docs'

const limit = 20

export function documentLibrarySearch(params: URLSearchParams): DocumentLibraryQuery {
  const stage = params.get('status') ?? params.get('fleeting')
  const pin = params.get('pin')
  const page = Number(params.get('page'))
  return {
    status: ['draft', '1', 'true'].includes(stage ?? '') ? 'draft'
      : ['formal', '0', 'false'].includes(stage ?? '') ? 'formal' : undefined,
    pin: pin === 'true' ? true : pin === 'false' ? false : undefined,
    name: params.get('q') ?? '',
    kind: DOCUMENT_KINDS.find(kind => kind === params.get('kind')),
    labelIds: [...new Set((params.get('label_ids') ?? '').split(',').filter(Boolean))],
    labelMatch: params.get('label_match') === 'all' ? 'all' : 'any',
    sort: librarySorts.find(sort => sort === params.get('sort')) ?? 'revision_desc',
    limit, offset: Number.isSafeInteger(page) && page > 0 && Number.isSafeInteger(page * limit) ? (page - 1) * limit : 0,
  }
}

export function nativeLibrarySearch(params: URLSearchParams) {
  const { pin, labelIds, labelMatch, sort, limit, offset, name } = documentLibrarySearch(params)
  const category = params.get('category_id')
  const locked = params.get('locked')
  return {
    pin, labelIds, labelMatch, sort, limit, offset, q: name,
    categoryId: category === 'none' ? null : category || undefined,
    archived: params.get('archived') === 'true',
    locked: locked === 'true' ? true : locked === 'false' ? false : undefined,
  }
}

type SearchChanges = Partial<Record<'q' | 'category_id' | 'locked' | 'archived' | 'kind' | 'status' | 'pin' | 'label_ids' | 'label_match' | 'sort' | 'page', string>>
export function changeLibrarySearch(params: URLSearchParams, changes: SearchChanges) {
  const next = new URLSearchParams(params)
  next.delete('project')
  next.delete('requirements')
  if ('status' in changes) next.delete('fleeting')
  if (!('page' in changes)) next.delete('page')
  for (const [key, value] of Object.entries(changes)) {
    if (value) next.set(key, value)
    else next.delete(key)
  }
  return next
}
