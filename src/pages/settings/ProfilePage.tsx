import { useEffect, useMemo, useState } from 'react'
import { createActor, listActors, updateActor } from '@/api/actors'
import { ApiError } from '@/api/errors'
import { PageHeader } from '@/components/PageHeader'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Field, TextArea, TextInput } from '@/components/ui/field'
import { Spinner } from '@/components/ui/spinner'
import { useAsync } from '@/hooks/useAsync'
import { pickDefaultActors } from '@/lib/conversations'
import { useI18n } from '@/i18n/context'

type ProfileForm = {
  name: string
  description: string
}

const emptyProfile = (): ProfileForm => ({
  name: '',
  description: '',
})

type Banner = { variant: 'success' | 'error'; text: string }

export function ProfilePage() {
  const { t } = useI18n()
  const { status, data, error, reload } = useAsync(
    async (signal) => (await listActors(signal)).data,
    [],
  )

  const [form, setForm] = useState<ProfileForm>(emptyProfile())
  const [formError, setFormError] = useState<ApiError | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [banner, setBanner] = useState<Banner | null>(null)

  const me = useMemo(() => pickDefaultActors(data ?? []).human, [data])

  // 列表刷新后，把当前用户资料同步进表单（未编辑时）
  useEffect(() => {
    if (dirty) return
    if (me) {
      setForm({
        name: me.name,
        description: me.description ?? '',
      })
    } else if (data) {
      setForm(emptyProfile())
    }
  }, [me, data, dirty])

  function updateForm(patch: Partial<ProfileForm>) {
    setForm((p) => ({ ...p, ...patch }))
    setDirty(true)
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSubmitting(true)
    setFormError(null)

    const name = form.name.trim()
    const description = form.description.trim() || null

    try {
      if (me) {
        await updateActor(me.id, {
          kind: 'human',
          name,
          description,
          enabled: true,
        })
      } else {
        await createActor({
          kind: 'human',
          name,
          description,
          enabled: true,
        })
      }
      setDirty(false)
      setBanner({ variant: 'success', text: t('profile.updated') })
      await reload()
    } catch (err) {
      setFormError(
        err instanceof ApiError
          ? err
          : new ApiError({ status: 0, code: 'unknown', message: t('common.saveFailed') }),
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title={t('profile.title')} description={t('profile.desc')} />

      {banner ? (
        <Alert variant={banner.variant} onClose={() => setBanner(null)}>
          {banner.text}
        </Alert>
      ) : null}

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

      {data ? (
        <section className="rounded-lg border border-border bg-card px-5 py-[18px] shadow-card">
          <form className="flex max-w-xl flex-col gap-3.5" onSubmit={onSubmit}>
            {formError ? <Alert variant="error">{formError.summary}</Alert> : null}

            <Field label={t('profile.displayName')} error={formError?.fieldErrors.name}>
              <TextInput
                value={form.name}
                onChange={(e) => updateForm({ name: e.target.value })}
                placeholder={t('profile.displayNamePlaceholder')}
                required
                autoFocus
              />
            </Field>

            <Field label={t('profile.bio')} error={formError?.fieldErrors.description}>
              <TextArea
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
                disabled={!form.name.trim() || (!dirty && !!me)}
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
