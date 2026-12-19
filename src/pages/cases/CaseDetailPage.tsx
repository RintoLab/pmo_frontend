import { useParams } from 'react-router-dom'

/** Placeholder route shell; UI-1/UI-2 replaces body while preserving key={caseId} remounting. */
function CaseDetailShell({ caseId }: { caseId: string }) {
  return <div data-route="case-detail" data-case-id={caseId} />
}

export function CaseDetailPage() {
  const { caseId = '' } = useParams()
  return <CaseDetailShell key={caseId} caseId={caseId} />
}
