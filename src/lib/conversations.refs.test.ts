import { describe, expect, it } from 'vitest'
import {
  annotationIdsFromMessages,
  annotationIdsFromRefInputs,
  attachmentIdsFromRefs,
  annotationIdsFromRefs,
  annotationRef,
  buildConvAnnotationMap,
  documentIdsFromMessages,
  documentRef,
  mergeAnnotationIdMaps,
  messageRefsFromInputs,
  messageToTurn,
  missingRefsFromDetails,
  refsFromAnnotationIds,
  resourceRefsFromTurns,
  uniqueRefInputs,
  uniqueIds,
  withDocumentRef,
} from '@/lib/conversations'
import type {
  ConversationMessage,
  ConversationTurn,
  MessageRef,
} from '@/types/conversations'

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

function msg(
  partial: Partial<ConversationMessage> & Pick<ConversationMessage, 'id' | 'refs'>,
): ConversationMessage {
  return {
    conversation_id: 'c1',
    actor_id: 'a1',
    role: 'user',
    content: 'hi',
    position: 0,
    inserted_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...partial,
    provider: partial.provider ?? null,
    model: partial.model ?? null,
    thinking_level: partial.thinking_level ?? null,
  }
}

describe('message snapshots', () => {
  it('keeps the assistant model snapshot instead of using current conversation config', () => {
    expect(
      messageToTurn(
        msg({
          id: 'assistant-1',
          refs: [],
          actor_id: null,
          role: 'assistant',
          provider: 'openai',
          model: 'gpt-5.4',
          thinking_level: 'medium',
        }),
      ),
    ).toMatchObject({
      role: 'ai',
      actor_id: null,
      provider: 'openai',
      model: 'gpt-5.4',
      thinking_level: 'medium',
    })
  })
})

describe('refs builders', () => {
  it('builds annotation and document refs', () => {
    expect(annotationRef('doc1', 'ann1')).toEqual({
      type: 'annotation',
      id: 'ann1',
      document_id: 'doc1',
    })
    expect(documentRef('doc1')).toEqual({ type: 'document', id: 'doc1' })
    expect(refsFromAnnotationIds('doc1', ['a', 'b'])).toEqual([
      { type: 'annotation', id: 'a', document_id: 'doc1' },
      { type: 'annotation', id: 'b', document_id: 'doc1' },
    ])
  })
})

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

describe('annotationIdsFromRefs / messages', () => {
  it('prefers normalised ref_id for annotations', () => {
    const refs = [
      ref({
        ref_type: 'annotation',
        ref_id: 'ann-1',
        ref_document_id: 'doc-1',
        payload: { type: 'annotation', id: 'ann-1', document_id: 'doc-1' },
      }),
      ref({ ref_type: 'document', ref_id: 'doc-1', payload: { type: 'document', id: 'doc-1' } }),
    ]
    expect(annotationIdsFromRefs(refs)).toEqual(['ann-1'])
  })

  it('falls back to payload.id when ref_id is null', () => {
    const refs = [
      ref({
        ref_type: 'annotation',
        ref_id: null,
        payload: { type: 'annotation', id: 'ann-x', document_id: 'doc-1' },
      }),
    ]
    expect(annotationIdsFromRefs(refs)).toEqual(['ann-x'])
  })

  it('dedupes across messages and preserves first-seen order', () => {
    const messages = [
      msg({
        id: 'm1',
        position: 0,
        refs: [
          ref({ ref_type: 'annotation', ref_id: 'a', position: 0 }),
          ref({ ref_type: 'annotation', ref_id: 'b', position: 1 }),
        ],
      }),
      msg({
        id: 'm2',
        position: 1,
        refs: [
          ref({ ref_type: 'annotation', ref_id: 'b', position: 0 }),
          ref({ ref_type: 'annotation', ref_id: 'c', position: 1 }),
        ],
      }),
    ]
    expect(annotationIdsFromMessages(messages)).toEqual(['a', 'b', 'c'])
  })

  it('extracts document ids from document refs and annotation document_id', () => {
    const messages = [
      msg({
        id: 'm1',
        refs: [
          ref({
            ref_type: 'annotation',
            ref_id: 'a',
            ref_document_id: 'doc-ann',
            payload: { type: 'annotation', id: 'a', document_id: 'doc-ann' },
          }),
          ref({
            ref_type: 'document',
            ref_id: 'doc-direct',
            payload: { type: 'document', id: 'doc-direct' },
          }),
        ],
      }),
    ]
    expect(documentIdsFromMessages(messages)).toEqual(['doc-ann', 'doc-direct'])
  })
})

describe('resourceRefsFromTurns', () => {
  it('dedupes resources and includes a parent document for annotation refs', () => {
    const turns: ConversationTurn[] = [
      {
        id: 't1',
        role: 'user',
        body: 'review this',
        inserted_at: '2026-01-01T00:00:00Z',
        refs: [
          ref({
            ref_type: 'annotation',
            ref_id: 'ann-1',
            ref_document_id: 'doc-1',
            payload: { type: 'annotation', id: 'ann-1', document_id: 'doc-1' },
          }),
          ref({ ref_type: 'document', ref_id: 'doc-1' }),
          ref({ ref_type: 'project', ref_id: null, payload: { type: 'project', slug: 'pmo' } }),
        ],
      },
    ]

    expect(resourceRefsFromTurns(turns)).toEqual([
      { type: 'document', id: 'doc-1', document_id: null },
      { type: 'annotation', id: 'ann-1', document_id: 'doc-1' },
      { type: 'project', id: 'pmo', document_id: null },
    ])
  })
})

describe('maps', () => {
  it('buildConvAnnotationMap inverts annotation → conversations', () => {
    const map = buildConvAnnotationMap([
      { annotationId: 'a1', conversationIds: ['c1', 'c2'] },
      { annotationId: 'a2', conversationIds: ['c1'] },
    ])
    expect(map.get('c1')).toEqual(['a1', 'a2'])
    expect(map.get('c2')).toEqual(['a1'])
  })

  it('mergeAnnotationIdMaps unions values', () => {
    const base = new Map([['c1', ['a1']]])
    const merged = mergeAnnotationIdMaps(base, { c1: ['a2'], c2: ['a3'] })
    expect(merged.get('c1')).toEqual(['a1', 'a2'])
    expect(merged.get('c2')).toEqual(['a3'])
  })

  it('uniqueIds drops empties and dupes', () => {
    expect(uniqueIds(['a', '', 'b', 'a'])).toEqual(['a', 'b'])
  })

  it('annotationIdsFromRefInputs only keeps annotation type', () => {
    expect(
      annotationIdsFromRefInputs([
        { type: 'document', id: 'd1' },
        { type: 'annotation', id: 'a1', document_id: 'd1' },
        { type: 'project', slug: 'p' },
      ]),
    ).toEqual(['a1'])
  })

  it('keeps every resource type when adding document context and deduplicates by identity', () => {
    const refs = withDocumentRef('d1', [
      { type: 'annotation', id: 'a1', document_id: 'd1' },
      { type: 'proposal', id: 'pr1', document_id: 'd1' },
      { type: 'project', slug: 'pmo' },
      { type: 'attachment', id: 'image-1' },
      { type: 'custom', id: 'custom-1', scope: 'future' },
      { type: 'document', id: 'd1' },
      { type: 'proposal', id: 'pr1', document_id: 'd1' },
    ])

    expect(refs).toEqual([
      { type: 'document', id: 'd1' },
      { type: 'annotation', id: 'a1', document_id: 'd1' },
      { type: 'proposal', id: 'pr1', document_id: 'd1' },
      { type: 'project', slug: 'pmo' },
      { type: 'attachment', id: 'image-1' },
      { type: 'custom', id: 'custom-1', scope: 'future' },
    ])
  })

  it('does not merge the same scoped id across documents or resource types', () => {
    expect(
      uniqueRefInputs([
        { type: 'annotation', id: 'same', document_id: 'd1' },
        { type: 'annotation', id: 'same', document_id: 'd2' },
        { type: 'proposal', id: 'same', document_id: 'd1' },
      ]),
    ).toHaveLength(3)
  })
})

describe('missingRefsFromDetails', () => {
  it('reads details.refs', () => {
    expect(missingRefsFromDetails({ refs: [{ type: 'annotation', id: 'x' }] })).toEqual([
      { type: 'annotation', id: 'x' },
    ])
  })

  it('accepts bare array', () => {
    expect(missingRefsFromDetails([{ type: 'document', id: 'd' }])).toHaveLength(1)
  })

  it('returns empty on junk', () => {
    expect(missingRefsFromDetails(null)).toEqual([])
    expect(missingRefsFromDetails('nope')).toEqual([])
  })
})
