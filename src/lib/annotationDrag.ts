import type { AnnotationRefInput } from '@/types/conversations'

/** 浏览器内拖拽批注引用使用的私有 MIME。 */
export const ANNOTATION_REF_DRAG_TYPE =
  'application/vnd.rinto.annotation-ref+json'

export type DraggedAnnotationRef = AnnotationRefInput & {
  preview?: string
  status?: string
}

type AnnotationDragPayload = {
  version: 1
  items: DraggedAnnotationRef[]
}

function validItem(value: unknown): value is DraggedAnnotationRef {
  if (!value || typeof value !== 'object') return false
  const item = value as Record<string, unknown>
  return (
    item.type === 'annotation' &&
    typeof item.id === 'string' &&
    item.id.length > 0 &&
    typeof item.document_id === 'string' &&
    item.document_id.length > 0
  )
}

export function writeAnnotationDrag(
  dataTransfer: DataTransfer,
  items: readonly DraggedAnnotationRef[],
): void {
  const unique = Array.from(new Map(items.map((item) => [item.id, item])).values())
  if (unique.length === 0) return
  const payload: AnnotationDragPayload = { version: 1, items: unique }
  dataTransfer.effectAllowed = 'copy'
  dataTransfer.setData(ANNOTATION_REF_DRAG_TYPE, JSON.stringify(payload))
  dataTransfer.setData(
    'text/plain',
    unique.map((item) => item.preview?.trim() || item.id).join('\n'),
  )

  // 原生拖拽影像只会截取鼠标下的 DOM 碎片（例如 <strong> 里的几个字），
  // 改用批注完整 quote，确保视觉反馈与实际 ref 范围一致。
  if (typeof document !== 'undefined' && dataTransfer.setDragImage) {
    const dragImage = document.createElement('div')
    const first = unique[0]
    const preview = first.preview?.trim() || first.id
    dragImage.textContent =
      unique.length > 1 ? `${preview} · +${unique.length - 1}` : preview
    Object.assign(dragImage.style, {
      position: 'fixed',
      left: '-10000px',
      top: '-10000px',
      width: 'min(360px, 70vw)',
      padding: '8px 12px',
      border: '1px solid var(--border)',
      borderRadius: '10px',
      background: 'var(--bg-elevated, var(--bg))',
      color: 'var(--text-h, currentColor)',
      boxShadow: '0 8px 24px rgba(0, 0, 0, 0.18)',
      fontSize: '13px',
      lineHeight: '1.45',
      whiteSpace: 'normal',
    })
    document.body.appendChild(dragImage)
    dataTransfer.setDragImage(dragImage, 18, 18)
    window.setTimeout(() => dragImage.remove(), 0)
  }
}

export function hasAnnotationDrag(dataTransfer: DataTransfer): boolean {
  return Array.from(dataTransfer.types).includes(ANNOTATION_REF_DRAG_TYPE)
}

export function readAnnotationDrag(
  dataTransfer: DataTransfer,
): DraggedAnnotationRef[] {
  try {
    const raw = dataTransfer.getData(ANNOTATION_REF_DRAG_TYPE)
    if (!raw) return []
    const payload = JSON.parse(raw) as Partial<AnnotationDragPayload>
    if (payload.version !== 1 || !Array.isArray(payload.items)) return []
    return Array.from(
      new Map(payload.items.filter(validItem).map((item) => [item.id, item])).values(),
    )
  } catch {
    return []
  }
}
