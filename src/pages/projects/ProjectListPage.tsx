import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { createProject, listProjects } from '@/api/projects'
import { ApiError } from '@/api/errors'
import { PageHeader } from '@/components/PageHeader'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Field, TextArea, TextInput } from '@/components/ui/field'
import { Modal } from '@/components/ui/modal'
import { Spinner } from '@/components/ui/spinner'
import { useAsync } from '@/hooks/useAsync'
import { useI18n } from '@/i18n/context'
import { slugify } from '@/lib/format'
import type { ProjectCreateInput } from '@/types/api'

const emptyForm: ProjectCreateInput = {
  name: '',
  slug: '',
  description: '',
}

export function ProjectListPage() {
  const navigate = useNavigate()
  const { t } = useI18n()
  const { status, data, error, reload } = useAsync(
    async (signal) => (await listProjects(signal)).data,
    [],
  )

  const [open, setOpen] = useState(false)
  const [form, setForm] = useState<ProjectCreateInput>(emptyForm)
  const [slugTouched, setSlugTouched] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState<ApiError | null>(null)

  function openCreate() {
    setForm(emptyForm)
    setSlugTouched(false)
    setFormError(null)
    setOpen(true)
  }

  function onNameChange(name: string) {
    setForm((prev) => ({
      ...prev,
      name,
      slug: slugTouched ? prev.slug : slugify(name),
    }))
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSubmitting(true)
    setFormError(null)
    try {
      const { data: project } = await createProject({
        name: form.name.trim(),
        slug: form.slug.trim(),
        description: form.description.trim(),
      })
      setOpen(false)
      navigate(`/projects/${project.slug}`)
    } catch (err) {
      setFormError(err instanceof ApiError ? err : new ApiError({
        status: 0,
        code: 'unknown',
        message: t('projects.createFailed'),
      }))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={t('projects.title')}
        description={t('projects.desc')}
        actions={
          <Button variant="primary" onClick={openCreate}>
            {t('projects.new')}
          </Button>
        }
      />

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

      {data && data.length === 0 ? (
        <EmptyState
          title={t('projects.emptyTitle')}
          description={t('projects.emptyDesc')}
          action={
            <Button variant="primary" onClick={openCreate}>
              {t('projects.new')}
            </Button>
          }
        />
      ) : null}

      {data && data.length > 0 ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3.5">
          {data.map((project) => (
            <Link
              key={project.id}
              to={`/projects/${project.slug}`}
              className="flex flex-col gap-2 rounded-lg border border-border bg-card p-[18px] text-inherit no-underline shadow-card transition hover:-translate-y-px hover:border-primary hover:no-underline"
            >
              <div className="flex items-start justify-between gap-2">
                <h2 className="text-[1.15rem]">{project.name}</h2>
                <Badge variant={project.status === 'active' ? 'success' : 'muted'}>
                  {project.status === 'active' ? t('status.active') : t('status.archived')}
                </Badge>
              </div>
              <code className="w-fit rounded bg-muted px-1.5 py-0.5 text-[0.86em] text-muted-foreground uppercase">
                {project.slug}
              </code>
              <p className="line-clamp-2 text-muted-foreground">{project.description || t('common.noDescription')}</p>
            </Link>
          ))}
        </div>
      ) : null}

      <Modal
        open={open}
        title={t('projects.new')}
        onClose={() => !submitting && setOpen(false)}
        footer={
          <>
            <Button onClick={() => setOpen(false)} disabled={submitting}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              loading={submitting}
              onClick={(e) => {
                e.preventDefault()
                const formEl = document.getElementById('create-project-form') as HTMLFormElement | null
                formEl?.requestSubmit()
              }}
            >
              {t('common.create')}
            </Button>
          </>
        }
      >
        <form id="create-project-form" className="flex flex-col gap-3.5" onSubmit={onSubmit}>
          {formError ? (
            <Alert variant="error">{formError.summary}</Alert>
          ) : null}
          <Field
            label={t('projects.form.name')}
            error={formError?.fieldErrors.name}
          >
            <TextInput
              value={form.name}
              onChange={(e) => onNameChange(e.target.value)}
              placeholder={t('projects.form.namePlaceholder')}
              required
              autoFocus
            />
          </Field>
          <Field
            label={t('projects.form.slug')}
            hint={t('projects.form.slugHint')}
            error={formError?.fieldErrors.slug}
          >
            <TextInput
              value={form.slug.toUpperCase()}
              onChange={(e) => {
                setSlugTouched(true)
                setForm((prev) => ({ ...prev, slug: e.target.value.toLowerCase() }))
              }}
              pattern="^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$"
              placeholder="pmo"
              required
            />
          </Field>
          <Field
            label={t('projects.form.description')}
            hint={t('projects.form.descriptionHint')}
            error={formError?.fieldErrors.description}
          >
            <TextArea
              value={form.description}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, description: e.target.value }))
              }
              rows={4}
              placeholder={t('projects.form.descriptionPlaceholder')}
              required
            />
          </Field>
        </form>
      </Modal>
    </div>
  )
}
