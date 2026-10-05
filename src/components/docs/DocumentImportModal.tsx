import { useEffect, useState } from 'react'
import { Upload } from 'lucide-react'
import { listActors } from '@/api/actors'
import { createDocument } from '@/api/documents'
import { ApiError } from '@/api/errors'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Field, Select, TextInput } from '@/components/ui/field'
import { Modal } from '@/components/ui/modal'
import { useI18n } from '@/i18n/context'
import { resolveActors } from '@/lib/conversations'
import {
  isSupportedImportFile,
  parseImportDocument,
} from '@/lib/documentImport'
import { cn } from '@/lib/utils'
import type { ProjectSummary } from '@/types/api'
import { DOCUMENT_KINDS, type DocumentDetail, type DocumentKind } from '@/types/docs'

export function DocumentImportModal({
  open,
  projects,
  initialProjectId = '',
  projectLocked = false,
  requirementId,
  onClose,
  onImported,
}: {
  open: boolean
  projects: ProjectSummary[]
  initialProjectId?: string
  projectLocked?: boolean
  requirementId?: string
  onClose: () => void
  onImported: (document: DocumentDetail) => void
}) {
  const { t } = useI18n()
  const [file, setFile] = useState<File | null>(null)
  const [title, setTitle] = useState('')
  const [projectId, setProjectId] = useState(initialProjectId)
  const [kind, setKind] = useState<DocumentKind>('general')
  const [markdown, setMarkdown] = useState('')
  const [dragging, setDragging] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<ApiError | string | null>(null)

  useEffect(() => {
    if (!open) return
    setFile(null)
    setTitle('')
    setProjectId(initialProjectId)
    setKind('general')
    setMarkdown('')
    setDragging(false)
    setError(null)
  }, [open, initialProjectId])

  async function selectFile(nextFile: File | null) {
    if (!nextFile) return
    setError(null)

    if (!isSupportedImportFile(nextFile.name)) {
      setFile(null)
      setMarkdown('')
      setError(t('docs.import.unsupported'))
      return
    }

    try {
      const parsed = parseImportDocument(await nextFile.text(), nextFile.name)
      setFile(nextFile)
      setTitle(parsed.title)
      setMarkdown(parsed.markdown)
      if (!parsed.markdown.trim()) {
        setError(t('docs.import.empty'))
      }
    } catch {
      setFile(null)
      setMarkdown('')
      setError(t('docs.import.readFailed'))
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!file || !title.trim() || !projectId || !markdown.trim()) return

    setSubmitting(true)
    setError(null)
    try {
      const actors = (await listActors()).data
      const actor = resolveActors(actors).human
      if (!actor) {
        setError(t('docs.import.profileRequired'))
        return
      }

      const { data } = await createDocument({
        title: title.trim(),
        project_id: projectId,
        kind,
        requirement_id: requirementId,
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
            disabled={!file || !title.trim() || !projectId || !markdown.trim()}
            onClick={(e) => {
              e.preventDefault()
              const form = document.getElementById(
                'import-document-form',
              ) as HTMLFormElement | null
              form?.requestSubmit()
            }}
          >
            {t('docs.import.submit')}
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
                type="file"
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
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t('docs.form.titlePlaceholder')}
            required
          />
        </Field>

        <Field label={t('docs.kind.label')} error={error instanceof ApiError ? error.fieldErrors.kind : undefined}>
          <Select value={kind} onValueChange={(value) => setKind(value as DocumentKind)} options={DOCUMENT_KINDS.map((value) => ({ value, label: t(`docs.kind.${value}`) }))} />
        </Field>

        {!projectLocked ? (
          <Field
            label={t('docs.form.project')}
            hint={t('docs.form.projectHint')}
            error={
              error instanceof ApiError ? error.fieldErrors.project_id : undefined
            }
          >
            <Select
              value={projectId}
              onValueChange={setProjectId}
              options={projects.map((project) => ({
                value: project.id,
                label: project.name,
              }))}
            />
          </Field>
        ) : null}
      </form>
    </Modal>
  )
}
