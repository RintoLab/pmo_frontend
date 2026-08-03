import { DEMO_ANNOTATION_DOC_ID } from '@/api/mock/documents'
import { DocumentPage } from '@/pages/documents/DocumentPage'

/**
 * 批注 + 话题体验页：直接复用文档页（本地 mock，不落库）。
 * 右栏：批注 tab（原有能力）+ 话题 tab（多轮对话）。
 */
export function AnnotationDemoPage() {
  return <DocumentPage forcedDocId={DEMO_ANNOTATION_DOC_ID} />
}
