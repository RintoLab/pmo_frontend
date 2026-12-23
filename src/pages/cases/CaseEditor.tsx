import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ApiError } from '@/api/errors'
import { getCaseEdit, object, updateCase, type CaseEdit, type CaseSummary } from '@/api/cases'
import { useAsync } from '@/hooks/useAsync'
import { scopedBlockOperations } from '@/lib/documentReview'
import { newCommandId } from '@/lib/commandId'
import type { WorkingBlock } from '@/types/docs'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { CaseReadError } from './CaseUI'
import { caseErrorText, inputClass, lostAccess, useCaseCopy } from './casePresentation'
import { unknownWrite, validCaseBody, validCaseText, validCaseTitle } from './caseCommands'

export function CaseEditor({ target, close, saved, inaccessible }: {
  target: CaseSummary; close: () => void; saved: () => Promise<void>; inaccessible: () => void
}) {
  const copy = useCaseCopy()
  const input = useAsync(signal => getCaseEdit(target.id, signal), [target.id])
  const [allowClose, setAllowClose] = useState(true)
  useEffect(() => {
    if (input.status === 'error' && lostAccess(input.error)) inaccessible()
  }, [input.status, input.error, inaccessible])
  return <Modal open title={copy('Correct case', '勘误案例')} wide onClose={() => { if (allowClose) close() }}>
    {input.status === 'loading' && <p role="status">{copy('Loading editable revision…', '正在读取可编辑版本…')}</p>}
    {input.status === 'error' && <CaseReadError error={input.error} retry={input.reload} />}
    {input.status === 'success' && <BlockEditor key={input.data.revision_id} input={input.data} displayed={target.revision_id}
      setAllowClose={setAllowClose} close={close} saved={saved} inaccessible={inaccessible} reload={input.reload} />}
  </Modal>
}

function BlockEditor({ input, displayed, setAllowClose, close, saved, inaccessible, reload }: {
  input: CaseEdit; displayed: string; setAllowClose: (v: boolean) => void; close: () => void;
  saved: () => Promise<void>; inaccessible: () => void; reload: () => Promise<void>
}) {
  const copy = useCaseCopy()
  const [title, setTitle] = useState(input.title)
  const [blocks, setBlocks] = useState(input.blocks)
  const [ack, setAck] = useState(false)
  const [locked, setLocked] = useState(false)
  const [busy, setBusy] = useState(false)
  const sending = useRef(false)
  const [error, setError] = useState<unknown>()
  const [latest, setLatest] = useState<CaseEdit | null>(null)
  const [compareError, setCompareError] = useState<unknown>()
  const [discard, setDiscard] = useState(false)
  const conflict = input.revision_id !== displayed
  const changed = title !== input.title || blocks.length !== input.blocks.length ||
    blocks.some((block, i) => block.block_id !== input.blocks[i]?.block_id || block.content !== input.blocks[i]?.content)
  const body = blocks.map(b => b.content).join('')
  const valid = validCaseTitle(title) && validCaseBody(body) && blocks.every(block => validCaseText(block.content))
  const operationIndex = error instanceof ApiError && error.status === 422 && object(error.details) &&
    typeof error.details.operation_index === 'number' && Number.isSafeInteger(error.details.operation_index) ? error.details.operation_index : null

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (sending.current || !valid || !changed || locked || conflict && !ack) return
    sending.current = true
    setBusy(true)
    setAllowClose(false)
    setError(undefined)
    try {
      const ops = scopedBlockOperations(input.blocks, blocks)
      await updateCase(input.id, { base_revision_id: input.revision_id,
        ...(title !== input.title ? { title } : {}), ...(ops.length ? { block_ops: ops } : {}) })
      close()
      await saved()
    } catch (err) {
      if (lostAccess(err)) { inaccessible(); return }
      setError(err)
      if (unknownWrite(err) || err instanceof ApiError && err.status === 409) setLocked(true)
    } finally {
      sending.current = false
      setAllowClose(true)
      setBusy(false)
    }
  }

  async function compare() {
    setBusy(true)
    setCompareError(undefined)
    setLatest(null)
    try { setLatest(await getCaseEdit(input.id)) }
    catch (err) { if (lostAccess(err)) inaccessible(); else setCompareError(err) }
    finally { setBusy(false) }
  }

  function move(index: number, by: number) {
    const other = index + by
    if (other < 0 || other >= blocks.length) return
    const next = blocks.slice()
    ;[next[index], next[other]] = [next[other], next[index]]
    setBlocks(next)
  }

  function insert(index: number) {
    const inserted: WorkingBlock = { block_id: newCommandId(), content: '' }
    setBlocks([...blocks.slice(0, index), inserted, ...blocks.slice(index)])
  }

  return <form onSubmit={submit} className="space-y-3">
    <p>{copy('Editing revision', '编辑基版')} <code>{input.revision_id}</code></p>
    {conflict && <Alert variant="warning"><label><input type="checkbox" checked={ack} onChange={e => setAck(e.target.checked)} /> {copy('The editable revision is newer than the displayed one. I checked this version before editing.', '编辑基版与原展示不同。我已核对当前版本。')}</label></Alert>}
    {error !== undefined && <Alert variant="warning">{caseErrorText(error, copy, true)}{operationIndex !== null && ` ${copy('Failed operation', '失败操作')} #${operationIndex + 1}.`}</Alert>}
    <fieldset disabled={busy || conflict && !ack} className="space-y-3">
      <label className="block">{copy('Title', '标题')} <input className={`${inputClass} block w-full`} value={title} onChange={e => setTitle(e.target.value)} /></label>
      <Button size="sm" variant="secondary" onClick={() => insert(0)}>{copy('Insert at start', '在开头插入')}</Button>
      {blocks.map((block, index) => <div key={block.block_id} className="space-y-1 rounded border p-2">
        <label className="block">{copy('Text block', '正文块')} {index + 1}
          <textarea className={`${inputClass} block w-full`} rows={4} value={block.content} onChange={e => {
            const content = e.target.value
            setBlocks(v => v.map(b => b.block_id === block.block_id ? { ...b, content } : b))
          }} />
        </label>
        <div className="flex flex-wrap gap-1">
          <Button size="sm" variant="ghost" disabled={index === 0} onClick={() => move(index, -1)}>{copy('Move up', '上移')}</Button>
          <Button size="sm" variant="ghost" disabled={index === blocks.length - 1} onClick={() => move(index, 1)}>{copy('Move down', '下移')}</Button>
          <Button size="sm" variant="ghost" onClick={() => insert(index + 1)}>{copy('Insert after', '在后面插入')}</Button>
          <Button size="sm" variant="ghost" onClick={() => setBlocks(v => v.filter(b => b.block_id !== block.block_id))}>{copy('Remove block', '移除块')}</Button>
        </div>
      </div>)}
      {!valid && <p className="text-warning">{copy('Enter a valid single-line title (≤240 UTF-8 bytes) and non-blank body.', '请输入合法单行标题（UTF-8 不超过 240 字节）和非空正文。')}</p>}
    </fieldset>
    {locked && <section className="space-y-2 rounded border p-3">
      <p>{copy('Your draft is kept above. Compare it with the live revision before starting a new edit. This draft is not reapplied automatically.', '草稿保留在上方。请与当前版比对后重新编辑；不会自动套用草稿。')}</p>
      <Button variant="secondary" disabled={busy} onClick={() => void compare()}>{copy('Read latest for comparison', '读取当前版以比对')}</Button>
      {compareError !== undefined && <CaseReadError error={compareError} />}
      {latest && <><p>{latest.title} · <code>{latest.revision_id}</code></p>
        <pre className="max-h-72 overflow-auto whitespace-pre-wrap">{latest.blocks.map(b => b.content).join('')}</pre>
        <label className="block"><input type="checkbox" checked={discard} onChange={e => setDiscard(e.target.checked)} /> {copy('Discard this draft and start from the current revision', '放弃本草稿，从当前版开始')}</label>
        <Button variant="secondary" disabled={!discard} onClick={() => void reload()}>{copy('Start a new edit', '重新编辑')}</Button>
      </>}
    </section>}
    <Button type="submit" disabled={!valid || !changed || locked || busy || conflict && !ack}>{copy('Save correction', '保存勘误')}</Button>
  </form>
}
