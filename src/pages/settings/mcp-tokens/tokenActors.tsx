import type { McpCatalogActor } from '@/api/mcpTokens'
import { ActorAvatar } from '@/components/ActorAvatar'
import type { Actor } from '@/types/api'

// Presentation only. The catalog, not this directory, determines who can receive a token.
export function tokenActors(
  profiles: readonly Pick<Actor, 'id' | 'kind' | 'avatar_url' | 'description'>[],
  catalog: readonly Pick<McpCatalogActor, 'id' | 'kind'>[],
  refreshKey: number,
) {
  const byId = new Map(profiles.map(profile => [profile.id, profile]))
  const kinds = new Map(catalog.map(actor => [actor.id, actor.kind]))
  return (id: string) => {
    const profile = byId.get(id)
    const kind = profile?.kind ?? kinds.get(id) ?? null
    return {
      // Retry a previously broken URL on explicit refresh without remounting the row.
      avatar: <ActorAvatar key={refreshKey} kind={kind} url={profile?.avatar_url} className="size-7" />,
      description: profile?.description,
    }
  }
}
