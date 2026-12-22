import { useSearchParams } from 'react-router-dom'
import { KnowledgeRecord } from './KnowledgeRecord'
import { KnowledgeLibrary } from './KnowledgeLibrary'

export function FactsPage() {
  const [params] = useSearchParams()
  const id = params.get('fact')
  return id ? <KnowledgeRecord key={id} kind="fact" id={id} /> : <div className="space-y-4"><KnowledgeLibrary kind="fact" /></div>
}
