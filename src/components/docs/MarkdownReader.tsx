import { useContext, useState, type ComponentProps, type MouseEvent } from 'react'
import { FlashContext } from '@/components/ui/flashContext'
import { useConversationLauncher } from '@/hooks/ConversationLauncherContext'
import { DocReaderSettingsContext } from '@/hooks/DocReaderSettingsContext'
import { useT } from '@/i18n/context'
import { getDocumentReaderStyle } from './documentReaderStyles'
import { MarkdownContent } from './MarkdownContent'
import { SelectionActionMenu } from './SelectionActionMenu'

type TextSelection = { text: string; rect: DOMRect; source: string }
type Props = ComponentProps<typeof MarkdownContent> & { sourceUri?: string }

// Descriptions have no revision or block IDs to anchor an annotation to.
export function MarkdownReader({ sourceUri, ...content }: Props) {
  const settings = useContext(DocReaderSettingsContext)?.settings
  const [selection, setSelection] = useState<TextSelection | null>(null)

  function select(event: MouseEvent<HTMLElement>) {
    const current = window.getSelection()
    if (!current?.rangeCount || current.isCollapsed) return
    const range = current.getRangeAt(0)
    if (!event.currentTarget.contains(range.commonAncestorContainer)) return
    const text = current.toString()
    if (text.trim()) setSelection({ text, rect: range.getBoundingClientRect(), source: content.text })
  }

  return <>
    <article style={settings && getDocumentReaderStyle(settings)} onMouseUp={select}>
      <MarkdownContent {...content} />
    </article>
    {selection?.source === content.text && <TextSelectionMenu
      selection={selection}
      sourceUri={sourceUri}
      onDismiss={() => setSelection(current => current === selection ? null : current)}
    />}
  </>
}

function TextSelectionMenu({ selection, sourceUri, onDismiss }: {
  selection: TextSelection
  sourceUri?: string
  onDismiss: () => void
}) {
  const flash = useContext(FlashContext)
  const openConversation = useConversationLauncher()
  const t = useT()

  function clear() {
    onDismiss()
    window.getSelection()?.removeAllRanges()
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(selection.text)
      flash?.success(t('ann.menu.copySuccess'), { duration: 2000 })
      onDismiss()
    } catch {
      flash?.error(t('ann.menu.copyFailed'))
    }
  }

  async function chat() {
    if (!openConversation) return
    const prompt = sourceUri ? `${sourceUri}\n\n${selection.text}` : selection.text
    clear()
    try {
      if (!await openConversation(undefined, prompt)) flash?.warning(t('draftBusiness.chatUnavailable'))
    } catch {
      flash?.error(t('draftBusiness.chatUnavailable'))
    }
  }

  return <SelectionActionMenu
    visible
    fromSelection
    showAnnotations={false}
    showChat={Boolean(openConversation)}
    anchorRect={selection.rect}
    onAction={() => void chat()}
    onCopy={() => void copy()}
    onClear={clear}
  />
}
