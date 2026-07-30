import { useState } from 'react'
import {
  createRepoCredential,
  deleteRepoCredential,
  listRepoCredentials,
  updateRepoCredential,
} from '@/api/credentials'
import { ApiError } from '@/api/errors'
import { PageHeader } from '@/components/PageHeader'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { Field, TextInput } from '@/components/ui/field'
import { Modal } from '@/components/ui/modal'
import { Spinner } from '@/components/ui/spinner'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { useAsync } from '@/hooks/useAsync'
import { useI18n } from '@/i18n/context'
import { formatDateTime } from '@/lib/format'
import type { RepoCredential } from '@/types/api'

type FormState = {
  name: string
  username: string
  token: string
}

const emptyForm: FormState = { name: '', username: '', token: '' }

type Banner = { variant: 'success' | 'error'; text: string }

export function CredentialsPage() {
  const { t, locale } = useI18n()
  const { status, data, error, reload } = useAsync(
    async (signal) => (await listRepoCredentials(signal)).data,
    [],
  )

  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<RepoCredential | null>(null)
  const [form, setForm] = useState<FormState>(emptyForm)
  const [formError, setFormError] = useState<ApiError | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [banner, setBanner] = useState<Banner | null>(null)
  const [deletingCred, setDeletingCred] = useState<RepoCredential | null>(null)
  const [deleting, setDeleting] = useState(false)

  function openCreate() {
    setEditing(null)
    setForm(emptyForm)
    setFormError(null)
    setOpen(true)
  }

  function openEdit(cred: RepoCredential) {
    setEditing(cred)
    setForm({ name: cred.name, username: cred.username, token: '' })
    setFormError(null)
    setOpen(true)
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSubmitting(true)
    setFormError(null)
    try {
      if (editing) {
        const payload: { name: string; username: string; token?: string } = {
          name: form.name.trim(),
          username: form.username.trim(),
        }
        if (form.token.trim()) {
          payload.token = form.token.trim()
        }
        await updateRepoCredential(editing.id, payload)
        setBanner({ variant: 'success', text: t('credentials.updated') })
      } else {
        await createRepoCredential({
          name: form.name.trim(),
          username: form.username.trim(),
          token: form.token.trim(),
        })
        setBanner({ variant: 'success', text: t('credentials.created') })
      }
      setOpen(false)
      await reload()
    } catch (err) {
      setFormError(
        err instanceof ApiError
          ? err
          : new ApiError({ status: 0, code: 'unknown', message: t('common.saveFailed') }),
      )
    } finally {
      setSubmitting(false)
    }
  }

  function onDelete(cred: RepoCredential) {
    setDeletingCred(cred)
  }

  async function confirmDelete() {
    if (!deletingCred) return
    setDeleting(true)
    try {
      await deleteRepoCredential(deletingCred.id)
      setDeletingCred(null)
      setBanner({ variant: 'success', text: t('credentials.deleted') })
      await reload()
    } catch (err) {
      setDeletingCred(null)
      setBanner({
        variant: 'error',
        text: err instanceof ApiError ? err.summary : t('common.deleteFailed'),
      })
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={t('credentials.title')}
        description={t('credentials.desc')}
        actions={
          <Button variant="primary" onClick={openCreate}>
            {t('credentials.new')}
          </Button>
        }
      />

      {banner ? (
        <Alert variant={banner.variant} onClose={() => setBanner(null)}>
          {banner.text}
        </Alert>
      ) : null}

      {error ? (
        <Alert variant="error" title={t('common.loadFailed')}>
          {error.summary}
          <div className="mt-2">
            <Button size="sm" onClick={() => void reload()}>
              {t('common.retry')}
            </Button>
          </div>
        </Alert>
      ) : null}

      {status === 'loading' && !data ? <Spinner /> : null}

      {data && data.length === 0 ? (
        <EmptyState
          title={t('credentials.emptyTitle')}
          description={t('credentials.emptyDesc')}
          action={
            <Button variant="primary" onClick={openCreate}>
              {t('credentials.new')}
            </Button>
          }
        />
      ) : null}

      {data && data.length > 0 ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('credentials.colName')}</TableHead>
              <TableHead>{t('credentials.colUsername')}</TableHead>
              <TableHead>{t('credentials.colCreated')}</TableHead>
              <TableHead>{t('credentials.colUpdated')}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.map((cred) => (
              <TableRow key={cred.id}>
                <TableCell>
                  <strong className="text-heading">{cred.name}</strong>
                </TableCell>
                <TableCell className="font-mono text-[0.86em]">{cred.username}</TableCell>
                <TableCell>{formatDateTime(cred.inserted_at, locale)}</TableCell>
                <TableCell>{formatDateTime(cred.updated_at, locale)}</TableCell>
                <TableCell className="flex justify-end gap-0.5 whitespace-nowrap">
                  <Button size="sm" variant="ghost" onClick={() => openEdit(cred)}>
                    {t('common.edit')}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => onDelete(cred)}
                  >
                    {t('common.delete')}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : null}

      <section className="mt-1 rounded-lg border border-border bg-muted px-5 py-4">
        <p className="text-[0.9rem] text-muted-foreground">{t('credentials.note')}</p>
      </section>

      <ConfirmDialog
        open={deletingCred !== null}
        title={t('credentials.deleteConfirmTitle')}
        confirmLabel={t('common.delete')}
        loading={deleting}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeletingCred(null)}
      >
        {deletingCred
          ? t('credentials.deleteConfirm', { name: deletingCred.name })
          : null}
      </ConfirmDialog>

      <Modal
        open={open}
        title={editing ? t('credentials.editTitle') : t('credentials.new')}
        onClose={() => !submitting && setOpen(false)}
        footer={
          <>
            <Button onClick={() => setOpen(false)} disabled={submitting}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              loading={submitting}
              onClick={() =>
                (document.getElementById('cred-form') as HTMLFormElement | null)?.requestSubmit()
              }
            >
              {t('common.save')}
            </Button>
          </>
        }
      >
        <form id="cred-form" className="flex flex-col gap-3.5" onSubmit={onSubmit}>
          {formError ? <Alert variant="error">{formError.summary}</Alert> : null}
          <Field label={t('credentials.colName')} error={formError?.fieldErrors.name}>
            <TextInput
              value={form.name}
              onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
              placeholder="github-readonly"
              required
              autoFocus
            />
          </Field>
          <Field
            label={t('credentials.colUsername')}
            hint={t('credentials.usernameHint')}
            error={formError?.fieldErrors.username}
          >
            <TextInput
              value={form.username}
              onChange={(e) => setForm((p) => ({ ...p, username: e.target.value }))}
              placeholder="git"
              required
            />
          </Field>
          <Field
            label="Token"
            hint={editing ? t('credentials.tokenHintEdit') : t('credentials.tokenHintNew')}
            error={formError?.fieldErrors.token}
          >
            <TextInput
              type="password"
              value={form.token}
              onChange={(e) => setForm((p) => ({ ...p, token: e.target.value }))}
              placeholder={editing ? '••••••••' : 'ghp_…'}
              required={!editing}
              autoComplete="new-password"
            />
          </Field>
        </form>
      </Modal>
    </div>
  )
}
