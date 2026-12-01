import { cva } from 'class-variance-authority'

export const badgeVariants = cva(
  'inline-flex items-center rounded-[3px] px-1.5 py-0.5 text-[11px] font-semibold whitespace-nowrap',
  {
    variants: {
      variant: {
        // Soft tints are mixed against the elevated surface (opaque) so contrast
        // does not depend on whatever sits behind the badge (WCAG AA ≥4.5:1).
        muted: 'bg-muted text-muted-foreground',
        success:
          'bg-[color-mix(in_srgb,var(--success)_10%,var(--bg-elevated))] text-success',
        accent:
          'bg-[color-mix(in_srgb,var(--accent)_10%,var(--bg-elevated))] text-primary',
        danger:
          'bg-[color-mix(in_srgb,var(--danger)_10%,var(--bg-elevated))] text-destructive',
        warning:
          'bg-[color-mix(in_srgb,var(--warning)_10%,var(--bg-elevated))] text-warning',
      },
    },
    defaultVariants: {
      variant: 'muted',
    },
  },
)
