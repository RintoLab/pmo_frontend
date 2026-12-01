import { ChevronDown } from 'lucide-react'
import type {
  InputHTMLAttributes,
  ReactNode,
  TextareaHTMLAttributes,
} from 'react'
import { cn } from '@/lib/utils'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'

export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string
  hint?: string
  error?: string | string[]
  children: ReactNode
}) {
  const errorText = Array.isArray(error) ? error.join('；') : error
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[0.86rem] font-semibold text-heading">{label}</span>
      {children}
      {hint ? <span className="text-[0.8rem] text-muted-foreground">{hint}</span> : null}
      {errorText ? <span className="text-[0.8rem] text-destructive">{errorText}</span> : null}
    </label>
  )
}

export function TextInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <Input {...props} />
}

export function TextArea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <Textarea rows={4} {...props} />
}

export type SelectOption = {
  value: string
  label: ReactNode
  disabled?: boolean
}

/** Radix Radio 不允许空字符串 value，内部用哨兵映射。 */
const EMPTY_SELECT_VALUE = '__select_empty__'

function toRadioValue(value: string) {
  return value === '' ? EMPTY_SELECT_VALUE : value
}

function fromRadioValue(value: string) {
  return value === EMPTY_SELECT_VALUE ? '' : value
}

/** 表单用下拉：与主题/语言切换一致，基于 DropdownMenu，不用原生 select。 */
export function Select({
  value,
  onValueChange,
  options,
  placeholder,
  disabled,
  className,
  'aria-label': ariaLabel,
}: {
  value: string
  onValueChange: (value: string) => void
  options: ReadonlyArray<SelectOption>
  placeholder?: string
  disabled?: boolean
  className?: string
  'aria-label'?: string
}) {
  const current = options.find((opt) => opt.value === value)
  const display = current?.label ?? placeholder ?? ''

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild disabled={disabled}>
        <button
          type="button"
          data-slot="select"
          aria-label={ariaLabel}
          disabled={disabled}
          className={cn(
            'flex w-full cursor-pointer items-center justify-between gap-2 rounded-md border border-input bg-card min-h-7 px-2 py-1 text-left text-[13px] text-card-foreground outline-none transition-colors focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 data-[state=open]:border-ring data-[state=open]:ring-2 data-[state=open]:ring-ring',
            !current && placeholder ? 'text-muted-foreground' : null,
            className,
          )}
        >
          <span className="min-w-0 flex-1 truncate">{display}</span>
          <ChevronDown
            aria-hidden
            className="size-4 shrink-0 text-muted-foreground"
          />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="max-h-72 min-w-[var(--radix-dropdown-menu-trigger-width)] overflow-y-auto"
      >
        <DropdownMenuRadioGroup
          value={toRadioValue(value)}
          onValueChange={(next) => onValueChange(fromRadioValue(next))}
        >
          {options.map((opt) => (
            <DropdownMenuRadioItem
              key={toRadioValue(opt.value)}
              value={toRadioValue(opt.value)}
              disabled={opt.disabled}
            >
              {opt.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
