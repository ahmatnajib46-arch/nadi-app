import type { ReactNode } from 'react'

import { cn } from '@/shared/utils/cn'

/** Kelas bersama untuk kontrol form (input/select/textarea). */
export const CONTROL_CLASS =
  'w-full rounded-card border border-soft-white/15 bg-near-black/70 px-3.5 py-2.5 text-base text-soft-white placeholder:text-muted-sage/60 focus-visible:border-soft-mint/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-soft-mint disabled:opacity-60 aria-[invalid=true]:border-soft-white/60'

export const PRIMARY_BUTTON_CLASS =
  'inline-flex items-center justify-center rounded-pill bg-soft-mint px-5 py-3 text-sm font-semibold text-near-black transition-opacity duration-200 hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-soft-mint disabled:cursor-not-allowed disabled:opacity-60'

export const SECONDARY_BUTTON_CLASS =
  'inline-flex items-center justify-center rounded-pill border border-soft-white/15 bg-soft-white/5 px-5 py-3 text-sm font-medium text-soft-white transition-colors duration-200 hover:border-soft-mint/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-soft-mint disabled:cursor-not-allowed disabled:opacity-60'

export type ControlA11yProps = {
  id: string
  'aria-invalid': true | undefined
  'aria-describedby': string | undefined
}

type FormFieldProps = {
  id: string
  label: string
  hint?: string
  error?: string
  className?: string
  children: (control: ControlA11yProps) => ReactNode
}

/** Label + kontrol + petunjuk + pesan error yang terhubung lewat aria. */
export function FormField({ id, label, hint, error, className, children }: FormFieldProps) {
  const hintId = hint ? `${id}-hint` : undefined
  const errorId = error ? `${id}-error` : undefined
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-sm font-medium text-soft-white">
        {label}
      </label>
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': describedBy })}
      {hint ? (
        <p id={hintId} className="text-xs leading-relaxed text-muted-sage">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} role="alert" className="text-xs font-medium text-soft-white">
          {error}
        </p>
      ) : null}
    </div>
  )
}
