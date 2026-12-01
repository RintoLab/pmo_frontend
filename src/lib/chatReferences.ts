import type { MessageRefInput } from '@/types/conversations'

function refKey(ref: MessageRefInput): string | undefined {
  const key = ref.type === 'project'
    ? 'slug' in ref && ref.slug
    : 'id' in ref && ref.id
  if (typeof key === 'string') return `${ref.type}:${key}`
}

/** Never renumber composer refs: reference#N addresses their original position. */
export function appendPageRefs(
  composer: readonly MessageRefInput[],
  page: readonly MessageRefInput[],
): MessageRefInput[] {
  const refs = [...composer]
  const seen = new Set(composer.map(refKey))
  for (const ref of page) {
    const key = refKey(ref)
    if (key === undefined || seen.has(key)) continue
    seen.add(key)
    refs.push(ref)
  }
  return refs
}
