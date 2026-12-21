export type ExistingComposer = Readonly<{
  /** Changes on view switch or dock close/reopen, even when the session id and text match again. */
  generation: string | number
  sessionId: string
  /** Changes on any composer edit; text equality alone is not proof of unchanged input. */
  inputGeneration: number
  text: string
}>

export type ConfirmedBusinessLink = Readonly<{ href: string; targetKey: string; authorizationGeneration: number }>

export type ExistingDraftHost = {
  snapshot(): ExistingComposer | null
  append(expected: ExistingComposer, link: ConfirmedBusinessLink): boolean
}

export type OpenWithDraftRequest = {
  authorize(): Promise<ConfirmedBusinessLink | null>
  confirmAppend(): Promise<boolean>
}

export type DraftLinkMatch = string | ((targetKey: string) => boolean)

export type OpenWithDraftResult = 'prefilled' | 'unavailable' | 'cancelled' | 'changed'

export function sameComposer(a: ExistingComposer, b: ExistingComposer | null) {
  return b !== null && a.sessionId === b.sessionId && a.generation === b.generation &&
    a.inputGeneration === b.inputGeneration && a.text === b.text
}

function sameLink(a: ConfirmedBusinessLink, b: ConfirmedBusinessLink | null) {
  return b !== null && a.targetKey === b.targetKey && a.authorizationGeneration === b.authorizationGeneration && a.href === b.href
}

/** No composer creation, network write, structured references or message submission. */
export async function openWithDraft(host: ExistingDraftHost, request: OpenWithDraftRequest): Promise<OpenWithDraftResult> {
  const composer = host.snapshot()
  if (!composer) return 'unavailable'
  const before = await request.authorize()
  if (!before) return 'unavailable'
  if (!sameComposer(composer, host.snapshot())) return 'changed'
  if (composer.text.length > 0 && !await request.confirmAppend()) return 'cancelled'
  if (!sameComposer(composer, host.snapshot())) return 'changed'
  const after = await request.authorize()
  if (!sameLink(before, after) || !sameComposer(composer, host.snapshot())) return 'changed'
  return host.append(composer, before) ? 'prefilled' : 'changed'
}

export function removeBusinessPrefill(text: string, href: string): string {
  const start = text.lastIndexOf(href)
  if (start < 0) return text
  const end = start + href.length
  if ((start > 0 && !/\s/.test(text[start - 1])) || (end < text.length && !/\s/.test(text[end]))) return text
  const lineStart = start > 0 && text[start - 1] === '\n' ? start - 1 : start
  return text.slice(0, lineStart) + text.slice(end)
}

export function appendBusinessLink(text: string, link: string): string {
  if (!text) return link
  return text.endsWith('\n') ? text + link : `${text}\n${link}`
}
