import { describe, expect, it } from 'vitest'
import { attachmentIdsFromRefs, messageRefsFromInputs, uniqueIds } from '@/lib/conversations'
import type { MessageRef } from '@/types/conversations'

function ref(partial: Partial<MessageRef> & Pick<MessageRef, 'ref_type'>): MessageRef {
  return {
    id: partial.id ?? 'r1',
    position: partial.position ?? 0,
    ref_type: partial.ref_type,
    ref_id: partial.ref_id ?? null,
    ref_document_id: partial.ref_document_id ?? null,
    payload: partial.payload ?? {},
  }
}

describe('message attachment refs', () => {
  it('builds optimistic refs and recovers attachment ids', () => {
    const refs = messageRefsFromInputs([
      { type: 'attachment', id: 'image-1' },
      { type: 'document', id: 'doc-1' },
    ])
    expect(refs[0]).toMatchObject({
      position: 0,
      ref_type: 'attachment',
      ref_id: 'image-1',
      payload: { type: 'attachment', id: 'image-1' },
    })
    expect(attachmentIdsFromRefs(refs)).toEqual(['image-1'])
  })

  it('falls back to the raw payload id', () => {
    expect(
      attachmentIdsFromRefs([
        ref({
          ref_type: 'attachment',
          ref_id: null,
          payload: { type: 'attachment', id: 'image-2' },
        }),
      ]),
    ).toEqual(['image-2'])
  })
})

describe('uniqueIds', () => {
  it('uniqueIds drops empties and dupes', () => {
    expect(uniqueIds(['a', '', 'b', 'a'])).toEqual(['a', 'b'])
  })
})
