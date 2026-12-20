import { useEffect, useRef, useState } from 'react'
import { Upload } from 'lucide-react'
import { findHumanProfile, listActors } from '@/api/actors'
import { createDocument, createNativeDocument, previewNativeDocument } from '@/api/documents'
import { ApiError } from '@/api/errors'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Field, Select, TextInput } from '@/components/ui/field'
import { Modal } from '@/components/ui/modal'
import { useI18n } from '@/i18n/context'
import {
  isSupportedImportFile,
  parseImportDocument,
  parseNativeDocumentImport,
} from '@/lib/documentImport'
import { cn } from '@/lib/utils'
import type { DocumentCategory } from '@/types/documentPolicy'
import { DOCUMENT_KINDS, type DocumentKind } from '@/types/docs'

export function DocumentImportModal({
  open,
  requirement,
  categories = [], initialCategory,
  onClose,
  onImported,
}: {
  open: boolean
  requirement?: { id: string }
  onClose: () => void
  categories?: DocumentCategory[]
  initialCategory?: string | null
  onImported: (document: { id: string }) => void
}) {
  const { t } = useI18n()
  const fileRead = useRef(0)
  const [file, setFile] = useState<File | null>(null)
  const [title, setTitle] = useState('')
  const [kind, setKind] = useState<DocumentKind>('general')
  const [markdown, setMarkdown] = useState('')
  const [category, setCategory] = useState('')
  const [preview, setPreview] = useState<{ title: string; body: string } | null>(null)
  const [dragging, setDragging] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<ApiError | string | null>(null)

  useEffect(() => {
    fileRead.current++
    if (!open) return
    setPreview(null)
    setCategory(initialCategory ?? '')
    setFile(null)
    setTitle('')
    setKind('general')
    setMarkdown('')
    setDragging(false)
    setError(null)
  }, [open, requirement?.id, initialCategory])

  async function selectFile(nextFile: File | null) {
    if (!nextFile || submitting) return
    const version = ++fileRead.current
    setFile(null)
    setPreview(null)
    setError(null)

    if (!isSupportedImportFile(nextFile.name)) {
      setFile(null)
      setMarkdown('')
      setError(t('docs.import.unsupported'))
      return
    }

    try {
      const parsed = requirement ? parseImportDocument(await nextFile.text(), nextFile.name)
        : parseNativeDocumentImport(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await nextFile.arrayBuffer()), nextFile.name)
      if (fileRead.current !== version) return
      setFile(nextFile)
      setTitle(parsed.title)
      setMarkdown(parsed.markdown)
      if (requirement && !parsed.markdown.trim()) {
        setError(t('docs.import.empty'))
      }
    } catch {
      if (fileRead.current !== version) return
      setFile(null)
      setMarkdown('')
      setError(t('docs.import.readFailed'))
    }
  }

  const invalid = !file || (requirement ? !title.trim() || !markdown.trim() : !title.trim() && !markdown.trim())

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (invalid || submitting) return

    setSubmitting(true)
    setError(null)
    try {
      if (!requirement) {
        const input = { title, markdown, category_id: category || null }
        if (!preview) {
          const { data } = await previewNativeDocument(input)
          const blocks = [...data.blocks].sort((a, b) => a.position - b.position)
          if (blocks[0]?.role !== 'title' || blocks.slice(1).some(b => b.role !== 'body')) throw new Error()
          setPreview({ title: blocks[0].content, body: blocks.slice(1).map(b => b.content).join('') })
          return
        }
        onImported((await createNativeDocument(input)).data)
        return
      }
      const actors = (await listActors()).data
      const actor = findHumanProfile(actors)
      if (!actor) {
        setError(t('docs.import.profileRequired'))
        return
      }

      const { data } = await createDocument({
        title: title.trim(),
        kind,
        ...(requirement && { requirement_id: requirement.id }),
        change_summary: t('docs.import.changeSummary'),
        actor_id: actor.id,
        markdown,
      })
      onImported(data)
    } catch (err) {
      setError(err instanceof ApiError ? err : t('docs.import.failed'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal
      open={open}
      title={t('docs.import.title')}
      onClose={() => !submitting && onClose()}
      footer={
        <>
          <Button onClick={onClose} disabled={submitting}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            loading={submitting}
            disabled={invalid}
            onClick={(e) => {
              e.preventDefault()
              const form = document.getElementById(
                'import-document-form',
              ) as HTMLFormElement | null
              form?.requestSubmit()
            }}
          >
            {t(requirement || preview ? 'docs.import.submit' : 'pub.preview')}
          </Button>
        </>
      }
    >
      <form
        id="import-document-form"
        className="flex flex-col gap-3.5"
        onSubmit={submit}
      >
        {error ? (
          <Alert variant="error">
            {error instanceof ApiError ? error.summary : error}
          </Alert>
        ) : null}

        <div className="flex flex-col gap-1.5">
          <span className="text-[0.86rem] font-semibold text-heading">
            {t('docs.import.file')}
          </span>
          <div
            className={cn(
              'flex min-h-28 flex-col items-center justify-center gap-2 rounded-md border border-dashed border-input bg-muted/30 px-4 py-5 text-center transition-colors',
              dragging ? 'border-primary bg-primary-soft' : null,
            )}
            onDragEnter={(e) => {
              e.preventDefault()
              setDragging(true)
            }}
            onDragOver={(e) => e.preventDefault()}
            onDragLeave={(e) => {
              e.preventDefault()
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                setDragging(false)
              }
            }}
            onDrop={(e) => {
              e.preventDefault()
              setDragging(false)
              void selectFile(e.dataTransfer.files[0] ?? null)
            }}
          >
            <Upload className="size-6 text-muted-foreground" />
            {file ? (
              <div className="flex flex-col gap-0.5">
                <strong className="text-[0.92rem] text-heading">{file.name}</strong>
                <span className="text-[0.8rem] text-muted-foreground">
                  {t('docs.import.fileMeta', {
                    size: Math.max(1, Math.round(file.size / 1024)),
                  })}
                </span>
              </div>
            ) : (
              <span className="text-[0.88rem] text-muted-foreground">
                {t('docs.import.dropHint')}
              </span>
            )}
            <label className="inline-flex cursor-pointer items-center justify-center rounded-full border border-input bg-card px-3 py-1.5 text-[0.84rem] font-semibold text-card-foreground hover:bg-muted-hover">
              {file ? t('docs.import.replace') : t('docs.import.choose')}
              <input
                className="sr-only"
                type="file" disabled={submitting}
                accept=".md,.markdown,text/markdown"
                onChange={(e) => {
                  void selectFile(e.target.files?.[0] ?? null)
                  e.currentTarget.value = ''
                }}
              />
            </label>
          </div>
          <span className="text-[0.8rem] text-muted-foreground">
            {t('docs.import.fileHint')}
          </span>
        </div>

        <Field
          label={t('docs.form.title')}
          error={error instanceof ApiError ? error.fieldErrors.title : undefined}
        >
          <TextInput
            value={title}
            disabled={submitting} onChange={(e) => { setPreview(null); setTitle(e.target.value) }}
            placeholder={t('docs.form.titlePlaceholder')}
            required={!!requirement}
          />
        </Field>

        {requirement ? <Field label={t('docs.kind.label')} error={error instanceof ApiError ? error.fieldErrors.kind : undefined}>
          <Select value={kind} onValueChange={(value) => setKind(value as DocumentKind)} options={DOCUMENT_KINDS.map((value) => ({ value, label: t(`docs.kind.${value}`) }))} />
        </Field> : <>
          <Field label={t('pub.category')}>
            <Select value={category} disabled={submitting} onValueChange={v => { setCategory(v); setPreview(null) }}
              options={[{ value: '', label: t('pub.none') }, ...categories.map(c => ({ value: c.id, label: c.name }))]} />
          </Field>
          {preview && <section className="min-w-0 rounded border p-3">
            <strong>{preview.title || t('pub.untitled')}</strong>
            <pre className="max-h-56 overflow-auto whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{preview.body}</pre>
          </section>}
        </>}
      </form>
    </Modal>
  )
}
