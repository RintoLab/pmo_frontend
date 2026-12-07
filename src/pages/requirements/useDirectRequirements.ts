import { listRequirements } from '@/api/requirements'
import { useAsync } from '@/hooks/useAsync'
import { useRequirementCards } from '@/hooks/RequirementCardsContext'

export function useDirectRequirements(slug: string, parentId?: string) {
  const cards = useRequirementCards()
  return useAsync(async (signal) => (await listRequirements(slug, signal, parentId)).data, [slug, parentId, cards.revision])
}
