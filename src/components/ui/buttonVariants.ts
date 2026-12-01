import { cva } from 'class-variance-authority'

export const buttonVariants = cva(
  "inline-flex cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-[3px] border border-transparent font-semibold transition-colors outline-none focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-1 disabled:cursor-not-allowed disabled:opacity-55 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        primary: 'bg-control-primary text-control-primary-text hover:bg-control-primary-hover',
        secondary:
          'border-input bg-card text-card-foreground hover:bg-muted-hover',
        danger:
          'border-destructive/25 bg-destructive-soft text-destructive hover:bg-destructive/15',
        ghost: 'text-muted-foreground hover:bg-muted hover:text-card-foreground',
      },
      size: {
        md: 'min-h-[30px] px-2.5 py-1 text-[13px]',
        sm: 'min-h-[28px] px-2 py-1 text-xs',
        icon: 'size-[30px]',
      },
    },
    defaultVariants: {
      variant: 'secondary',
      size: 'md',
    },
  },
)
