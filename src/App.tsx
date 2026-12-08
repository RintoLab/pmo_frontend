import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom'
import { GlobalSearch } from '@/components/GlobalSearch'
import { AppShell } from '@/components/layout/AppShell'
import { AnnotationDemoPage } from '@/pages/demo/AnnotationDemoPage'
import { BoardDemoPage } from '@/pages/demo/BoardDemoPage'
import { DocumentListPage } from '@/pages/documents/DocumentListPage'
import { DocumentPage } from '@/pages/documents/DocumentPage'
import { ProposalReferencePage } from '@/pages/documents/ProposalReferencePage'
import { StableReferencePage } from '@/pages/StableReferencePage'
import { RequirementWorkspace } from '@/pages/requirements/RequirementWorkspace'
import { HabitsPage } from '@/pages/knowledge/HabitsPage'
import { SkillsPage } from '@/pages/knowledge/SkillsPage'
import { FactsPage } from '@/pages/knowledge/FactsPage'
import { RequirementReferencePage } from '@/pages/requirements/RequirementReferencePage'
import { RequirementPage, RequirementsRedirect } from '@/pages/requirements/RequirementPage'
import { McpTokensPage } from '@/pages/settings/mcp-tokens/McpTokensPage'
import { NotificationsPage } from '@/pages/notifications/NotificationsPage'
import { ProfilePage } from '@/pages/settings/ProfilePage'
import { PromptShortcutsPage } from '@/pages/settings/PromptShortcutsPage'
import { SettingsLayout } from '@/pages/settings/SettingsLayout'
import { ConversationsPage } from '@/pages/conversations/ConversationsPage'
import { PlanningPage } from '@/pages/planning/PlanningPage'
import { WorksetListPage } from '@/pages/worksets/WorksetListPage'
import { WorksetPage } from '@/pages/worksets/WorksetPage'
import { LegacyWorksetRedirect } from '@/pages/worksets/LegacyWorksetRedirect'

export default function App() {
  return (
    <GlobalSearch><Routes>
      <Route path="r/*" element={<StableReferencePage />} />
      {/* Redirect before mounting the card provider so it consumes deep links only at the destination. */}
      <Route path="requirements" element={<RequirementsRedirect />} />
      <Route path="projects/:slug/requirements/:requirementId" element={<RequirementPage />} />
      <Route path="projects" element={<Navigate to="/" replace />} />
      <Route path="projects/:slug" element={<Navigate to="/" replace />} />
      <Route path="projects/:slug/documents/:docId" element={<LegacyDocumentRedirect />} />
      <Route element={<AppShell />}>
        <Route element={<RequirementWorkspace />}>
          <Route index element={null} />
          <Route path="requirements/:requirementId" element={<RequirementReferencePage />} />
        </Route>
        {/* 临时：批注能力体验页（本地 mock，不持久化） */}
        <Route path="demo/annotations" element={<AnnotationDemoPage />} />
        {/* 临时：看板 backlog 列体验页（本地 mock，后端状态机就绪前） */}
        <Route path="demo/board" element={<BoardDemoPage />} />
        <Route path="documents" element={<DocumentListPage />} />
        <Route path="habits/:habitId?" element={<HabitsPage />} />
        <Route path="skills/:skillId?" element={<SkillsPage />} />
        <Route path="worksets" element={<WorksetListPage />} />
        <Route path="worksets/:worksetId" element={<LegacyDraftBookRedirect />} />
        <Route path="draft-books/:worksetId" element={<WorksetPage />} />
        <Route path="worksets/:worksetId/documents/:documentId" element={<WorksetPage />} />
        <Route path="worksets/:worksetId/prototypes/:prototypeId" element={<WorksetPage />} />
        <Route path="reviews/*" element={<LegacyWorksetRedirect />} />
        <Route path="documents/:docId" element={<DocumentPage />} />
        <Route
          path="documents/:docId/proposals/:proposalId"
          element={<ProposalReferencePage />}
        />
        <Route path="documents/:docId/review" element={<DocumentPage reviewMode />} />
        <Route path="facts" element={<FactsPage />} />
        <Route path="planning" element={<PlanningRoute />} />
        <Route path="calendar" element={<PlanningRoute calendar />} />
        <Route path="conversations" element={<ConversationsPage />} />
        <Route path="sessions" element={<Navigate to="/conversations" replace />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="settings/notifications" element={<LegacyNotificationsRedirect />} />
        <Route path="settings/publish-webhooks" element={<LegacyNotificationsRedirect section="publish-webhooks" />} />
        <Route path="settings/feishu-notify" element={<LegacyNotificationsRedirect section="feishu-notify" />} />
        <Route path="settings" element={<SettingsLayout />}>
          <Route index element={<Navigate to="/settings/profile" replace />} />
          <Route path="profile" element={<ProfilePage />} />
          <Route path="actors" element={<Navigate to="/settings/profile" replace />} />
          <Route path="prompt-shortcuts" element={<PromptShortcutsPage />} />
          <Route path="mcp-tokens" element={<McpTokensPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes></GlobalSearch>
  )
}

function LegacyNotificationsRedirect({ section }: { section?: 'feishu-notify' | 'publish-webhooks' }) {
  const { search, hash } = useLocation()
  if (!section) return <Navigate to={{ pathname: '/notifications', search, hash }} replace />
  const params = new URLSearchParams(search)
  params.set('tab', 'targets')
  return <Navigate to={{ pathname: '/notifications', search: `?${params}`, hash: hash || `#${section}` }} replace />
}

function PlanningRoute({ calendar = false }: { calendar?: boolean }) {
  const { search, hash } = useLocation()
  const params = new URLSearchParams(search)
  if (calendar || params.has('project')) {
    params.delete('project')
    if (calendar) params.set('tab', 'calendar')
    return <Navigate to={{ pathname: '/planning', search: params.toString(), hash }} replace />
  }
  return <PlanningPage />
}

function LegacyDraftBookRedirect() {
  const { worksetId = '' } = useParams()
  const { search, hash } = useLocation()
  return <Navigate to={{ pathname: `/draft-books/${encodeURIComponent(worksetId)}`, search, hash }} replace />
}

function LegacyDocumentRedirect() {
  const { docId = '' } = useParams()
  const { search, hash } = useLocation()
  return <Navigate to={{ pathname: `/documents/${encodeURIComponent(docId)}`, search, hash }} replace />
}
