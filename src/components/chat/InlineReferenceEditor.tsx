import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  type ClipboardEvent,
  type KeyboardEvent,
} from 'react'
import type { ComposerResourceRef } from '@/components/chat/ResourceMentionMenu'
import { useT } from '@/i18n/context'
import { parseInlineRefs } from '@/lib/inlineRefs'
import { cn } from '@/lib/utils'

export type InlineReferenceEditorHandle = {
  focus: (options?: FocusOptions) => void
  getCaret: () => number
  setCaret: (index: number) => void
}

function serializedLength(node: Node): number {
  if (node instanceof Text) return node.data.length
  if (node instanceof HTMLElement && node.dataset.referenceToken) {
    return node.dataset.referenceToken.length
  }
  if (node instanceof HTMLBRElement) return 1
  let length = 0
  node.childNodes.forEach((child) => {
    length += serializedLength(child)
  })
  return length
}

function serialize(root: HTMLElement): string {
  let content = ''
  const append = (node: Node) => {
    if (node instanceof Text) {
      content += node.data
      return
    }
    if (node instanceof HTMLElement && node.dataset.referenceToken) {
      content += node.dataset.referenceToken
      return
    }
    if (node instanceof HTMLBRElement) {
      content += '\n'
      return
    }
    node.childNodes.forEach(append)
  }
  root.childNodes.forEach(append)
  return content
}

function caretIndex(root: HTMLElement): number {
  const selection = window.getSelection()
  if (!selection || selection.rangeCount === 0) return serialize(root).length
  const range = selection.getRangeAt(0)
  if (!root.contains(range.startContainer) && range.startContainer !== root) {
    return serialize(root).length
  }

  let total = 0
  let found = false
  const visit = (node: Node) => {
    if (found) return
    if (node === range.startContainer) {
      if (node instanceof Text) {
        total += Math.min(range.startOffset, node.data.length)
      } else {
        const children = Array.from(node.childNodes).slice(0, range.startOffset)
        total += children.reduce((sum, child) => sum + serializedLength(child), 0)
      }
      found = true
      return
    }
    if (node instanceof HTMLElement && node.dataset.referenceToken) {
      total += node.dataset.referenceToken.length
      return
    }
    if (node instanceof Text) {
      total += node.data.length
      return
    }
    if (node instanceof HTMLBRElement) {
      total += 1
      return
    }
    node.childNodes.forEach(visit)
  }
  visit(root)
  return total
}

function placeCaret(root: HTMLElement, targetIndex: number) {
  const selection = window.getSelection()
  if (!selection) return
  const range = document.createRange()
  let remaining = Math.max(0, targetIndex)
  let placed = false

  const children = Array.from(root.childNodes)
  for (let index = 0; index < children.length; index += 1) {
    const node = children[index]!
    const length = serializedLength(node)
    if (node instanceof Text && remaining <= length) {
      range.setStart(node, remaining)
      placed = true
      break
    }
    if (remaining < length) {
      // reference chip 是原子节点，token 内部的位置统一落在它后面。
      range.setStart(root, index + 1)
      placed = true
      break
    }
    if (remaining === 0) {
      range.setStart(root, index)
      placed = true
      break
    }
    remaining -= length
  }

  if (!placed) range.setStart(root, root.childNodes.length)
  range.collapse(true)
  selection.removeAllRanges()
  selection.addRange(range)
}

function insertPlainText(text: string) {
  const selection = window.getSelection()
  if (!selection || selection.rangeCount === 0) return
  const range = selection.getRangeAt(0)
  range.deleteContents()
  const node = document.createTextNode(text)
  range.insertNode(node)
  range.setStartAfter(node)
  range.collapse(true)
  selection.removeAllRanges()
  selection.addRange(range)
}

export const InlineReferenceEditor = forwardRef<
  InlineReferenceEditorHandle,
  {
    value: string
    refs: ComposerResourceRef[]
    disabled?: boolean
    placeholder?: string
    className?: string
    onChange: (value: string, caret: number) => void
    onClick?: (value: string, caret: number) => void
    onCaretMove?: (value: string, caret: number) => void
    onBlur?: () => void
    onRemoveRef?: (index: number) => void
    onPasteImages?: (files: File[]) => void
    onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void
  }
>(function InlineReferenceEditor(
  {
    value,
    refs,
    disabled,
    placeholder,
    className,
    onChange,
    onClick,
    onCaretMove,
    onBlur,
    onRemoveRef,
    onPasteImages,
    onKeyDown,
  },
  ref,
) {
  const t = useT()
  const rootRef = useRef<HTMLDivElement>(null)
  const renderedSignatureRef = useRef('')
  const removeRef = useRef(onRemoveRef)
  removeRef.current = onRemoveRef

  function emitChange() {
    const root = rootRef.current
    if (!root) return
    onChange(serialize(root), caretIndex(root))
  }

  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    const signature = refs.map((item) => `${item.key}:${item.title}`).join('|')
    if (serialize(root) === value && renderedSignatureRef.current === signature) return
    renderedSignatureRef.current = signature
    root.replaceChildren()
    for (const segment of parseInlineRefs(value)) {
      if (segment.type === 'text') {
        root.append(document.createTextNode(segment.content))
        continue
      }
      const resource = refs[segment.index]
      const chip = document.createElement('span')
      chip.contentEditable = 'false'
      chip.dataset.referenceToken = segment.token
      chip.dataset.referenceIndex = String(segment.index)
      chip.className =
        'mx-0.5 inline-flex max-w-52 items-center gap-1 rounded-md border border-primary/25 bg-primary-soft px-1.5 py-0.5 align-baseline text-[0.78rem] leading-tight text-heading'
      const kind = document.createElement('span')
      kind.className = 'shrink-0 font-semibold text-primary'
      const type = resource?.type ?? segment.label
      kind.textContent =
        type === 'document'
          ? t('conv.ref.document')
          : type === 'annotation'
            ? t('conv.ref.annotation')
            : type === 'project'
              ? t('conv.ref.project')
              : type === 'attachment'
                ? t('conv.ref.attachment')
                : t('conv.ref.resource')
      const title = document.createElement('span')
      title.className = 'truncate'
      title.textContent = resource?.title ?? segment.label
      chip.append(kind, title)
      if (resource && removeRef.current) {
        const remove = document.createElement('button')
        remove.type = 'button'
        remove.contentEditable = 'false'
        remove.className =
          'ml-0.5 cursor-pointer rounded-sm text-muted-foreground hover:text-destructive'
        remove.setAttribute('aria-label', t('conv.removeRef'))
        remove.title = t('conv.removeRef')
        remove.textContent = '×'
        remove.addEventListener('mousedown', (event) => event.preventDefault())
        remove.addEventListener('click', (event) => {
          event.preventDefault()
          event.stopPropagation()
          removeRef.current?.(segment.index)
        })
        chip.append(remove)
      }
      root.append(chip)
    }
  }, [value, refs, t])

  useImperativeHandle(ref, () => ({
    focus(options) {
      rootRef.current?.focus(options)
    },
    getCaret() {
      return rootRef.current ? caretIndex(rootRef.current) : value.length
    },
    setCaret(index) {
      const root = rootRef.current
      if (root) placeCaret(root, index)
    },
  }))

  function onPaste(event: ClipboardEvent<HTMLDivElement>) {
    event.preventDefault()
    const itemImages = Array.from(event.clipboardData.items)
      .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
      .map((item) => item.getAsFile())
      .filter((file): file is File => file !== null)
    const images = itemImages.length > 0
      ? itemImages
      : Array.from(event.clipboardData.files).filter((file) =>
          file.type.startsWith('image/'),
        )
    if (images.length > 0) onPasteImages?.(images)

    const text = event.clipboardData.getData('text/plain')
    if (text) {
      insertPlainText(text)
      emitChange()
    }
  }

  return (
    <div className="relative min-w-0 flex-1">
      {!value ? (
        <span className="pointer-events-none absolute inset-x-0 top-1.5 truncate text-[0.9rem] text-muted-foreground">
          {placeholder}
        </span>
      ) : null}
      <div
        ref={rootRef}
        role="textbox"
        aria-label={t('conv.composer.label')}
        aria-multiline="true"
        aria-disabled={disabled || undefined}
        contentEditable={!disabled}
        suppressContentEditableWarning
        className={cn(
          'max-h-28 min-h-[40px] overflow-y-auto whitespace-pre-wrap py-1.5 text-[0.9rem] leading-normal text-heading outline-none',
          disabled && 'cursor-not-allowed opacity-60',
          className,
        )}
        onInput={emitChange}
        onPaste={onPaste}
        onClick={() => {
          const root = rootRef.current
          if (root) onClick?.(serialize(root), caretIndex(root))
        }}
        onBlur={onBlur}
        onKeyUp={(event) => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
          const root = rootRef.current
          if (root) onCaretMove?.(serialize(root), caretIndex(root))
        }}
        onKeyDown={(event) => {
          onKeyDown?.(event)
          if (
            event.key === 'Enter' &&
            event.shiftKey &&
            !event.defaultPrevented &&
            !event.nativeEvent.isComposing
          ) {
            event.preventDefault()
            insertPlainText('\n')
            emitChange()
          }
        }}
      />
    </div>
  )
})
