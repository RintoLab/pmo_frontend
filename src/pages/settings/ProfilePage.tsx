import { useState } from 'react'
import { createActor, findHumanProfile, listActors, updateActor } from '@/api/actors'
import { ApiError } from '@/api/errors'
import { PageHeader } from '@/components/PageHeader'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Field, TextArea, TextInput } from '@/components/ui/field'
import { useFlash } from '@/components/ui/flashContext'
import { Spinner } from '@/components/ui/spinner'
import { useAsync } from '@/hooks/useAsync'
import { ActorAvatar } from '@/components/ActorAvatar'
import { useI18n } from '@/i18n/context'

type ProfileForm = {
  name: string
  description: string
  avatarUrl: string
}

export function ProfilePage() {
  const { t } = useI18n()
  const flash = useFlash()
  const { status, data, error, reload } = useAsync(
    async (signal) => (await listActors(signal)).data,
    [],
  )

  const [draft, setDraft] = useState<ProfileForm | null>(null)
  const [formError, setFormError] = useState<ApiError | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const me = findHumanProfile(data ?? [])
  const form = draft ?? {
    name: me?.name ?? '',
    description: me?.description ?? '',
    avatarUrl: me?.avatar_url ?? '',
  }

  function updateForm(patch: Partial<ProfileForm>) {
    setDraft({ ...form, ...patch })
    setFormError(null)
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (submitting || !draft || !form.name.trim() || status !== 'success') return
    setSubmitting(true)
    setFormError(null)

    const profile = {
      name: form.name.trim(),
      description: form.description.trim() || null,
      avatar_url: form.avatarUrl.trim() || null,
    }

    try {
      if (me) await updateActor(me.id, profile)
      else await createActor({ kind: 'human', ...profile })
      flash.success(t('profile.updated'))
      await reload()
      setDraft(null)
    } catch (err) {
      if (err instanceof ApiError && (err.isValidation || Object.keys(err.fieldErrors).length > 0)) {
        setFormError(err)
      } else {
        flash.error(err instanceof ApiError ? err.summary : t('common.saveFailed'))
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title={t('profile.title')} description={t('profile.desc')} />

      {error ? (
        <Alert variant="error" title={t('common.loadFailed')}>
          {error.summary}
          <div className="mt-2">
            <Button size="sm" onClick={() => void reload()}>
              {t('common.retry')}
            </Button>
          </div>
        </Alert>
      ) : null}

      {status === 'loading' && !data ? <Spinner /> : null}

      {data && !error ? (
        <section className="rounded-lg border border-border bg-card px-5 py-[18px] shadow-card">
          <form className="flex max-w-xl flex-col gap-3.5" onSubmit={onSubmit}>
            {formError ? <Alert variant="error">{formError.summary}</Alert> : null}

            <Field label={t('profile.displayName')} error={formError?.fieldErrors.name}>
              <TextInput
                disabled={submitting}
                value={form.name}
                onChange={(e) => updateForm({ name: e.target.value })}
                placeholder={t('profile.displayNamePlaceholder')}
                required
                autoFocus
              />
            </Field>

            <ActorAvatar kind="human" url={me?.avatar_url} className="size-12" />
            <Field label={t('profile.avatarUrl')} hint={t('profile.avatarHint')} error={formError?.fieldErrors.avatar_url}>
              <TextInput
                type="url"
                value={form.avatarUrl}
                disabled={submitting}
                placeholder="https://…"
                onChange={(e) => updateForm({ avatarUrl: e.target.value })}
              />
            </Field>

            <Field label={t('profile.bio')} error={formError?.fieldErrors.description}>
              <TextArea
                disabled={submitting}
                value={form.description}
                onChange={(e) => updateForm({ description: e.target.value })}
                rows={3}
                placeholder={t('profile.bioPlaceholder')}
              />
            </Field>

            <div className="flex items-center gap-3">
              <Button
                type="submit"
                variant="primary"
                loading={submitting}
                disabled={!form.name.trim() || !draft || submitting || status !== 'success'}
              >
                {t('common.save')}
              </Button>
              {!me ? (
                <span className="text-[0.86rem] text-muted-foreground">
                  {t('profile.notSet')}
                </span>
              ) : null}
            </div>
          </form>
        </section>
      ) : null}
    </div>
  )
}
