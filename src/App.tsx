import { Navigate, Route, Routes, useParams } from 'react-router-dom'
import { AppShell } from '@/components/layout/AppShell'
import { DocumentListPage } from '@/pages/documents/DocumentListPage'
import { DocumentPage } from '@/pages/documents/DocumentPage'
import { HomePage } from '@/pages/HomePage'
import { ProjectDetailPage } from '@/pages/projects/ProjectDetailPage'
import { ProjectListPage } from '@/pages/projects/ProjectListPage'
import { ActorsPage } from '@/pages/settings/ActorsPage'
import { CredentialsPage } from '@/pages/settings/CredentialsPage'
import { SettingsLayout } from '@/pages/settings/SettingsLayout'

export default function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<HomePage />} />
        <Route path="documents" element={<DocumentListPage />} />
        <Route path="documents/:docId" element={<DocumentPage />} />
        <Route path="projects" element={<ProjectListPage />} />
        <Route path="projects/:slug" element={<ProjectDetailPage />} />
        {/* 旧路径兼容：项目下的文档阅读 → 顶层文档 */}
        <Route path="projects/:slug/documents/:docId" element={<LegacyDocumentRedirect />} />
        <Route path="settings" element={<SettingsLayout />}>
          <Route index element={<Navigate to="/settings/actors" replace />} />
          <Route path="actors" element={<ActorsPage />} />
          <Route path="credentials" element={<CredentialsPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}

function LegacyDocumentRedirect() {
  const { docId = '' } = useParams()
  return <Navigate to={`/documents/${docId}`} replace />
}
