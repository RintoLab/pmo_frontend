import { useRef, useState } from 'react'
import { ApiError } from '@/api/errors'
import { transitionRequirement } from '@/api/requirementLifecycle'
import { newCommandId } from '@/lib/commandId'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Field, TextArea, TextInput } from '@/components/ui/field'
import { useFlash } from '@/components/ui/flashContext'
import { Modal } from '@/components/ui/modal'
import { useT } from '@/i18n/context'
import type { Requirement } from '@/types/requirements'
import type { RequirementStatus } from '@/types/requirementLifecycle'
import { RequirementStatusBadge } from './RequirementStatusBadge'
import { suggestedTransitions, wholeReviewNeeded } from './requirementLifecycle'

type Intent = { to: RequirementStatus; from: RequirementStatus; sequence: number; review: boolean }
const uuidPattern = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}'

export function RequirementTransitionControl({ requirement, writable, disabled, onChanged }: {
  requirement: Requirement
  writable: boolean
  disabled: boolean
  onChanged: () => void
}) {
  const t = useT()
  const flash = useFlash()
  const trigger = useRef<HTMLButtonElement>(null)
  const command = useRef<{ id: string; bodyKey: string } | null>(null)
  const working = useRef(false)
  const [intent, setIntent] = useState<Intent | null>(null)
  const [issueId, setIssueId] = useState('')
  const [evidence, setEvidence] = useState('')
  const [saving, setSaving] = useState(false)
  const [conflict, setConflict] = useState(false)
  const stale = !!intent && (conflict || !writable || intent.sequence !== requirement.status_sequence)

  function open(to: RequirementStatus) {
    setConflict(false)
    setIssueId('')
    setEvidence('')
    setIntent({ to, from: requirement.status, sequence: requirement.status_sequence,
      review: wholeReviewNeeded(requirement.status, to, requirement.tracking.kind === 'leaf') })
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!intent || stale || working.current || (intent.review && !evidence.trim())) return
    working.current = true
    setSaving(true)
    try {
      const payload = {
        expected_sequence: intent.sequence, to_status: intent.to,
        ...(intent.review ? { review_evidence: { issue_id: issueId.trim(), evidence: evidence.trim() } } : {}),
      }
      const bodyKey = JSON.stringify(payload)
      if (command.current?.bodyKey !== bodyKey) command.current = { id: newCommandId(), bodyKey }
      await transitionRequirement(requirement.id, { ...payload, command_id: command.current.id })
      command.current = null
      setIntent(null)
      onChanged()
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setConflict(true)
        onChanged()
      } else {
        flash.error(err instanceof ApiError ? err.summary : t('common.saveFailed'))
      }
    } finally {
      working.current = false
      setSaving(false)
    }
  }

  return <>
    <RequirementStatusBadge triggerRef={trigger} status={requirement.status} disabled={disabled}
      options={writable ? suggestedTransitions(requirement.status) : []} onChange={open} />
    <Modal open={intent !== null} workbenchFlash title={t('requirements.lifecycle.changeStatus')} onClose={() => { if (!saving) setIntent(null) }}
      onCloseAutoFocus={(event) => {
        if (!trigger.current) return
        event.preventDefault()
        trigger.current.focus()
      }}>
      {intent ? <form className="space-y-4" onSubmit={submit}>
        <p className="text-sm text-muted-foreground">{t('requirements.lifecycle.changeTo', {
          from: t(`requirements.status.${intent.from}`), to: t(`requirements.status.${intent.to}`),
        })}</p>
        {stale ? <Alert variant="error">{t('requirements.lifecycle.stale')}</Alert> : null}
        {intent.review ? <>
          <p className="text-sm text-muted-foreground">{t('requirements.lifecycle.reviewHint')}</p>
          <Field label={t('requirements.lifecycle.reviewIssue')}>
            <TextInput required pattern={uuidPattern} value={issueId} disabled={saving || stale} onChange={(event) => setIssueId(event.target.value)} />
          </Field>
          <Field label={t('requirements.lifecycle.reviewEvidence')}>
            <TextArea required rows={4} value={evidence} disabled={saving || stale} onChange={(event) => setEvidence(event.target.value)} />
          </Field>
        </> : null}
        <div className="flex flex-wrap justify-end gap-2">
          <Button disabled={saving} onClick={() => setIntent(null)}>{t('common.cancel')}</Button>
          <Button type="submit" variant={intent.to === 'cancelled' ? 'danger' : 'primary'}
            loading={saving} disabled={stale || (intent.review && !evidence.trim())}>{t('common.confirm')}</Button>
        </div>
      </form> : null}
    </Modal>
  </>
}
