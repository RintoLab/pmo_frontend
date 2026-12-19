import { isId } from '@/api/labels'
import type {
  CaseDecidedBy,
  CaseDecisionBasis,
  CaseEditablePayload,
  CasePatch,
  CaseSource,
  CaseSourceKind,
} from '@/api/cases'

export const CASE_TITLE_MAX_BYTES = 240
export const CASE_PAYLOAD_MAX_BYTES = 12_288
export const CASE_CORRECTION_NOTE_MAX_BYTES = 300
export const CASE_SEARCH_MAX_BYTES = 256
export const CASE_OPTIONS_MAX = 12
export const CASE_SOURCES_MAX = 12

export const CASE_SOURCE_KINDS: readonly CaseSourceKind[] = [
  'document',
  'fact',
  'habit',
  'draft',
  'issue',
  'comment',
  'code',
  'chat',
  'external',
] as const

const SOURCE_KIND_SET = new Set<string>(CASE_SOURCE_KINDS)

const BANNED_VERSIONS = new Set([
  'latest',
  'head',
  'main',
  'master',
  'trunk',
  'default',
  'current',
  '最新',
  '最新版',
  '当前版本',
])

const POSITIVE_INT_RE = /^[1-9]\d*$/
const NON_NEGATIVE_INT_RE = /^(?:0|[1-9]\d*)$/
const GIT_SHA_RE = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i
const FINGERPRINT_VERSION_RE = /^sha256:[0-9a-f]{64}@\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/i
const BARE_URL_RE = /^https?:\/\//i

const encoder = new TextEncoder()

export function utf8ByteLength(value: string): number {
  return encoder.encode(value).length
}

/**
 * Normalize editable Case content to the exact 7-key canonical JSON shape
 * agreed with backend Cases.Input (§5.1.3). `actor_id` is always an explicit
 * key (lowercase 36-byte UUID or null, never omitted).
 */
export function canonicalEditablePayload(input: CaseEditablePayload): CaseEditablePayload {
  return {
    title: input.title.trim(),
    conditions: input.conditions.trim(),
    options: input.options.map((item) => item.trim()),
    decision: input.decision.trim(),
    rationale: input.rationale.trim(),
    decided_by: {
      mode: input.decided_by.mode,
      people: input.decided_by.people.map((person) => {
        const trimmedActor = person.actor_id?.trim() ?? ''
        return {
          kind: person.kind,
          label: person.label.trim(),
          actor_id: trimmedActor ? trimmedActor.toLowerCase() : null,
        }
      }),
      basis: {
        source_index: input.decided_by.basis.source_index,
        note: input.decided_by.basis.note.trim(),
      },
    },
    sources: input.sources.map((source) => ({
      kind: source.kind,
      locator: source.locator.trim(),
      version: source.version.trim(),
    })),
  }
}

export function measureEditablePayloadBytes(input: CaseEditablePayload): number {
  return utf8ByteLength(JSON.stringify(canonicalEditablePayload(input)))
}

export function isBannedSourceVersion(version: string): boolean {
  const trimmed = version.trim()
  if (!trimmed) return true
  if (BANNED_VERSIONS.has(trimmed.toLowerCase())) return true
  if (BARE_URL_RE.test(trimmed)) return true
  return false
}

export function validateSourceVersion(kind: CaseSourceKind, version: string): string | null {
  const trimmed = version.trim()
  if (!trimmed) return 'version_blank'
  if (BANNED_VERSIONS.has(trimmed.toLowerCase())) return 'version_mutable_placeholder'
  if (BARE_URL_RE.test(trimmed)) return 'version_bare_url'

  switch (kind) {
    case 'document':
    case 'fact':
    case 'habit':
      return isId(trimmed) ? null : 'version_must_be_uuid'
    case 'draft':
      return POSITIVE_INT_RE.test(trimmed) ? null : 'version_must_be_positive_int'
    case 'issue':
    case 'comment':
      return NON_NEGATIVE_INT_RE.test(trimmed) || FINGERPRINT_VERSION_RE.test(trimmed)
        ? null
        : 'version_must_be_revision_or_fingerprint'
    case 'code':
      return GIT_SHA_RE.test(trimmed) ? null : 'version_must_be_git_sha'
    case 'chat':
    case 'external':
      return null
  }
}

export interface ValidationResult {
  ok: boolean
  errors: Record<string, string[]>
  payloadBytes: number
  canonical: CaseEditablePayload
}

function pushError(errors: Record<string, string[]>, path: string, code: string) {
  const list = errors[path]
  if (list) list.push(code)
  else errors[path] = [code]
}

export function validateCasePayload(input: CaseEditablePayload): ValidationResult {
  const canonical = canonicalEditablePayload(input)
  const errors: Record<string, string[]> = {}

  if (!canonical.title) {
    pushError(errors, 'title', 'required')
  } else if (utf8ByteLength(canonical.title) > CASE_TITLE_MAX_BYTES) {
    pushError(errors, 'title', 'too_long')
  }

  if (!canonical.conditions) pushError(errors, 'conditions', 'required')
  if (!canonical.decision) pushError(errors, 'decision', 'required')
  if (!canonical.rationale) pushError(errors, 'rationale', 'required')

  if (canonical.options.length < 1 || canonical.options.length > CASE_OPTIONS_MAX) {
    pushError(errors, 'options', 'count_out_of_range')
  }
  canonical.options.forEach((opt, index) => {
    if (!opt) pushError(errors, `options.${index}`, 'required')
  })

  if (canonical.sources.length < 1 || canonical.sources.length > CASE_SOURCES_MAX) {
    pushError(errors, 'sources', 'count_out_of_range')
  }
  canonical.sources.forEach((source, index) => {
    if (!SOURCE_KIND_SET.has(source.kind)) {
      pushError(errors, `sources.${index}.kind`, 'invalid_kind')
    }
    if (!source.locator) {
      pushError(errors, `sources.${index}.locator`, 'required')
    }
    if (!source.version) {
      pushError(errors, `sources.${index}.version`, 'required')
    } else if (SOURCE_KIND_SET.has(source.kind)) {
      const versionError = validateSourceVersion(source.kind, source.version)
      if (versionError) pushError(errors, `sources.${index}.version`, versionError)
    }
  })

  const { mode, people, basis } = canonical.decided_by
  if (mode !== 'human' && mode !== 'agent' && mode !== 'joint') {
    pushError(errors, 'decided_by.mode', 'invalid_mode')
  }
  if (people.length < 1) {
    pushError(errors, 'decided_by.people', 'required')
  }

  const seenPeople = new Set<string>()
  let hasHuman = false
  let hasAgent = false
  people.forEach((person, index) => {
    if (person.kind === 'human') hasHuman = true
    else if (person.kind === 'agent') hasAgent = true
    else pushError(errors, `decided_by.people.${index}.kind`, 'invalid_kind')

    if (!person.label) {
      pushError(errors, `decided_by.people.${index}.label`, 'required')
    }
    if (person.actor_id !== null && !isId(person.actor_id)) {
      pushError(errors, `decided_by.people.${index}.actor_id`, 'invalid_uuid')
    }
    const dedupeKey = person.actor_id
      ? `${person.kind}:id:${person.actor_id}`
      : `${person.kind}:label:${person.label.toLowerCase()}`
    if (person.label && seenPeople.has(dedupeKey)) {
      pushError(errors, `decided_by.people.${index}`, 'duplicate_decider')
    } else if (person.label) {
      seenPeople.add(dedupeKey)
    }
  })

  if (people.length > 0) {
    if (mode === 'human' && (!hasHuman || hasAgent)) {
      pushError(errors, 'decided_by.people', 'human_mode_mismatch')
    } else if (mode === 'agent' && (!hasAgent || hasHuman)) {
      pushError(errors, 'decided_by.people', 'agent_mode_mismatch')
    } else if (mode === 'joint' && (!hasHuman || !hasAgent)) {
      pushError(errors, 'decided_by.people', 'joint_mode_requires_both')
    }
  }

  if (
    !Number.isSafeInteger(basis.source_index) ||
    basis.source_index < 1 ||
    basis.source_index > canonical.sources.length
  ) {
    pushError(errors, 'decided_by.basis.source_index', 'out_of_range')
  }
  if (!basis.note) {
    pushError(errors, 'decided_by.basis.note', 'required')
  }

  const payloadBytes = utf8ByteLength(JSON.stringify(canonical))
  if (payloadBytes > CASE_PAYLOAD_MAX_BYTES) {
    pushError(errors, 'base', 'case_payload_too_large')
  }

  return {
    ok: Object.keys(errors).length === 0,
    errors,
    payloadBytes,
    canonical,
  }
}

export function validateCorrectionNote(note: string): string | null {
  const trimmed = note.trim()
  if (!trimmed) return 'required'
  if (utf8ByteLength(trimmed) > CASE_CORRECTION_NOTE_MAX_BYTES) return 'too_long'
  return null
}

export function validateSearchQuery(q: string): string | null {
  const trimmed = q.trim()
  if (!trimmed) return null
  if (utf8ByteLength(trimmed) > CASE_SEARCH_MAX_BYTES) return 'too_long'
  return null
}

function deepEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

/**
 * Compute minimal PATCH payload against initial editable state.
 * Changed arrays (`options`, `sources`) and `decided_by` are sent in full;
 * unchanged keys are omitted.
 */
export function diffCasePatch(
  initial: CaseEditablePayload,
  draft: CaseEditablePayload,
): CasePatch {
  const base = canonicalEditablePayload(initial)
  const next = canonicalEditablePayload(draft)
  const patch: CasePatch = {}

  if (next.title !== base.title) patch.title = next.title
  if (next.conditions !== base.conditions) patch.conditions = next.conditions
  if (!deepEqual(next.options, base.options)) patch.options = next.options
  if (next.decision !== base.decision) patch.decision = next.decision
  if (next.rationale !== base.rationale) patch.rationale = next.rationale
  if (!deepEqual(next.decided_by, base.decided_by)) patch.decided_by = next.decided_by
  if (!deepEqual(next.sources, base.sources)) patch.sources = next.sources

  return patch
}

export function isPatchEmpty(patch: CasePatch): boolean {
  return Object.keys(patch).length === 0
}

export function validateCaseCorrection(
  initial: CaseEditablePayload,
  draft: CaseEditablePayload,
  correctionNote: string,
): {
  ok: boolean
  errors: Record<string, string[]>
  patch: CasePatch
  payloadBytes: number
  canonical: CaseEditablePayload
} {
  const baseCheck = validateCasePayload(draft)
  const errors: Record<string, string[]> = { ...baseCheck.errors }
  const noteErr = validateCorrectionNote(correctionNote)
  if (noteErr) pushError(errors, 'correction_note', noteErr)

  const patch = diffCasePatch(initial, draft)
  if (isPatchEmpty(patch)) {
    pushError(errors, 'fields', 'no_changes')
  }

  return {
    ok: Object.keys(errors).length === 0,
    errors,
    patch,
    payloadBytes: baseCheck.payloadBytes,
    canonical: baseCheck.canonical,
  }
}

/**
 * Keep `decided_by.basis.source_index` (1-based) consistent when removing a source.
 * Returns `0` when the referenced source itself was deleted, forcing re-selection.
 */
export function removeSourceAt(
  sources: readonly CaseSource[],
  basis: CaseDecisionBasis,
  removeIndex: number,
): { sources: CaseSource[]; basis: CaseDecisionBasis } {
  if (removeIndex < 0 || removeIndex >= sources.length) {
    return { sources: [...sources], basis: { ...basis } }
  }
  const nextSources = sources.filter((_, i) => i !== removeIndex)
  const removedOneBased = removeIndex + 1
  let nextIndex = basis.source_index
  if (nextIndex === removedOneBased) {
    nextIndex = 0
  } else if (nextIndex > removedOneBased) {
    nextIndex -= 1
  }
  return {
    sources: nextSources,
    basis: { ...basis, source_index: nextIndex },
  }
}

/**
 * Keep `decided_by.basis.source_index` (1-based) pointing to the same source after reorder.
 */
export function reorderSources(
  sources: readonly CaseSource[],
  basis: CaseDecisionBasis,
  fromIndex: number,
  toIndex: number,
): { sources: CaseSource[]; basis: CaseDecisionBasis } {
  if (
    fromIndex < 0 ||
    fromIndex >= sources.length ||
    toIndex < 0 ||
    toIndex >= sources.length ||
    fromIndex === toIndex
  ) {
    return { sources: [...sources], basis: { ...basis } }
  }
  const nextSources = [...sources]
  const [moved] = nextSources.splice(fromIndex, 1)
  nextSources.splice(toIndex, 0, moved)

  const selectedZeroBased = basis.source_index - 1
  let nextZeroBased = selectedZeroBased
  if (selectedZeroBased >= 0 && selectedZeroBased < sources.length) {
    if (selectedZeroBased === fromIndex) {
      nextZeroBased = toIndex
    } else if (fromIndex < selectedZeroBased && selectedZeroBased <= toIndex) {
      nextZeroBased = selectedZeroBased - 1
    } else if (toIndex <= selectedZeroBased && selectedZeroBased < fromIndex) {
      nextZeroBased = selectedZeroBased + 1
    }
  }

  return {
    sources: nextSources,
    basis: {
      ...basis,
      source_index: selectedZeroBased >= 0 ? nextZeroBased + 1 : basis.source_index,
    },
  }
}

export function createEmptyDecidedBy(): CaseDecidedBy {
  return {
    mode: 'human',
    people: [{ kind: 'human', label: '', actor_id: null }],
    basis: { source_index: 1, note: '' },
  }
}
