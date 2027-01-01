export function isDocumentWorkspacePath(pathname: string): boolean {
  if (pathname === '/demo/annotations') return true
  if (!pathname.startsWith('/documents/')) return false
  const segments = pathname.slice('/documents/'.length).split('/').filter(Boolean)
  return segments.length === 1 || (segments.length === 2 && segments[1] === 'review')
}

export function classifyAppShellPath(pathname: string, search = '') {
  const isWorksetList = pathname === '/worksets' || pathname === '/worksets/'
  // Keep the same Outlet parent across book routes so the directory and creation focus survive.
  const isWorksetDocument = /^\/worksets\/[^/]+\/documents\/[^/]+\/?$/.test(pathname)
  const isPrototype = /^\/worksets\/[^/]+\/prototypes\/[^/]+\/?$/.test(pathname)
  const isPlanning = pathname === '/planning'
  const isRequirementList = pathname === '/'
  const isRequirementDetail = /^\/requirements\/[^/]+\/?$/.test(pathname)
  const isCaseDetail = /^\/cases\/[^/]+\/?$/.test(pathname)
  const factParams = pathname === '/facts' || pathname === '/facts/' ? new URLSearchParams(search) : null
  const isKnowledgeRecord = /^\/habits\/[^/]+\/?$/.test(pathname) ||
    Boolean(factParams?.get('fact'))
  const isLibraryList = /^\/(habits|facts|cases)\/?$/.test(pathname) && !isKnowledgeRecord
  const isFullBleed = isRequirementList || isRequirementDetail || isLibraryList || isKnowledgeRecord || isCaseDetail ||
    isDocumentWorkspacePath(pathname) || /^\/conversations\/?$/.test(pathname)
  return {
    isWorksetList,
    isWorksetDocument,
    isPrototype,
    isPlanning,
    isRequirementList,
    isRequirementDetail,
    isCaseDetail,
    isKnowledgeRecord,
    isFullBleed,
    usesWrappedOutlet: !isFullBleed && !isWorksetList,
    isFullHeightMain: isFullBleed || isPrototype || isWorksetDocument,
  }
}
