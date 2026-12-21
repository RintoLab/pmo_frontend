// Local-only UI fixture. Exercise the real shell, normalized page chain and controlled views.
import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AppShell } from '@/components/layout/AppShell'
import { WorkbenchLocation, WorkbenchPanel } from '@/components/layout/WorkbenchNavigation'
import { BusinessReader } from '@/components/docs/BusinessReader'
import { BusinessComparison } from '@/components/docs/BusinessComparison'
import { BusinessModal } from '@/components/docs/BusinessModal'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { FlashProvider } from '@/components/ui/flash'
import { ThemeProvider } from '@/theme/ThemeProvider'
import { I18nProvider } from '@/i18n/I18nProvider'
import { useT } from '@/i18n/context'
import { useBusinessRail } from '@/hooks/useBusinessRail'
import { readCurrentRevisionSource } from '@/lib/businessRevision'
import { readBusinessComparison } from '@/lib/businessRevisionView'
import '@/index.css'

const revision = { source: 'draft_book_item', bookId: 'b', itemId: 'i', revisionId: 'r2', version: 2 }
const next = { ...revision, revisionId: 'r3', version: 3 }
const title = '试用期与续费说明'
const root = {
  id: 'note', author: '顾远', createdAt: '2026-12-21T09:42:00Z', closed: false,
  anchor: { kind: 'selection', blockId: 'p', selection: { start: 7, end: 14, quote: '甲🙂' } },
  text: '这里的最后一天按哪个时区算？建议在示例里加上说明。', replies: [],
}
const start = '团队开通后可免费试用 14 天。\r\n\r\n如何计算试用期限？\r\n开通当天为第 1 天，最后一天 23:59 前仍可使用全部功能。\r\n甲🙂'
const rest = '甲🙂\r\n\r\n' + '到期前 3 天，管理员会收到通知。\r\n'.repeat(500) + '末行保真'
const offset = new TextEncoder().encode(start).length

function Fixture() {
  const t = useT()
  const { panesRef, open, onOpenChange } = useBusinessRail()
  const [list, setList] = useState({ kind: 'ready', items: [root, { ...root, id: 'second', author: '林禾', anchor: { kind: 'revision' }, text: '请同步更新续费通知。', closed: true }] })
  const [target, setTarget] = useState(null)
  const [text, setText] = useState('')
  const [source, setSource] = useState('')
  const [modal, setModal] = useState('')
  const [view, setView] = useState({ kind: 'loading' })
  const [long, setLong] = useState(false)
  const [located, setLocated] = useState('')
  const [historyButton, setHistoryButton] = useState(true)
  const heading = useRef(null)
  const history = useRef(null)
  const attachment = useRef(null)
  useEffect(() => {
    const read = new AbortController()
    readCurrentRevisionSource(revision, async cursor => {
      if (!cursor) return { revision, start: 0, end: offset, fragment: start, nextCursor: 'page2' }
      if (cursor !== 'page2') throw Error('Unexpected cursor')
      return { revision, start: offset, end: offset + new TextEncoder().encode(rest).length, fragment: rest, nextCursor: null }
    }, read.signal).then(result => { if (result.kind === 'ready') setSource(result.source) })
    return () => read.abort()
  }, [])
  async function compare(links) {
    const result = await readBusinessComparison(revision, next, async rev => ({ revision: rev,
      title: rev.version === 2 ? title : '试用及续费规则',
      source: links ? '[期限](#' + rev.version + ')' : source,
    }), new AbortController().signal)
    setView(result)
    setModal('History')
  }
  return <>
    <WorkbenchPanel><div className="workset-context p-3"><strong>团队版上线准备</strong><p className="my-3 text-muted-foreground">文档</p><div className="workbench-filter" aria-current="page">{title}</div></div></WorkbenchPanel>
    <WorkbenchLocation current={title} ancestors={[{ label: '草稿本', to: '/worksets' }, { label: '团队版上线准备', to: '/' }]} />
    <BusinessReader panesRef={panesRef} title={long ? 'X'.repeat(255) : title} headingRef={heading} metadata="当前 v2 · 林禾 · 12/21 10:36"
      actions={historyButton && <Button size="sm" ref={history} onClick={() => compare(false)}>{t('worksets.history')}</Button>}
      toolbar={<><Button size="sm" onClick={() => onOpenChange(true)}>选段批注</Button><Button size="sm" ref={attachment} onClick={() => setModal('Attachment')}>附件</Button></>}
      discussion={{ revision, list, open, onOpenChange, replyTarget: target, onOpenDiscussion: setLocated,
        onReply: rootId => setTarget({ rootId, revision }), onCloseReply: () => setTarget(null),
        replyForm: <form onSubmit={e => { e.preventDefault(); setTarget(null) }}>
          <Textarea aria-label="Reply text" rows={3} value={text} onChange={e => setText(e.target.value)} />
          <Button type="submit" className="mt-2" variant="primary" disabled={!text}>{t('ann.replySubmit')}</Button>
        </form>,
      }}>
      <div className="whitespace-pre-wrap">{source}</div>
      <output>{located}</output>
      <Button onClick={() => setLong(!long)}>Long title</Button>
      <Button onClick={() => setTarget({ revision: next, rootId: root.id })}>Other revision</Button>
      <Button onClick={() => setList({ kind: 'not-authorized' })}>Deny</Button>
      <Button onClick={() => setList({ kind: 'failed' })}>Fail</Button>
      <Button onClick={() => setList({ kind: 'ready', items: [] })}>Empty</Button>
    </BusinessReader>
    {modal && <BusinessModal open zoomed={modal === 'History'} title={modal} onClose={() => setModal('')}
      trigger={modal === 'History' ? history : attachment} heading={heading}>
      {modal === 'History' ? <>
        <BusinessComparison view={view} />
        <Button onClick={() => compare(true)}>Link change</Button>
        <Button onClick={() => setView({ kind: 'unavailable' })}>Lose one side</Button>
        <Button onClick={() => { setHistoryButton(false); setModal('') }}>Open version</Button>
      </> : <p>仅限本版</p>}
    </BusinessModal>}
  </>
}

const path = '/worksets/b/documents/i'
function Example() {
  const [sample, setSample] = useState(location.hash)
  useEffect(() => {
    const change = () => setSample(location.hash)
    window.addEventListener('hashchange', change)
    return () => window.removeEventListener('hashchange', change)
  }, [])
  return <div className="h-full" data-sample={sample}><Fixture key={sample} /></div>
}

createRoot(document.getElementById('root')).render(<MemoryRouter initialEntries={[path]}>
  <I18nProvider><ThemeProvider><FlashProvider><Routes>
    <Route element={<AppShell />}><Route path={path} element={<Example />} /></Route>
  </Routes></FlashProvider></ThemeProvider></I18nProvider>
</MemoryRouter>)
