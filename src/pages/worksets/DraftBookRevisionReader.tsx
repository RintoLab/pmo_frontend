import {
  createDraftBookDiscussion, draftBookRevisionPath, listDraftBookDiscussions, readDraftBookAttachment,
  readDraftBookExact, replyDraftBookDiscussion, setDraftBookDiscussionClosed, type DraftBookRevision,
} from '@/api/draftBookBusiness'
import { uploadDraftBookFile } from '@/api/draftBookUpload'
import { BusinessRevisionReader, type RevisionReaderProps } from '@/components/docs/BusinessRevisionReader'
import { useT } from '@/i18n/context'

type Props = Omit<RevisionReaderProps, 'document' | 'operations' | 'targetKey' | 'versionLabel'> & { document: DraftBookRevision }

export function DraftBookRevisionReader({ document, ...props }: Props) {
  const t = useT()
  const revision = document.revision
  return <BusinessRevisionReader {...props} document={document} targetKey={draftBookRevisionPath(revision)}
    versionLabel={t('worksets.version', { n: revision.version })} operations={{
      reread: async signal => (await readDraftBookExact(revision, revision.revisionId, signal)).revision,
      list: signal => listDraftBookDiscussions(revision, signal),
      create: (anchor, content) => createDraftBookDiscussion(revision, anchor, content),
      reply: (root, content) => replyDraftBookDiscussion(revision, root, content),
      setClosed: (root, closed) => setDraftBookDiscussionClosed(revision, root, closed),
      download: (id, signal, location) => readDraftBookAttachment(revision, id, signal, location),
      upload: root => (file, signal) => uploadDraftBookFile(revision.bookId, {
        document_id: revision.itemId, revision_id: revision.revisionId, ...(root ? { annotation_id: root } : {}),
      }, file, signal),
    }} />
}
