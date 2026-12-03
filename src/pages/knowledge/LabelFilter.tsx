import type { HabitLabel } from '@/api/knowledge'
import { Field, Select } from '@/components/ui/field'
import type { AsyncState } from '@/hooks/useAsync'
import { useT } from '@/i18n/context'
import { KnowledgeError } from './KnowledgeUI'
import { labelOption } from './labelOption'

export function LabelFilter({ value, onChange, catalogue }: {
  value: string
  onChange: (id: string) => void
  catalogue: AsyncState<HabitLabel[]> & { reload: () => void }
}) {
  const t = useT()
  return <>
    <Field label={t('knowledge.labels.filter')}>
      <Select aria-label={t('knowledge.labels.filter')} value={value} placeholder={value} onValueChange={onChange}
        options={[{ value: '', label: t('knowledge.all') }, ...(catalogue.data ?? []).map(labelOption)]} />
    </Field>
    {catalogue.status === 'error' && <KnowledgeError error={catalogue.error} retry={catalogue.reload} />}
  </>
}
