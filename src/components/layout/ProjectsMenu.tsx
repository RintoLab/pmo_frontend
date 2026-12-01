import { useRef, useState, type FormEvent } from 'react'
import { NavLink, useNavigate } from 'react-router-dom'
import { ChevronRight, FolderKanban, Plus } from 'lucide-react'
import { ApiError } from '@/api/errors'
import { createProject } from '@/api/projects'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field, TextArea, TextInput } from '@/components/ui/field'
import { Modal } from '@/components/ui/modal'
import { Spinner } from '@/components/ui/spinner'
import type { useAsync } from '@/hooks/useAsync'
import { useI18n } from '@/i18n/context'
import { slugify } from '@/lib/format'
import type { ProjectSummary, ProjectCreateInput } from '@/types/api'

const emptyProjectForm: ProjectCreateInput = { name: '', slug: '', description: '' }

export function ProjectsMenu({ projectsQuery, onChoose }: {
  projectsQuery: ReturnType<typeof useAsync<ProjectSummary[]>>
  onChoose: () => void
}) {
  const { t } = useI18n()
  const navigate = useNavigate()
  const [createOpen, setCreateOpen] = useState(false)
  const [projectForm, setProjectForm] = useState<ProjectCreateInput>(emptyProjectForm)
  const [slugTouched, setSlugTouched] = useState(false)
  const [createBusy, setCreateBusy] = useState(false)
  const [createError, setCreateError] = useState<ApiError | null>(null)
  const newButton = useRef<HTMLButtonElement>(null)

  function openCreateProject() {
    setProjectForm(emptyProjectForm)
    setSlugTouched(false)
    setCreateError(null)
    setCreateOpen(true)
  }

  function changeProjectName(name: string) {
    setProjectForm((previous) => ({
      ...previous,
      name,
      slug: slugTouched ? previous.slug : slugify(name),
    }))
  }

  async function submitProject(event: FormEvent) {
    event.preventDefault()
    if (createBusy) return
    setCreateBusy(true)
    setCreateError(null)
    try {
      const { data: project } = await createProject({
        name: projectForm.name.trim(),
        slug: projectForm.slug.trim(),
        description: projectForm.description.trim(),
      })
      setCreateOpen(false)
      void projectsQuery.reload()
      onChoose()
      navigate(`/projects/${project.slug}`)
    } catch (error) {
      setCreateError(error instanceof ApiError ? error : new ApiError({
        status: 0,
        code: 'unknown',
        message: t('projects.createFailed'),
      }))
    } finally {
      setCreateBusy(false)
    }
  }

  return <div className="px-2 pb-3">
    {projectsQuery.error && <Alert variant="error" title={t('common.loadFailed')}>
      {projectsQuery.error.summary}
      <Button size="sm" className="mt-2" onClick={() => void projectsQuery.reload()}>{t('common.retry')}</Button>
    </Alert>}
    {projectsQuery.status === 'loading' && !projectsQuery.data && <Spinner />}
    {projectsQuery.data?.length === 0 && <p className="px-2 py-4 text-muted-foreground">{t('projects.emptyTitle')}</p>}
    <nav aria-label={t('nav.projects')} className="my-1 flex flex-col gap-0.5">
      {projectsQuery.data?.map((project) => <NavLink key={project.id} to={`/projects/${project.slug}`} end onClick={(event) => {
        if (!(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) onChoose()
      }} className="workbench-filter items-start py-2">
        <FolderKanban aria-hidden className="mt-0.5 text-primary" />
        <span className="min-w-0 flex-1">
          <span className="block break-words font-semibold">{project.name}</span>
          <code className="block truncate text-xs uppercase text-muted-foreground">{project.slug}</code>
          <span className="mt-1 line-clamp-2 break-words text-xs text-muted-foreground">{project.description || t('common.noDescription')}</span>
          <Badge className="mt-1" variant={project.status === 'active' ? 'success' : 'muted'}>
            {project.status === 'active' ? t('status.active') : t('status.archived')}
          </Badge>
        </span>
        <ChevronRight aria-hidden className="mt-0.5" />
      </NavLink>)}
    </nav>
    <div className="mt-1 border-t border-border pt-1">
      <Button ref={newButton} variant="ghost" className="w-full justify-start" onClick={openCreateProject}>
        <Plus aria-hidden className="size-4" />{t('projects.new')}
      </Button>
    </div>
    <Modal open={createOpen} title={t('projects.new')} onClose={() => { if (!createBusy) setCreateOpen(false) }}
      onCloseAutoFocus={(event) => { if (newButton.current) { event.preventDefault(); newButton.current.focus() } }}>
      <form className="flex flex-col gap-3.5" onSubmit={(event) => void submitProject(event)}>
        {createError && <Alert variant="error">{createError.summary}</Alert>}
        <Field label={t('projects.form.name')} error={createError?.fieldErrors.name}>
          <TextInput value={projectForm.name} onChange={(event) => changeProjectName(event.target.value)} placeholder={t('projects.form.namePlaceholder')} required />
        </Field>
        <Field label={t('projects.form.slug')} hint={t('projects.form.slugHint')} error={createError?.fieldErrors.slug}>
          <TextInput value={projectForm.slug.toUpperCase()} onChange={(event) => {
            setSlugTouched(true)
            setProjectForm((previous) => ({ ...previous, slug: event.target.value.toLowerCase() }))
          }} pattern="^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$" placeholder="pmo" required />
        </Field>
        <Field label={t('projects.form.description')} hint={t('projects.form.descriptionHint')} error={createError?.fieldErrors.description}>
          <TextArea value={projectForm.description} onChange={(event) => {
            setProjectForm((previous) => ({ ...previous, description: event.target.value }))
          }} rows={4} placeholder={t('projects.form.descriptionPlaceholder')} required />
        </Field>
        <div className="flex justify-end gap-2 border-t border-border pt-3">
          <Button disabled={createBusy} onClick={() => setCreateOpen(false)}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" loading={createBusy}>{t('common.create')}</Button>
        </div>
      </form>
    </Modal>
  </div>
}
