import { useEffect, type RefCallback } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ApiError } from '@/api/errors'
import { draftBookRevisionPath, readDraftBookCurrent, readDraftBookExact } from '@/api/draftBookBusiness'
import { getRevisionAnnotation } from '@/api/revisionDiscussion'
import { useBusinessDraftChat } from '@/hooks/BusinessDraftChatContext'
import { useDraftBookWorkspace } from '@/hooks/draftBookWorkspace'
import { readChainProblem } from '@/lib/businessRevision'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { useAsync } from '@/hooks/useAsync'
import { useI18n } from '@/i18n/context'
import { DraftBookBusinessPanel } from './DraftBookBusinessPanel'

type DocumentPanelProps = {
  worksetId: string
  archived: boolean
  headingRef?: RefCallback<HTMLHeadingElement>
  outlineTarget?: HTMLElement | null
  onOutlineJump?: () => void
  onSaved: () => Promise<void>
}

export function WorksetDocumentPanel(props: DocumentPanelProps & { documentId: string }) {
  const [params] = useSearchParams()
  const revisionId = params.get('revision')
  const rootId = params.get('annotation') ?? undefined
  return (
    <ReadWorksetDocument
      {...props}
      key={JSON.stringify([props.worksetId, props.documentId, revisionId, rootId])}
      revisionId={revisionId}
      rootId={rootId}
    />
  )
}

function ReadWorksetDocument(
  props: DocumentPanelProps & { documentId: string; revisionId: string | null; rootId?: string },
) {
  const { t } = useI18n()
  const { worksetId, documentId, revisionId, rootId } = props
  const chat = useBusinessDraftChat()
  const workspace = useDraftBookWorkspace()

  const query = useAsync(
    async (signal) => {
      const target = { bookId: worksetId, itemId: documentId }
      if (revisionId === null) return readDraftBookCurrent(target, signal)
      const exact = await readDraftBookExact(target, revisionId, signal)
      if (rootId !== undefined) {
        try {
          await getRevisionAnnotation(exact.contentRef, rootId, signal)
        } catch (error) {
          if (error instanceof ApiError && (error.status === 403 || error.status === 404)) {
            throw new ApiError({
              status: 404,
              code: 'root_unavailable',
              message: t('draftBusiness.rootUnavailable'),
            })
          }
          throw error
        }
      }
      return exact
    },
    [worksetId, documentId, revisionId, rootId],
    {
      clearOnError: true,
      onError: (error) => {
        if (error.code !== 'root_unavailable' && readChainProblem(error) === 'access-lost') {
          workspace?.loseAccess(error)
        }
      },
    },
  )

  useEffect(() => {
    if (!query.error || readChainProblem(query.error) !== 'access-lost' || (rootId !== undefined && query.error.status !== 401)) {
      return
    }
    const id = query.data?.revision.revisionId ?? revisionId
    if (id && [worksetId, documentId, id].every((value) => /^[A-Za-z0-9_-]+$/.test(value))) {
      chat?.clearDraftLink(draftBookRevisionPath({ bookId: worksetId, itemId: documentId, revisionId: id }))
    }
  }, [chat, worksetId, documentId, revisionId, rootId, query.data, query.error])

  if (query.error) {
    return (
      <div className="p-6">
        <Alert variant="error">
          {query.error.summary}
          <Button onClick={() => void query.reload()}>{t('common.retry')}</Button>
        </Alert>
      </div>
    )
  }
  if (query.status !== 'success') return <Spinner />
  const snapshot = query.data
  return (
    <DraftBookBusinessPanel
      {...props}
      key={snapshot.revision.revisionId}
      snapshot={snapshot}
      fixed={revisionId !== null}
      rootId={rootId}
      onReload={query.reload}
    />
  )
}
