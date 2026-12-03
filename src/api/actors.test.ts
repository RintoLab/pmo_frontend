import { describe, expect, it } from 'vitest'
import { findHumanProfile } from '@/api/actors'
import { normalizeAnnotation } from '@/api/annotations'
import type { Actor } from '@/types/api'
import type { ApiAnnotation } from '@/types/docs'

const human: Actor = {
  id: 'me', name: 'Owner', kind: 'human', source: 'human',
  enabled: true, default: false, description: null, avatar_url: 'https://example.test/me.png',
  inserted_at: null, updated_at: null,
}
const agent: Actor = { ...human, id: 'author', name: 'Author', kind: 'agent', source: 'multica', avatar_url: null }

describe('PG actor directory', () => {
  it('only resolves the installation owner as the profile, independent of directory order', () => {
    expect(findHumanProfile([agent])).toBeUndefined()
    expect(findHumanProfile([agent, human])).toBe(human)
  })

  it('joins annotations and replies by ID without attributing a missing historical byline to the human', () => {
    const actors = new Map([human, agent].map(actor => [actor.id, actor]))
    const raw: ApiAnnotation = {
      id: 'annotation', document_id: 'doc', actor_id: agent.id, content: 'Review',
      block_id: null, block_text: null, selected_text: null, inserted_at: '', updated_at: '',
      confirmed_at: null, confirmed_by_revision_id: null,
      replies: [{
        id: 'reply', annotation_id: 'annotation', actor_id: human.id, content: 'OK', position: 1,
        inserted_at: '', updated_at: '',
      }],
    }

    expect(normalizeAnnotation(raw, actors)).toMatchObject({
      actor_name: agent.name, actor_kind: 'agent', actor_avatar_url: null,
      replies: [{ actor_name: human.name, actor_kind: 'human', actor_avatar_url: human.avatar_url }],
    })
    expect(normalizeAnnotation({ ...raw, actor_id: 'legacy-id' }, actors)).toMatchObject({
      actor_kind: null, actor_name: 'legacy-i', actor_avatar_url: null,
    })
  })
})
