import { describe, expect, it } from 'vitest'
import { annCollabVisual, pickCollabVisual } from '@/lib/annCollab'
import type { ConversationListItem } from '@/types/conversations'
import type { Annotation } from '@/types/docs'

function annotation(partial: Partial<Annotation> = {}): Annotation {
  return {
    id: 'annotation-1',
    document_id: 'doc-1',
    actor_id: 'human-1',
    actor_kind: 'human',
    actor_name: 'Human',
    block_id: null,
    block_text: null,
    selected_text: null,
    content: 'A note',
    body: 'A note',
    confirmed_at: null,
    confirmed_by_revision_id: null,
    anchors: [],
    replies: [],
    inserted_at: '2026-08-28T08:00:00Z',
    updated_at: '2026-08-28T08:00:00Z',
    kind: 'comment',
    ...partial,
  }
}

function conversation(
  partial: Partial<ConversationListItem> = {},
): ConversationListItem {
  return {
    id: 'topic-1',
    title: 'Topic',
    actor_id: 'human-1',
    assistant_actor_id: 'ai-1',
    pi_session_id: null,
    hot: false,
    inserted_at: '2026-08-28T08:00:00Z',
    updated_at: '2026-08-28T08:00:00Z',
    status: 'waiting',
    annotation_ids: ['annotation-1'],
    ...partial,
  }
}

describe('annotation collaboration marker', () => {
  it('shows a hollow marker for an unconfirmed annotation without a hot topic', () => {
    expect(annCollabVisual(annotation(), [conversation()])).toBe('open')
  })

  it('shows discussion only from the factual hot flag, not UI conversation state', () => {
    expect(
      annCollabVisual(annotation(), [
        conversation({ hot: true, status: 'idle' }),
      ]),
    ).toBe('discussing')
  })

  it('shows no marker once confirmed, even if a linked topic remains hot', () => {
    expect(
      annCollabVisual(
        annotation({ confirmed_at: '2026-08-28T09:00:00Z' }),
        [conversation({ hot: true })],
      ),
    ).toBe('done')
  })

  it('picks discussion over a plain unconfirmed marker', () => {
    expect(pickCollabVisual(['open', 'discussing'])).toBe('discussing')
    expect(pickCollabVisual(['done'])).toBeNull()
  })
})
