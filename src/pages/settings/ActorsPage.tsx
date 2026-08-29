import { useEffect, useMemo, useState } from 'react'
import { Gauge, ListTree, MessageSquareReply, Sparkles } from 'lucide-react'
import { listAiModels } from '@/api/aiModels'
import { createActor, listActors, updateActor } from '@/api/actors'
import {
  getSettings,
  updateAnnotationActor,
  updateDecompositionActor,
  updateEstimationActor,
  updateTitleActor,
} from '@/api/settings'
import { ApiError } from '@/api/errors'
import { PageHeader } from '@/components/PageHeader'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Field, Select, TextArea, TextInput } from '@/components/ui/field'
import { useFlash } from '@/components/ui/flashContext'
import { Modal } from '@/components/ui/modal'
import { Spinner } from '@/components/ui/spinner'
import { useAsync } from '@/hooks/useAsync'
import { cn } from '@/lib/utils'
import { useI18n } from '@/i18n/context'
import type {
  Actor,
  ActorCreateInput,
  AiModelInfo,
  AiProviderModels,
  ThinkingLevel,
} from '@/types/api'
import type { SystemSettings } from '@/types/settings'

type AiFormState = {
  name: string
  description: string
  enabled: boolean
  provider: string
  model: string
  thinking_level: ThinkingLevel
  system_prompt: string
}

const EMPTY_CATALOG: AiProviderModels[] = []
const EMPTY_MODELS: AiModelInfo[] = []
const EMPTY_THINKING_LEVELS: ThinkingLevel[] = []

const PREFERRED_THINKING_LEVELS: ThinkingLevel[] = [
  'medium',
  'high',
  'low',
  'off',
  'max',
  'minimal',
  'xhigh',
]

function pickThinkingLevel(
  levels: readonly ThinkingLevel[],
  preferred?: ThinkingLevel | null,
): ThinkingLevel {
  if (preferred && levels.includes(preferred)) return preferred
  for (const level of PREFERRED_THINKING_LEVELS) {
    if (levels.includes(level)) return level
  }
  return levels[0] ?? 'off'
}

function findProvider(
  catalog: AiProviderModels[],
  provider: string,
): AiProviderModels | undefined {
  return catalog.find((item) => item.provider === provider)
}

function findModel(
  catalog: AiProviderModels[],
  provider: string,
  model: string,
): AiModelInfo | undefined {
  return findProvider(catalog, provider)?.models.find((item) => item.model === model)
}

function defaultAiFields(catalog: AiProviderModels[]): Pick<
  AiFormState,
  'provider' | 'model' | 'thinking_level'
> {
  const provider = catalog[0]?.provider ?? ''
  const modelInfo = catalog[0]?.models[0]
  const model = modelInfo?.model ?? ''
  const thinking_level = pickThinkingLevel(modelInfo?.thinking_levels ?? [])
  return { provider, model, thinking_level }
}

const emptyAiForm = (catalog: AiProviderModels[] = []): AiFormState => ({
  name: '',
  description: '',
  enabled: true,
  ...defaultAiFields(catalog),
  system_prompt: '',
})

export function ActorsPage() {
  const { t } = useI18n()
  const flash = useFlash()
  const { status, data, error, reload } = useAsync(
    async (signal) => (await listActors(signal)).data,
    [],
  )
  const {
    status: modelsStatus,
    data: modelsCatalog,
    error: modelsError,
    reload: reloadModels,
  } = useAsync(async (signal) => (await listAiModels(signal)).data, [])
  const {
    status: settingsStatus,
    data: settingsData,
    error: settingsError,
    reload: reloadSettings,
  } = useAsync(async (signal) => (await getSettings(signal)).data, [])

  const [settings, setSettings] = useState<SystemSettings | null>(null)
  const [titleActorBusy, setTitleActorBusy] = useState(false)
  const [decompositionActorBusy, setDecompositionActorBusy] = useState(false)
  const [estimationActorBusy, setEstimationActorBusy] = useState(false)
  const [annotationActorBusy, setAnnotationActorBusy] = useState(false)
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<Actor | null>(null)
  const [form, setForm] = useState<AiFormState>(emptyAiForm())
  const [formError, setFormError] = useState<ApiError | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const ais = (data ?? []).filter((a) => a.kind === 'ai')
  const titleActor = settings?.title_actor ?? null
  const decompositionActor = settings?.decomposition_actor ?? null
  const estimationActor = settings?.estimation_actor ?? null
  const annotationActor = settings?.annotation_actor ?? null

  function actorOptions(
    selected: Actor | null,
    emptyLabel: string,
  ): Array<{ value: string; label: string }> {
    const candidates = ais.filter((actor) => actor.enabled)
    if (selected && !candidates.some((actor) => actor.id === selected.id)) {
      candidates.unshift(selected)
    }
    return [
      { value: '', label: emptyLabel },
      ...candidates.map((actor) => ({
        value: actor.id,
        label:
          actor.provider || actor.model
            ? `${actor.name} · ${[actor.provider, actor.model].filter(Boolean).join(' / ')}`
            : actor.name,
      })),
    ]
  }

  const titleActorOptions = actorOptions(titleActor, t('actors.titleActorFallback'))
  const decompositionActorOptions = actorOptions(
    decompositionActor,
    t('actors.decompositionActorFallback'),
  )
  const estimationActorOptions = actorOptions(
    estimationActor,
    t('actors.estimationActorFallback'),
  )
  const annotationActorOptions = actorOptions(
    annotationActor,
    t('actors.annotationActorFallback'),
  )
  const catalog = modelsCatalog ?? EMPTY_CATALOG

  const providerModels = useMemo(
    () => findProvider(catalog, form.provider)?.models ?? EMPTY_MODELS,
    [catalog, form.provider],
  )
  const selectedModel = useMemo(
    () => findModel(catalog, form.provider, form.model),
    [catalog, form.provider, form.model],
  )
  const thinkingLevels = useMemo(
    () => selectedModel?.thinking_levels ?? EMPTY_THINKING_LEVELS,
    [selectedModel],
  )

  const providerOptions = useMemo(() => {
    const options = catalog.map((item) => ({
      value: item.provider,
      label: item.provider,
    }))
    if (form.provider && !options.some((opt) => opt.value === form.provider)) {
      options.unshift({ value: form.provider, label: form.provider })
    }
    return options
  }, [catalog, form.provider])

  const modelOptions = useMemo(() => {
    const options = providerModels.map((item) => ({
      value: item.model,
      label: item.name ? `${item.name} (${item.model})` : item.model,
    }))
    if (form.model && !options.some((opt) => opt.value === form.model)) {
      options.unshift({ value: form.model, label: form.model })
    }
    return options
  }, [providerModels, form.model])

  const thinkingLevelOptions = useMemo(() => {
    const options = thinkingLevels.map((level) => ({
      value: level,
      label: level,
    }))
    if (
      form.thinking_level &&
      !options.some((opt) => opt.value === form.thinking_level)
    ) {
      options.unshift({
        value: form.thinking_level,
        label: form.thinking_level,
      })
    }
    return options
  }, [thinkingLevels, form.thinking_level])

  function openCreate() {
    setEditing(null)
    setForm(emptyAiForm(catalog))
    setFormError(null)
    setOpen(true)
  }

  function openEdit(actor: Actor) {
    const provider = actor.provider ?? ''
    const model = actor.model ?? ''
    const modelInfo = findModel(catalog, provider, model)
    const thinking_level = pickThinkingLevel(
      modelInfo?.thinking_levels ?? (actor.thinking_level ? [actor.thinking_level] : []),
      actor.thinking_level,
    )

    setEditing(actor)
    setForm({
      name: actor.name,
      description: actor.description ?? '',
      enabled: actor.enabled,
      provider,
      model,
      thinking_level,
      system_prompt: actor.system_prompt ?? '',
    })
    setFormError(null)
    setOpen(true)
  }

  function onProviderChange(provider: string) {
    const models = findProvider(catalog, provider)?.models ?? []
    const modelInfo = models[0]
    setForm((p) => ({
      ...p,
      provider,
      model: modelInfo?.model ?? '',
      thinking_level: pickThinkingLevel(modelInfo?.thinking_levels ?? []),
    }))
  }

  function onModelChange(model: string) {
    const modelInfo = findModel(catalog, form.provider, model)
    setForm((p) => ({
      ...p,
      model,
      thinking_level: pickThinkingLevel(
        modelInfo?.thinking_levels ?? [],
        p.thinking_level,
      ),
    }))
  }

  useEffect(() => {
    if (settingsData) setSettings(settingsData)
  }, [settingsData])

  // 弹窗打开后模型目录才就绪时，给新建 AI 表单补默认值
  useEffect(() => {
    if (!open || editing) return
    if (form.provider || catalog.length === 0) return
    setForm((p) => ({ ...p, ...defaultAiFields(catalog) }))
  }, [open, editing, form.provider, catalog])

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSubmitting(true)
    setFormError(null)

    try {
      if (editing) {
        await updateActor(editing.id, {
          kind: 'ai',
          name: form.name.trim(),
          description: form.description.trim() || null,
          enabled: form.enabled,
          provider: form.provider.trim(),
          model: form.model.trim(),
          thinking_level: form.thinking_level,
          system_prompt: form.system_prompt.trim() || null,
        })
        flash.success(t('actors.updated'))
      } else {
        const payload: ActorCreateInput = {
          kind: 'ai',
          name: form.name.trim(),
          description: form.description.trim() || null,
          enabled: form.enabled,
          provider: form.provider.trim(),
          model: form.model.trim(),
          thinking_level: form.thinking_level,
          system_prompt: form.system_prompt.trim() || null,
        }
        await createActor(payload)
        flash.success(t('actors.created'))
      }
      setOpen(false)
      await Promise.all([reload(), reloadSettings()])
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

  async function toggleEnabled(actor: Actor) {
    try {
      await updateActor(actor.id, { kind: actor.kind, enabled: !actor.enabled })
      await Promise.all([reload(), reloadSettings()])
    } catch (err) {
      flash.error(err instanceof ApiError ? err.summary : t('actors.toggleFailed'))
    }
  }

  async function changeTitleActor(actorId: string) {
    const nextId = actorId || null
    if (!settings || titleActorBusy || nextId === (titleActor?.id ?? null)) return
    setTitleActorBusy(true)
    try {
      const result = await updateTitleActor(nextId)
      // PUT 返回完整 settings，直接替换，避免本地拼接产生过期角色。
      setSettings(result.data)
      flash.success(t('actors.titleActorUpdated'))
    } catch (err) {
      flash.error(err instanceof ApiError ? err.summary : t('common.saveFailed'))
    } finally {
      setTitleActorBusy(false)
    }
  }

  async function changeDecompositionActor(actorId: string) {
    const nextId = actorId || null
    if (
      !settings ||
      decompositionActorBusy ||
      nextId === (decompositionActor?.id ?? null)
    ) {
      return
    }
    setDecompositionActorBusy(true)
    try {
      const result = await updateDecompositionActor(nextId)
      setSettings(result.data)
      flash.success(t('actors.decompositionActorUpdated'))
    } catch (err) {
      flash.error(err instanceof ApiError ? err.summary : t('common.saveFailed'))
    } finally {
      setDecompositionActorBusy(false)
    }
  }

  async function changeEstimationActor(actorId: string) {
    const nextId = actorId || null
    if (!settings || estimationActorBusy || nextId === (estimationActor?.id ?? null)) {
      return
    }
    setEstimationActorBusy(true)
    try {
      const result = await updateEstimationActor(nextId)
      setSettings(result.data)
      flash.success(t('actors.estimationActorUpdated'))
    } catch (err) {
      flash.error(err instanceof ApiError ? err.summary : t('common.saveFailed'))
    } finally {
      setEstimationActorBusy(false)
    }
  }

  async function changeAnnotationActor(actorId: string) {
    const nextId = actorId || null
    if (!settings || annotationActorBusy || nextId === (annotationActor?.id ?? null)) {
      return
    }
    setAnnotationActorBusy(true)
    try {
      const result = await updateAnnotationActor(nextId)
      setSettings(result.data)
      flash.success(t('actors.annotationActorUpdated'))
    } catch (err) {
      flash.error(err instanceof ApiError ? err.summary : t('common.saveFailed'))
    } finally {
      setAnnotationActorBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={t('actors.title')}
        description={t('actors.desc')}
        actions={
          <Button variant="primary" onClick={openCreate}>
            {t('actors.addAi')}
          </Button>
        }
      />

      <section className="rounded-lg border border-border bg-card px-5 py-[18px] shadow-card">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
            <Sparkles className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <h2>{t('actors.titleActor')}</h2>
            <p className="mt-1 max-w-[68ch] text-[0.88rem] text-muted-foreground">
              {t('actors.titleActorDesc')}
            </p>

            <div className="mt-4 max-w-xl">
              {settingsError ? (
                <Alert variant="error" title={t('actors.titleActorLoadFailed')}>
                  {settingsError.summary}
                  <div className="mt-2">
                    <Button size="sm" onClick={() => void reloadSettings()}>
                      {t('common.retry')}
                    </Button>
                  </div>
                </Alert>
              ) : settingsStatus === 'loading' && !settings ? (
                <Spinner />
              ) : settings ? (
                <Field
                  label={t('actors.titleActorSelect')}
                  hint={
                    titleActor
                      ? t('actors.titleActorSelectedHint', { name: titleActor.name })
                      : t('actors.titleActorFallbackHint')
                  }
                >
                  <Select
                    value={titleActor?.id ?? ''}
                    onValueChange={(value) => void changeTitleActor(value)}
                    options={titleActorOptions}
                    disabled={titleActorBusy}
                    aria-label={t('actors.titleActorSelect')}
                  />
                </Field>
              ) : null}
              {titleActorBusy ? (
                <p className="mt-2 text-[0.8rem] text-muted-foreground">
                  {t('common.processing')}
                </p>
              ) : null}
            </div>
          </div>
        </div>
      </section>

      <section className="rounded-lg border border-border bg-card px-5 py-[18px] shadow-card">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
            <ListTree className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <h2>{t('actors.decompositionActor')}</h2>
            <p className="mt-1 max-w-[68ch] text-[0.88rem] text-muted-foreground">
              {t('actors.decompositionActorDesc')}
            </p>

            <div className="mt-4 max-w-xl">
              {settingsError ? (
                <Alert variant="error" title={t('actors.decompositionActorLoadFailed')}>
                  {settingsError.summary}
                  <div className="mt-2">
                    <Button size="sm" onClick={() => void reloadSettings()}>
                      {t('common.retry')}
                    </Button>
                  </div>
                </Alert>
              ) : settingsStatus === 'loading' && !settings ? (
                <Spinner />
              ) : settings ? (
                <Field
                  label={t('actors.decompositionActorSelect')}
                  hint={
                    decompositionActor
                      ? t('actors.decompositionActorSelectedHint', {
                          name: decompositionActor.name,
                        })
                      : t('actors.decompositionActorFallbackHint')
                  }
                >
                  <Select
                    value={decompositionActor?.id ?? ''}
                    onValueChange={(value) => void changeDecompositionActor(value)}
                    options={decompositionActorOptions}
                    disabled={decompositionActorBusy}
                    aria-label={t('actors.decompositionActorSelect')}
                  />
                </Field>
              ) : null}
              {decompositionActorBusy ? (
                <p className="mt-2 text-[0.8rem] text-muted-foreground">
                  {t('common.processing')}
                </p>
              ) : null}
            </div>
          </div>
        </div>
      </section>

      <section className="rounded-lg border border-border bg-card px-5 py-[18px] shadow-card">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
            <Gauge className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <h2>{t('actors.estimationActor')}</h2>
            <p className="mt-1 max-w-[68ch] text-[0.88rem] text-muted-foreground">
              {t('actors.estimationActorDesc')}
            </p>

            <div className="mt-4 max-w-xl">
              {settingsError ? (
                <Alert variant="error" title={t('actors.estimationActorLoadFailed')}>
                  {settingsError.summary}
                  <div className="mt-2">
                    <Button size="sm" onClick={() => void reloadSettings()}>
                      {t('common.retry')}
                    </Button>
                  </div>
                </Alert>
              ) : settingsStatus === 'loading' && !settings ? (
                <Spinner />
              ) : settings ? (
                <Field
                  label={t('actors.estimationActorSelect')}
                  hint={
                    estimationActor
                      ? t('actors.estimationActorSelectedHint', {
                          name: estimationActor.name,
                        })
                      : t('actors.estimationActorFallbackHint')
                  }
                >
                  <Select
                    value={estimationActor?.id ?? ''}
                    onValueChange={(value) => void changeEstimationActor(value)}
                    options={estimationActorOptions}
                    disabled={estimationActorBusy}
                    aria-label={t('actors.estimationActorSelect')}
                  />
                </Field>
              ) : null}
              {estimationActorBusy ? (
                <p className="mt-2 text-[0.8rem] text-muted-foreground">
                  {t('common.processing')}
                </p>
              ) : null}
            </div>
          </div>
        </div>
      </section>

      <section className="rounded-lg border border-border bg-card px-5 py-[18px] shadow-card">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
            <MessageSquareReply className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <h2>{t('actors.annotationActor')}</h2>
            <p className="mt-1 max-w-[68ch] text-[0.88rem] text-muted-foreground">
              {t('actors.annotationActorDesc')}
            </p>

            <div className="mt-4 max-w-xl">
              {settingsError ? (
                <Alert variant="error" title={t('actors.annotationActorLoadFailed')}>
                  {settingsError.summary}
                  <div className="mt-2">
                    <Button size="sm" onClick={() => void reloadSettings()}>
                      {t('common.retry')}
                    </Button>
                  </div>
                </Alert>
              ) : settingsStatus === 'loading' && !settings ? (
                <Spinner />
              ) : settings ? (
                <Field
                  label={t('actors.annotationActorSelect')}
                  hint={
                    annotationActor
                      ? t('actors.annotationActorSelectedHint', {
                          name: annotationActor.name,
                        })
                      : t('actors.annotationActorFallbackHint')
                  }
                >
                  <Select
                    value={annotationActor?.id ?? ''}
                    onValueChange={(value) => void changeAnnotationActor(value)}
                    options={annotationActorOptions}
                    disabled={annotationActorBusy}
                    aria-label={t('actors.annotationActorSelect')}
                  />
                </Field>
              ) : null}
              {annotationActorBusy ? (
                <p className="mt-2 text-[0.8rem] text-muted-foreground">
                  {t('common.processing')}
                </p>
              ) : null}
            </div>
          </div>
        </div>
      </section>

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

      {ais.length > 0 ? (
        <section className="rounded-lg border border-border bg-card px-5 py-[18px] shadow-card">
          <h2 className="mb-2">{t('actors.aiPersonas')}</h2>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-3">
            {ais.map((actor) => (
              <ActorCard
                key={actor.id}
                actor={actor}
                onEdit={() => openEdit(actor)}
                onToggle={() => void toggleEnabled(actor)}
              />
            ))}
          </div>
        </section>
      ) : data ? (
        <EmptyState
          title={t('actors.emptyAiTitle')}
          description={t('actors.emptyAiDesc')}
          action={
            <Button variant="primary" onClick={openCreate}>
              {t('actors.addAi')}
            </Button>
          }
        />
      ) : null}

      <section className="rounded-lg border border-border bg-muted px-5 py-4">
        <p className="text-[0.9rem] text-muted-foreground">{t('actors.note')}</p>
      </section>

      <Modal
        open={open}
        title={editing ? t('actors.editAiTitle') : t('actors.addAi')}
        onClose={() => !submitting && setOpen(false)}
        wide
        footer={
          <>
            <Button onClick={() => setOpen(false)} disabled={submitting}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              loading={submitting}
              onClick={() =>
                (document.getElementById('actor-form') as HTMLFormElement | null)?.requestSubmit()
              }
            >
              {t('common.save')}
            </Button>
          </>
        }
      >
        <form id="actor-form" className="flex flex-col gap-3.5" onSubmit={onSubmit}>
          {formError ? <Alert variant="error">{formError.summary}</Alert> : null}

          <Field label={t('actors.name')} error={formError?.fieldErrors.name}>
            <TextInput
              value={form.name}
              onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
              placeholder={t('actors.namePlaceholderAi')}
              required
              autoFocus
            />
          </Field>

          <Field label={t('actors.description')} error={formError?.fieldErrors.description}>
            <TextArea
              value={form.description}
              onChange={(e) =>
                setForm((p) => ({ ...p, description: e.target.value }))
              }
              rows={2}
              placeholder={t('actors.descriptionPlaceholder')}
            />
          </Field>

          <label className="inline-flex items-center gap-2 text-[0.92rem] text-heading">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={form.enabled}
              onChange={(e) =>
                setForm((p) => ({ ...p, enabled: e.target.checked }))
              }
            />
            <span>{t('actors.enabled')}</span>
          </label>

          {modelsError ? (
            <Alert variant="error" title={t('actors.modelsLoadFailed')}>
              {modelsError.summary}
              <div className="mt-2">
                <Button size="sm" onClick={() => void reloadModels()}>
                  {t('common.retry')}
                </Button>
              </div>
            </Alert>
          ) : null}

          {modelsStatus === 'loading' && !modelsCatalog ? <Spinner /> : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label={t('actors.provider')} error={formError?.fieldErrors.provider}>
              <Select
                value={form.provider}
                onValueChange={onProviderChange}
                options={providerOptions}
                placeholder={t('actors.providerPlaceholder')}
                disabled={providerOptions.length === 0}
              />
            </Field>
            <Field label={t('actors.model')} error={formError?.fieldErrors.model}>
              <Select
                value={form.model}
                onValueChange={onModelChange}
                options={modelOptions}
                placeholder={t('actors.modelPlaceholder')}
                disabled={!form.provider || modelOptions.length === 0}
              />
            </Field>
          </div>
          <Field
            label={t('actors.thinkingLevel')}
            hint={
              form.model && thinkingLevels.length === 0
                ? t('actors.noThinkingLevels')
                : undefined
            }
            error={formError?.fieldErrors.thinking_level}
          >
            <Select
              value={form.thinking_level}
              onValueChange={(thinking_level) =>
                setForm((p) => ({
                  ...p,
                  thinking_level: thinking_level as ThinkingLevel,
                }))
              }
              options={thinkingLevelOptions}
              placeholder={t('actors.thinkingLevelPlaceholder')}
              disabled={!form.model || thinkingLevelOptions.length === 0}
            />
          </Field>
          <Field
            label={t('actors.systemPrompt')}
            hint={t('actors.systemPromptHint')}
            error={formError?.fieldErrors.system_prompt}
          >
            <TextArea
              value={form.system_prompt}
              onChange={(e) =>
                setForm((p) => ({ ...p, system_prompt: e.target.value }))
              }
              rows={5}
              placeholder={t('actors.systemPromptPlaceholder')}
            />
          </Field>
        </form>
      </Modal>
    </div>
  )
}

function ActorCard({
  actor,
  onEdit,
  onToggle,
}: {
  actor: Actor
  onEdit: () => void
  onToggle: () => void
}) {
  const { t } = useI18n()
  return (
    <article
      className={cn(
        'rounded-md border border-border bg-background p-3.5',
        !actor.enabled && 'opacity-65',
      )}
    >
      <div className="mb-2 flex items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3>{actor.name}</h3>
          <Badge variant="accent">{t('actors.kindAi')}</Badge>
          {!actor.enabled ? <Badge>{t('actors.disabled')}</Badge> : null}
        </div>
        <div className="flex justify-end gap-0.5 whitespace-nowrap">
          <Button size="sm" variant="ghost" onClick={onEdit}>
            {t('common.edit')}
          </Button>
          <Button size="sm" variant="ghost" onClick={onToggle}>
            {actor.enabled ? t('actors.disable') : t('actors.enable')}
          </Button>
        </div>
      </div>
      {actor.description ? (
        <p className="text-[0.9rem] text-muted-foreground">{actor.description}</p>
      ) : null}
      <dl className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(140px,1fr))] gap-x-4 gap-y-3">
        <div>
          <dt className="mb-0.5 text-[0.78rem] text-muted-foreground">{t('actors.provider')}</dt>
          <dd className="text-heading">{actor.provider ?? '—'}</dd>
        </div>
        <div>
          <dt className="mb-0.5 text-[0.78rem] text-muted-foreground">{t('actors.model')}</dt>
          <dd className="font-mono text-[0.86em] text-heading">{actor.model ?? '—'}</dd>
        </div>
        <div>
          <dt className="mb-0.5 text-[0.78rem] text-muted-foreground">{t('actors.thinkingLevel')}</dt>
          <dd className="text-heading">{actor.thinking_level ?? '—'}</dd>
        </div>
      </dl>
    </article>
  )
}
