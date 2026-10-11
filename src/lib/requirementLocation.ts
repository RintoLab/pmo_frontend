export function requirementHomeLocation(search: string, hash = '') {
  const params = new URLSearchParams(search)
  params.set('view', 'requirements')
  return { pathname: '/', search: `?${params}`, hash }
}
