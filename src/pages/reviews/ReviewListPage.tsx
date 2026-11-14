import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { FileSearch, Plus } from 'lucide-react'
import { listProjects } from '@/api/projects'
import { createReview, listReviews } from '@/api/reviewCollections'
import { PageHeader } from '@/components/PageHeader'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Field, Select } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Modal } from '@/components/ui/modal'
import { Spinner } from '@/components/ui/spinner'
import { useAsync } from '@/hooks/useAsync'
import { useI18n } from '@/i18n/context'
import { ReviewForm } from './ReviewForm'

export function ReviewListPage() {
  const { t, locale } = useI18n()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const project = params.get('project') ?? ''
  const q = params.get('q') ?? ''
  const archived = params.get('archived') === 'true'
  const projects = useAsync(async (signal) => (await listProjects(signal)).data, [])
  const query = useAsync(async (signal) => (await listReviews({ project_slug: project, q, archived }, signal)).data, [project, q, archived])
  const [creating, setCreating] = useState(false)
  const [busy, setBusy] = useState(false)
  const [createProject, setCreateProject] = useState('')
  const activeProjects = (projects.data ?? []).filter((item) => item.status === 'active')
  const filterProjects = [...new Map([...(projects.data ?? []), ...(query.data ?? []).map((item) => item.project)].map((item) => [item.slug, item])).values()]

  function filter(key: string, value: string) {
    setParams((current) => {
      const next = new URLSearchParams(current)
      if (value) next.set(key, value); else next.delete(key)
      return next
    }, { replace: true })
  }

  return <div className="flex flex-col gap-5">
    <PageHeader title={t('reviews.title')} description={t('reviews.subtitle')} actions={
      <Button variant="primary" disabled={!activeProjects.length} onClick={() => { setCreateProject(activeProjects.find((item) => item.slug === project)?.slug ?? activeProjects[0]?.slug ?? ''); setCreating(true) }}><Plus className="size-4" />{t('reviews.new')}</Button>
    } />
    <div className="flex flex-wrap gap-3 rounded-xl border border-border bg-muted/30 p-3">
      <Select className="sm:w-60" aria-label={t('reviews.project')} value={project} onValueChange={(value) => filter('project', value)} options={[{ value: '', label: t('reviews.allProjects') }, ...filterProjects.map((item) => ({ value: item.slug, label: item.name }))]} />
      <Input className="min-w-48 flex-1" type="search" aria-label={t('reviews.search')} placeholder={t('reviews.search')} value={q} onChange={(e) => filter('q', e.target.value)} />
      <Select className="sm:w-40" aria-label={t('reviews.scope')} value={archived ? 'archived' : 'active'} onValueChange={(value) => filter('archived', value === 'archived' ? 'true' : '')} options={[{ value: 'active', label: t('reviews.active') }, { value: 'archived', label: t('reviews.archived') }]} />
    </div>
    {projects.error ? <Alert variant="error">{projects.error.summary}<Button size="sm" onClick={() => void projects.reload()}>{t('common.retry')}</Button></Alert> : null}
    {query.error ? <Alert variant="error">{query.error.summary}<Button size="sm" onClick={() => void query.reload()}>{t('common.retry')}</Button></Alert> : null}
    {query.status === 'loading' ? <Spinner /> : null}
    {query.status === 'success' && query.data.length === 0 ? <p className="rounded-xl border border-dashed border-border p-12 text-center text-muted-foreground">{t('reviews.empty')}</p> : null}
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {(query.data ?? []).map((review) => <Link key={review.id} to={`/reviews/${review.id}`} className="flex flex-col gap-3 rounded-xl border border-border bg-card p-5 text-inherit no-underline transition-colors hover:border-primary/50 hover:no-underline">
        <div className="flex items-center gap-2 text-sm text-muted-foreground"><FileSearch className="size-4" /><span>{review.project.name}</span>{review.archived_at ? <span className="ml-auto">{t('reviews.archived')}</span> : null}</div>
        <h2 className="break-words text-lg font-semibold">{review.title}</h2>
        <p className="line-clamp-3 whitespace-pre-wrap text-sm text-muted-foreground">{review.description || t('reviews.noDescription')}</p>
        <div className="mt-auto flex justify-between gap-2 text-xs text-muted-foreground"><span>{t('reviews.documentCount', { n: review.document_count })}</span><time dateTime={review.updated_at}>{new Date(review.updated_at).toLocaleString(locale)}</time></div>
      </Link>)}
    </div>
    <Modal open={creating} title={t('reviews.new')} onClose={() => { if (!busy) setCreating(false) }}>
      {creating ? <ReviewForm initial={{ title: '', description: '' }} disabled={!createProject} onBusyChange={setBusy} onCancel={() => setCreating(false)} onSubmit={async (input) => {
        const { data } = await createReview({ ...input, project_slug: createProject })
        navigate(`/reviews/${data.id}`)
      }}><Field label={t('reviews.project')}><Select value={createProject} onValueChange={setCreateProject} options={activeProjects.map((item) => ({ value: item.slug, label: item.name }))} /></Field></ReviewForm> : null}
    </Modal>
  </div>
}
