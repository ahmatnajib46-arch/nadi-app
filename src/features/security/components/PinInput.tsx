import { useEffect, useRef } from 'react'

import { PIN_LENGTH } from '@/core/services'
import { CONTROL_CLASS, FormField } from '@/features/finance/components/FormField'
import { cn } from '@/shared/utils/cn'

type PinInputProps = {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  error?: string
  hint?: string
  disabled?: boolean
  autoFocus?: boolean
}

/** Kolom PIN 6 digit: hanya angka, tersamarkan, tanpa isi otomatis peramban. */
export function PinInput({
  id,
  label,
  value,
  onChange,
  error,
  hint,
  disabled,
  autoFocus,
}: PinInputProps) {
  const ref = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (autoFocus && !disabled) ref.current?.focus()
  }, [autoFocus, disabled])

  return (
    <FormField id={id} label={label} error={error} hint={hint}>
      {(control) => (
        <input
          {...control}
          ref={ref}
          type="password"
          inputMode="numeric"
          autoComplete="off"
          maxLength={PIN_LENGTH}
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value.replace(/\D/g, '').slice(0, PIN_LENGTH))}
          className={cn(CONTROL_CLASS, 'text-center text-xl tracking-[0.6em]')}
        />
      )}
    </FormField>
  )
}
