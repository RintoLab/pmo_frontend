import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ChevronDown, FolderKanban, Plus } from 'lucide-react'
import { ApiError } from '@/api/errors'
import { createProject, listProjects } from '@/api/projects'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field, TextArea, TextInput } from '@/components/ui/field'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Spinner } from '@/components/ui/spinner'
import { useAsync } from '@/hooks/useAsync'
import { useI18n } from '@/i18n/context'
import { slugify } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { ProjectCreateInput } from '@/types/api'

const emptyProjectForm: ProjectCreateInput = { name: '', slug: '', description: '' }

export function ProjectsMenu() {
  const { t } = useI18n()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [open, setOpen] = useState(false)
  const projectsQuery = useAsync(async (signal) => (await listProjects(signal)).data, [])
  const [createOpen, setCreateOpen] = useState(false)
  const [projectForm, setProjectForm] = useState<ProjectCreateInput>(emptyProjectForm)
  const [slugTouched, setSlugTouched] = useState(false)
  const [createBusy, setCreateBusy] = useState(false)
  const [createError, setCreateError] = useState<ApiError | null>(null)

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

  async function submitProject(event: React.FormEvent) {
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
      setOpen(false)
      void projectsQuery.reload()
      navigate(`/projects/${project.slug}`)
    } catch (error) {
      setCreateError(
        error instanceof ApiError
          ? error
          : new ApiError({
              status: 0,
              code: 'unknown',
              message: t('projects.createFailed'),
            }),
      )
    } finally {
      setCreateBusy(false)
    }
  }

  return (
    <Popover open={open} onOpenChange={(next) => {
      if (createBusy) return
      setOpen(next)
      if (next) {
        setCreateOpen(false)
        void projectsQuery.reload()
      }
    }}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={t('nav.projects')}
          title={t('nav.projects')}
          className={cn(
            'flex min-h-10 cursor-pointer items-center justify-center gap-2.5 rounded-md px-2 text-sm md:justify-start font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-heading focus-visible:outline-2 focus-visible:outline-ring data-[state=open]:bg-muted',
            /^\/projects\/[^/]+$/.test(pathname) && 'bg-primary-soft text-primary',
          )}
        >
          <FolderKanban aria-hidden className="size-4 shrink-0" />
          <span className="hidden md:inline">{t('nav.projects')}</span>
          <ChevronDown aria-hidden className="ml-auto hidden size-3.5 md:block" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="right"
        align="start"
        aria-label={t('nav.projects')}
        className="w-80 max-w-[calc(100vw-2rem)] max-h-[var(--radix-popover-content-available-height)] overflow-y-auto p-2"
      >
        {createOpen ? (
          <form
            id="nav-create-project-form"
            className="flex flex-col gap-3.5"
            onSubmit={submitProject}
          >
            <h2 className="px-0.5 font-semibold text-heading">{t('projects.new')}</h2>
            {createError ? <Alert variant="error">{createError.summary}</Alert> : null}
            <Field
              label={t('projects.form.name')}
              error={createError?.fieldErrors.name}
            >
              <TextInput
                value={projectForm.name}
                onChange={(event) => changeProjectName(event.target.value)}
                placeholder={t('projects.form.namePlaceholder')}
                required
                autoFocus
              />
            </Field>
            <Field
              label={t('projects.form.slug')}
              hint={t('projects.form.slugHint')}
              error={createError?.fieldErrors.slug}
            >
              <TextInput
                value={projectForm.slug.toUpperCase()}
                onChange={(event) => {
                  setSlugTouched(true)
                  setProjectForm((previous) => ({
                    ...previous,
                    slug: event.target.value.toLowerCase(),
                  }))
                }}
                pattern="^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$"
                placeholder="pmo"
                required
              />
            </Field>
            <Field
              label={t('projects.form.description')}
              hint={t('projects.form.descriptionHint')}
              error={createError?.fieldErrors.description}
            >
              <TextArea
                value={projectForm.description}
                onChange={(event) =>
                  setProjectForm((previous) => ({
                    ...previous,
                    description: event.target.value,
                  }))
                }
                rows={4}
                placeholder={t('projects.form.descriptionPlaceholder')}
                required
              />
            </Field>
            <div className="flex justify-end gap-2 border-t border-border pt-3">
              <Button disabled={createBusy} onClick={() => setCreateOpen(false)}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" variant="primary" loading={createBusy}>
                {t('common.create')}
              </Button>
            </div>
          </form>
        ) : (
          <>
            <div className="flex items-center justify-between px-2.5 py-2 text-xs font-semibold text-muted-foreground">
              <span>{t('projects.title')}</span>
              {projectsQuery.data ? <span>{projectsQuery.data.length}</span> : null}
            </div>
            {projectsQuery.error ? (
              <Alert variant="error" title={t('common.loadFailed')}>
                {projectsQuery.error.summary}
                <Button size="sm" className="mt-2" onClick={() => void projectsQuery.reload()}>
                  {t('common.retry')}
                </Button>
              </Alert>
            ) : null}
            {projectsQuery.status === 'loading' && !projectsQuery.data ? <Spinner /> : null}
            {projectsQuery.data?.length === 0 ? (
              <p className="px-2.5 py-4 text-sm text-muted-foreground">{t('projects.emptyTitle')}</p>
            ) : null}
            <div className="flex flex-col gap-0.5">
              {projectsQuery.data?.map((project) => {
                const current = pathname === `/projects/${project.slug}`
                return (
                  <Link
                    key={project.id}
                    to={`/projects/${project.slug}`}
                    onClick={() => setOpen(false)}
                    aria-current={current ? 'page' : undefined}
                    className={cn(
                      'flex items-start gap-2.5 rounded-md px-2.5 py-2.5 text-inherit no-underline transition-colors hover:bg-muted hover:no-underline focus-visible:outline-2 focus-visible:outline-ring',
                      current && 'bg-primary-soft text-primary',
                    )}
                  >
                    <FolderKanban aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{project.name}</span>
                      <code className="block text-xs uppercase text-muted-foreground">{project.slug}</code>
                      <span className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                        {project.description || t('common.noDescription')}
                      </span>
                    </span>
                    <Badge variant={project.status === 'active' ? 'success' : 'muted'}>
                      {project.status === 'active' ? t('status.active') : t('status.archived')}
                    </Badge>
                  </Link>
                )
              })}
            </div>
            <div className="mt-1 border-t border-border pt-1">
              <button
                type="button"
                onClick={openCreateProject}
                className="flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2.5 text-sm font-semibold text-primary hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
              >
                <Plus aria-hidden className="size-4" />
                {t('projects.new')}
              </button>
            </div>
          </>
        )}
      </PopoverContent>
    </Popover>
  )
}
