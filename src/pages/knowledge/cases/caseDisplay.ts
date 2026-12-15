import type { CaseActor } from '@/api/caseContract'
import type { Label } from '@/api/labels'
import type { MessageKey } from '@/i18n'
import type { I18nContextValue } from '@/i18n/context'
import { locators, issueKey, type Draft } from './editor'

type Translate = I18nContextValue['t']

// Presentation only. Links and return anchors always use the complete UUID.
export function shortId(id: string) {
  return id.slice(0, 4) + '…' + id.slice(-8)
}

const captions: Record<string, MessageKey> = {
  label_ids: 'cases.labels',
  subject: 'cases.subject',
  background: 'cases.background',
  conditions: 'cases.conditions',
  options: 'cases.options',
  selected_key: 'cases.selected_key',
  decision: 'cases.decision',
  decided_at: 'cases.decided_at',
  decision_kind: 'cases.decisionType',
  decider_ids: 'cases.deciders',
  attribution_basis: 'cases.attribution_basis',
  reasons: 'cases.reasons',
  sources: 'cases.sources',
  change_note: 'cases.change_note',
  participation_confirmed: 'cases.participationCheck',
  sharing_confirmed: 'cases.sharingCheck',
  actor_id: 'cases.speaker',
  source_key: 'cases.source',
  summary: 'cases.summary',
  tradeoff: 'cases.tradeoff',
  key: 'cases.key',
  text: 'cases.text',
  purpose: 'cases.purpose',
  anchor: 'cases.anchor',
  workspace_id: 'cases.workspace_id',
  issue_id: 'cases.issue_id',
  description_revision: 'cases.description_revision',
  comment_id: 'cases.comment_id',
  comment_revision: 'cases.comment_revision',
  record_key: 'cases.record_key',
  record_version: 'cases.record_version',
  draft_book_id: 'cases.draft_book_id',
  document_id: 'cases.document_id',
  version: 'cases.version',
  revision_id: 'cases.revision_id',
}

export function fieldLabel(t: Translate, path: string) {
  const [group, index, field] = path.split('.')
  if (!index) return t(captions[group] ?? 'cases.fields')
  const row =
    group === 'sources'
      ? 'cases.sourceRow'
      : group === 'options'
        ? 'cases.optionRow'
        : group === 'reasons'
          ? 'cases.reasonRow'
          : null
  if (!row) return t(captions[group] ?? 'cases.fields')
  const title = t(row, { n: Number(index) + 1 })
  const key = field === 'kind' ? (group === 'sources' ? 'cases.sourceKind' : 'cases.reviewKind') : captions[field]
  return key ? title + ' · ' + t(key) : title
}

export function problemText(t: Translate, code: string) {
  if (code === 'duplicate') return t('cases.rowDuplicate')
  if (code === 'unavailable') return t('cases.errorSource')
  return t(issueKey(code))
}

// Conflicts are resolved by whole field. Keep stable row IDs visible when
// different rows share the same text; display names never become merge keys.
export function comparisonText(t: Translate, value: Draft, field: keyof Draft, actors: CaseActor[], labels: Label[]) {
  function person(id: string) {
    const actor = actors.find((a) => a.id === id)
    return actor ? actor.name + ' · ' + id : id
  }
  const missing = t('cases.noneGiven')
  switch (field) {
    case 'decider_ids':
      return value.decider_ids.map(person).join('\n') || missing
    case 'label_ids':
      return (
        value.label_ids
          .map((id) => {
            const label = labels.find((l) => l.id === id)
            return label ? label.name + ': ' + label.value + ' · ' + id : id
          })
          .join('\n') || missing
      )
    case 'decision_kind':
      return value.decision_kind ? t(`cases.${value.decision_kind}`) : missing
    case 'selected_key':
      return value.selected_key
        ? [value.options.find((o) => o.key === value.selected_key)?.summary, value.selected_key]
            .filter(Boolean)
            .join(' · ')
        : missing
    case 'options':
      return value.options.map((o) => o.summary + ' — ' + o.tradeoff + ' · ' + o.key).join('\n')
    case 'sources':
      return value.sources
        .map((s) =>
          [
            t(`cases.${s.kind}`),
            t(`cases.${s.purpose}`),
            s.summary,
            ...locators[s.kind].map((k) => t(`cases.${k}`) + ': ' + (s[k] || missing)),
            s.anchor,
            s.key,
          ]
            .filter(Boolean)
            .join(' · ')
        )
        .join('\n')
    case 'reasons':
      return value.reasons
        .map((r) =>
          [
            r.kind ? t(`cases.${r.kind}`) : missing,
            person(r.actor_id),
            r.source_key && t('cases.source') + ': ' + r.source_key,
            r.text,
            r.key,
          ]
            .filter(Boolean)
            .join(' · ')
        )
        .join('\n')
    default:
      return value[field] || missing
  }
}
