import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom'
import { AppShell } from '@/components/layout/AppShell'
import { AnnotationDemoPage } from '@/pages/demo/AnnotationDemoPage'
import { BoardDemoPage } from '@/pages/demo/BoardDemoPage'
import { DocumentListPage } from '@/pages/documents/DocumentListPage'
import { DocumentPage } from '@/pages/documents/DocumentPage'
import { ProposalReferencePage } from '@/pages/documents/ProposalReferencePage'
import { HomePage } from '@/pages/HomePage'
import { ConfirmationSessionProvider } from '@/pages/knowledge/ConfirmationSessionProvider'
import { HabitsPage, SkillsPage } from '@/pages/knowledge/HabitsPage'
import { ProjectDetailPage } from '@/pages/projects/ProjectDetailPage'
import { RequirementPage, RequirementsRedirect } from '@/pages/requirements/RequirementPage'
import { CredentialsPage } from '@/pages/settings/CredentialsPage'
import { NotificationsPage } from '@/pages/settings/notifications/NotificationsPage'
import { FeishuNotifyPage } from '@/pages/settings/notify/FeishuNotifyPage'
import { ProfilePage } from '@/pages/settings/ProfilePage'
import { PromptShortcutsPage } from '@/pages/settings/PromptShortcutsPage'
import { SettingsLayout } from '@/pages/settings/SettingsLayout'
import { PublishWebhooksPage } from '@/pages/settings/PublishWebhooksPage'
import { CalendarPage } from '@/pages/calendar/CalendarPage'
import { ConversationsPage } from '@/pages/conversations/ConversationsPage'
import { PlanningPage } from '@/pages/planning/PlanningPage'
import { WorksetListPage } from '@/pages/worksets/WorksetListPage'
import { WorksetPage } from '@/pages/worksets/WorksetPage'
import { LegacyWorksetRedirect } from '@/pages/worksets/LegacyWorksetRedirect'

export default function App() {
  return (
    <Routes>
      {/* Redirect before mounting the card provider so it consumes deep links only at the destination. */}
      <Route path="requirements" element={<RequirementsRedirect />} />
      <Route path="projects/:slug/requirements/:requirementId" element={<RequirementPage />} />
      <Route element={<ConfirmationSessionProvider><AppShell /></ConfirmationSessionProvider>}>
        <Route index element={<HomePage />} />
        {/* 临时：批注能力体验页（本地 mock，不持久化） */}
        <Route path="demo/annotations" element={<AnnotationDemoPage />} />
        {/* 临时：看板 backlog 列体验页（本地 mock，后端状态机就绪前） */}
        <Route path="demo/board" element={<BoardDemoPage />} />
        <Route path="documents" element={<DocumentListPage />} />
        <Route path="habits/:habitId?" element={<HabitsPage />} />
        <Route path="skills/:skillId?" element={<SkillsPage />} />
        <Route path="worksets" element={<WorksetListPage />} />
        <Route path="worksets/:worksetId" element={<WorksetPage />} />
        <Route path="worksets/:worksetId/documents/:documentId" element={<WorksetPage />} />
        <Route path="reviews/*" element={<LegacyWorksetRedirect />} />
        <Route path="documents/:docId" element={<DocumentPage />} />
        <Route
          path="documents/:docId/proposals/:proposalId"
          element={<ProposalReferencePage />}
        />
        <Route path="documents/:docId/review" element={<DocumentPage reviewMode />} />
        <Route path="projects" element={<Navigate to="/" replace />} />
        <Route path="projects/:slug" element={<ProjectDetailPage />} />
        <Route path="planning" element={<PlanningRoute />} />
        <Route path="calendar" element={<CalendarPage />} />
        <Route path="conversations" element={<ConversationsPage />} />
        <Route path="sessions" element={<Navigate to="/conversations" replace />} />
        {/* 旧路径兼容：项目下的文档阅读 → 顶层文档 */}
        <Route path="projects/:slug/documents/:docId" element={<LegacyDocumentRedirect />} />
        <Route path="settings" element={<SettingsLayout />}>
          <Route index element={<Navigate to="/settings/profile" replace />} />
          <Route path="profile" element={<ProfilePage />} />
          <Route path="actors" element={<Navigate to="/settings/profile" replace />} />
          <Route path="prompt-shortcuts" element={<PromptShortcutsPage />} />
          <Route path="credentials" element={<CredentialsPage />} />
          <Route path="publish-webhooks" element={<PublishWebhooksPage />} />
          <Route path="notifications" element={<NotificationsPage />} />
          <Route path="feishu-notify" element={<FeishuNotifyPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}

function PlanningRoute() {
  const { search } = useLocation()
  const legacyTab = new URLSearchParams(search).get('tab')
  return legacyTab === 'calendar'
    ? <Navigate to="/calendar" replace />
    : <PlanningPage />
}

function LegacyDocumentRedirect() {
  const { docId = '' } = useParams()
  return <Navigate to={`/documents/${docId}`} replace />
}
