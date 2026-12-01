import { useContext } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { getProject } from '@/api/projects'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Archive, CircleDot, ClipboardList, ListTodo, Search, Settings } from 'lucide-react'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
import { WorkbenchLocation, WorkbenchPanel } from '@/components/layout/WorkbenchNavigation'
import { useAsync } from '@/hooks/useAsync'
import { useI18n } from '@/i18n/context'
import { cn } from '@/lib/utils'
import { ProjectSettingsTab } from '@/pages/projects/ProjectSettingsTab'
import { RequirementsTab } from '@/pages/requirements/RequirementsTab'

import { ProjectFactsTab } from '@/pages/knowledge/ProjectFactsTab'
import { ProjectTasksTab } from './ProjectTasksTab'

const PROJECT_TASK_PARAM = 'task'
const PROJECT_MENU = [
  { value: 'requirements', label: 'requirements.title', icon: ClipboardList },
  { value: 'tasks', label: 'project.tab.tasks', icon: ListTodo },
  { value: 'facts', label: 'knowledge.facts', icon: Search },
  { value: 'settings', label: 'project.tab.settings', icon: Settings },
] as const
type ProjectTab = (typeof PROJECT_MENU)[number]['value']

function parseProjectTab(value: string | null): ProjectTab {
  if (value && PROJECT_MENU.some((item) => item.value === value)) {
    return value as ProjectTab
  }
  return 'tasks'
}

export function ProjectDetailPage() {
  const { slug = '' } = useParams()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { t } = useI18n()
  const workbench = useContext(WorkbenchContext)
  const activeTab = parseProjectTab(searchParams.get('tab'))
  const nestedMenu = workbench !== null && (activeTab === 'settings' || activeTab === 'facts')
  const currentLabel = PROJECT_MENU.find(({ value }) => value === activeTab)?.label ?? 'project.tab.tasks'

  const projectQuery = useAsync(
    async (signal) => (await getProject(slug, signal)).data,
    [slug],
  )

  if (projectQuery.status === 'loading' && !projectQuery.data) {
    return (
      <div className="flex flex-col gap-5">
        <Spinner />
      </div>
    )
  }

  if (projectQuery.error && !projectQuery.data) {
    return (
      <div className="flex flex-col gap-5">
        <Alert variant="error" title={t('project.loadFailed')}>
          {projectQuery.error.summary}
          <div className="mt-2 flex gap-2">
            <Button size="sm" onClick={() => void projectQuery.reload()}>
              {t('common.retry')}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => workbench ? workbench.openProjectPicker() : navigate('/')}>
              {t('common.backToList')}
            </Button>
          </div>
        </Alert>
      </div>
    )
  }

  const project = projectQuery.data
  if (!project) return null

  const description = project.description?.trim() ?? ''

  return (
    <div className="flex min-w-0 flex-col gap-5">
      {workbench && !nestedMenu && <WorkbenchLocation title={project.name} depth={1} ancestors={[
        { label: t('nav.projects'), onSelect: workbench.openProjectPicker },
        { label: project.name, to: `/projects/${project.slug}` },
      ]} current={t(currentLabel)} />}
      <header className="flex min-w-0 flex-col gap-2">
        {!workbench && <Link to="/" className="text-xs text-muted-foreground">{t('projects.title')}</Link>}
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
          <h1 className="min-w-0 break-words font-[family-name:var(--ui)] text-xl leading-snug font-semibold tracking-tight text-heading [overflow-wrap:anywhere]">{project.name}</h1>
          <code className="max-w-full truncate text-xs text-muted-foreground" title={project.slug}>{project.slug}</code>
          <span className={cn('inline-flex items-center gap-1.5 text-xs text-muted-foreground', project.status === 'active' && 'text-success')}>
            {project.status === 'active' ? <CircleDot aria-hidden className="size-3" /> : <Archive aria-hidden className="size-3" />}
            {project.status === 'active' ? t('status.active') : t('status.archived')}
          </span>
        </div>
        {description ? (
          <p
            className="line-clamp-2 max-w-prose text-xs leading-relaxed text-muted-foreground"
            title={description}
          >
            {description}
          </p>
        ) : null}
      </header>

      {/* 项目空间聚焦任务拆解和项目配置；执行与排期统一在全局工作台处理。 */}
      <Tabs
        className="min-w-0 gap-5"
        value={activeTab}
        orientation="vertical"
        activationMode="manual"
        onValueChange={(value) => {
          workbench?.dismissMobilePanel()
          const tab = parseProjectTab(value)
          // push 历史，便于鼠标前进后退切视图；离开任务列表时清掉任务详情
          setSearchParams((prev) => {
            const next = new URLSearchParams(prev)
            if (tab === 'tasks') next.delete('tab')
            else next.set('tab', tab)
            if (tab !== 'tasks') next.delete(PROJECT_TASK_PARAM)
            if (tab !== 'facts') {
              for (const key of ['fact', 'evidence', 'facts', 'factQuery']) next.delete(key)
            }
            return next
          })
        }}
      >
        <WorkbenchPanel>
          <div hidden={nestedMenu}>
            <TabsList variant="menu" aria-label={t('project.tabsAria')}>
              {PROJECT_MENU.map(({ value, label, icon: Icon }) => <TabsTrigger key={value} value={value} variant="menu">
                <Icon aria-hidden />{t(label)}
              </TabsTrigger>)}
            </TabsList>
          </div>
        </WorkbenchPanel>

        <TabsContent value="tasks">
          <ProjectTasksTab key={project.id} project={project} />
        </TabsContent>

        <TabsContent value="requirements">
          <RequirementsTab key={project.id} project={project} />
        </TabsContent>

        <TabsContent value="facts">
          <ProjectFactsTab key={project.id} project={project} />
        </TabsContent>

        <TabsContent value="settings">
          <ProjectSettingsTab
            project={project}
            onProjectReload={projectQuery.reload}
          />
        </TabsContent>
      </Tabs>
    </div>
  )
}
