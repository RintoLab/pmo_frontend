import { Navigate, Route, Routes } from 'react-router-dom'
import { AppShell } from '@/components/layout/AppShell'
import { DocumentPage } from '@/pages/projects/DocumentPage'
import { ProjectDetailPage } from '@/pages/projects/ProjectDetailPage'
import { ProjectListPage } from '@/pages/projects/ProjectListPage'
import { ActorsPage } from '@/pages/settings/ActorsPage'
import { CredentialsPage } from '@/pages/settings/CredentialsPage'
import { SettingsLayout } from '@/pages/settings/SettingsLayout'

export default function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Navigate to="/projects" replace />} />
        <Route path="projects" element={<ProjectListPage />} />
        <Route path="projects/:slug" element={<ProjectDetailPage />} />
        <Route path="projects/:slug/documents/:docId" element={<DocumentPage />} />
        <Route path="settings" element={<SettingsLayout />}>
          <Route index element={<Navigate to="/settings/actors" replace />} />
          <Route path="actors" element={<ActorsPage />} />
          <Route path="credentials" element={<CredentialsPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/projects" replace />} />
      </Route>
    </Routes>
  )
}
