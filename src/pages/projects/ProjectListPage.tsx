import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { createProject, listProjects } from '@/api/projects'
import { ApiError } from '@/api/errors'
import { PageHeader } from '@/components/PageHeader'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/EmptyState'
import { Field, TextArea, TextInput } from '@/components/ui/Field'
import { Modal } from '@/components/ui/Modal'
import { Spinner } from '@/components/ui/Spinner'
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
    <div className="page">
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
          <div style={{ marginTop: 8 }}>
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
        <div className="card-grid">
          {data.map((project) => (
            <Link
              key={project.id}
              to={`/projects/${project.slug}`}
              className="project-card"
            >
              <div className="project-card-top">
                <h2>{project.name}</h2>
                <span className={`badge badge-${project.status}`}>
                  {project.status === 'active' ? t('status.active') : t('status.archived')}
                </span>
              </div>
              <code className="slug">{project.slug}</code>
              <p className="clamp-2">{project.description || t('common.noDescription')}</p>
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
        <form id="create-project-form" className="form-stack" onSubmit={onSubmit}>
          {formError ? (
            <Alert variant="error">{formError.summary}</Alert>
          ) : null}
          <Field
            label={t('projects.form.name')}
            htmlFor="project-name"
            error={formError?.fieldErrors.name}
          >
            <TextInput
              id="project-name"
              value={form.name}
              onChange={(e) => onNameChange(e.target.value)}
              placeholder={t('projects.form.namePlaceholder')}
              required
              autoFocus
            />
          </Field>
          <Field
            label={t('projects.form.slug')}
            htmlFor="project-slug"
            hint={t('projects.form.slugHint')}
            error={formError?.fieldErrors.slug}
          >
            <TextInput
              id="project-slug"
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
            htmlFor="project-description"
            hint={t('projects.form.descriptionHint')}
            error={formError?.fieldErrors.description}
          >
            <TextArea
              id="project-description"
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
