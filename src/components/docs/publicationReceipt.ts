import type { PublicationEntry, PublicationPreview, PublicationResult } from '@/types/documentPolicy'

type Body = { title: string; markdown: string }
export type Remaining = { actor_id: string; proposal_count: number; pending_count: number; pending: unknown[] }
type Plan = { before: Body; after: Body; remaining: Remaining[] }
type Published = { previous_revision_id: string; current_revision_id: string; creator_id: string; accepted: string[]; remaining: Remaining[] }

function body(value: unknown): value is Body {
  return !!value && typeof value === 'object' && 'title' in value && typeof value.title === 'string' &&
    'markdown' in value && typeof value.markdown === 'string'
}

function remaining(value: unknown): value is Remaining[] {
  return Array.isArray(value) && value.every(row => typeof row?.actor_id === 'string' &&
    Number.isSafeInteger(row.proposal_count) && row.proposal_count >= 0 &&
    Array.isArray(row.pending) && row.pending_count === row.pending.length)
}

export function previewPlan(docId: string, entry: PublicationEntry, result: PublicationPreview): Plan | null {
  const plan = result?.previews?.[0]
  if (!plan || plan.document_id !== docId || plan.current_revision_id !== entry.base_revision_id ||
      !body(plan.before) || !body(plan.after) || !remaining(plan.remaining) || !Array.isArray(plan.expected_selection) ||
      !plan.expected_selection.every(s => s?.actor_id && s.working_copy_id && Number.isSafeInteger(s.working_copy_version) &&
        s.working_copy_version > 0 && s.diff?.operation && 'anchor' in s.diff && 'before' in s.diff && 'after' in s.diff)) return null
  return { before: plan.before, after: plan.after, remaining: plan.remaining }
}

export function publishedVersion(docId: string, entry: PublicationEntry, result: PublicationResult): Published | null {
  const item = result?.publications?.[0]
  if (!item || result.publications.length !== 1 || item.document_id !== docId || item.previous_revision_id !== entry.base_revision_id ||
      typeof item.current_revision_id !== 'string' || !item.current_revision_id || item.current_revision_id === entry.base_revision_id ||
      typeof item.creator_id !== 'string' || !item.creator_id || !Array.isArray(item.accepted) ||
      item.accepted.length !== entry.proposal_ids.length || new Set(item.accepted).size !== entry.proposal_ids.length ||
      !item.accepted.every(id => entry.proposal_ids.includes(id)) || !remaining(item.remaining)) return null
  return { previous_revision_id: item.previous_revision_id, current_revision_id: item.current_revision_id,
    creator_id: item.creator_id, accepted: item.accepted, remaining: item.remaining }
}
