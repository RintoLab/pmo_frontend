import { useParams } from 'react-router-dom'
import { KnowledgeRecord } from './KnowledgeRecord'
import { KnowledgeLibrary } from './KnowledgeLibrary'

export function HabitsPage() {
  const { habitId } = useParams()
  return habitId ? <KnowledgeRecord key={habitId} kind="habit" id={habitId} /> : <KnowledgeLibrary kind="habit" />
}
