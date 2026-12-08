import { listRequirements } from '@/api/requirements'
import { useAsync } from '@/hooks/useAsync'
import { useRequirementCards } from '@/hooks/RequirementCardsContext'

export function useDirectRequirements(parentId?: string) {
  const cards = useRequirementCards()
  return useAsync(async (signal) => (await listRequirements(signal, parentId)).data, [parentId, cards.revision])
}
