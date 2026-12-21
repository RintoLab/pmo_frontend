import type { BodyInput, BodyPatch, CurrentRequirementBody } from '@/api/requirementBody'

export type BodyDraft = Readonly<{ base: CurrentRequirementBody; input: BodyInput }> & (
  | { stage: 'editing' }
  | { stage: 'conflict'; latest?: CurrentRequirementBody }
  | { stage: 'unknown' }
)

export function startBodyDraft(base: CurrentRequirementBody): BodyDraft {
  return { base, input: base.input, stage: 'editing' }
}

export function bodyPatch(draft: BodyDraft): BodyPatch | null {
  if (draft.stage !== 'editing') return null
  const { base, input } = draft
  const title = input.title === base.input.title ? input.title : input.title.trim()
  const changes = {
    ...(title !== base.input.title ? { title } : {}),
    ...(input.description !== base.input.description ? { description: input.description } : {}),
  }
  if (Object.keys(changes).length === 0) return null
  return base.format === 'dedicated'
    ? { ...changes, base_body_revision_id: base.revision.revisionId }
    : { ...changes, expected_legacy_body: base.input }
}

/** Do not repeat the user's untouched old field over a concurrent change. */
export function bodyRebaseInput(draft: BodyDraft, latest: CurrentRequirementBody): BodyInput {
  return {
    title: (draft.input.title === draft.base.input.title || draft.input.title.trim() === draft.base.input.title) ? latest.input.title : draft.input.title,
    description: draft.input.description === draft.base.input.description ? latest.input.description : draft.input.description,
  }
}

export function bodyMergeFields(draft: BodyDraft, latest: CurrentRequirementBody) {
  const { input, base } = draft
  const title = input.title === base.input.title ? input.title : input.title.trim()
  return [
    ...(title !== base.input.title && latest.input.title !== base.input.title && title !== latest.input.title ? ['title' as const] : []),
    ...(input.description !== base.input.description && latest.input.description !== base.input.description && input.description !== latest.input.description ? ['description' as const] : []),
  ]
}
