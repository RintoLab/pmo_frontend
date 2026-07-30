import { ChevronDown } from 'lucide-react'
import type {
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react'
import { cn } from '@/lib/utils'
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

export function Select({
  className,
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className="relative block">
      <select
        data-slot="select"
        className={cn(
          'w-full cursor-pointer appearance-none rounded-md border border-input bg-card px-2.5 py-[9px] pr-8 text-card-foreground outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/15 disabled:cursor-not-allowed disabled:opacity-50',
          className,
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden
        className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted-foreground"
      />
    </span>
  )
}
