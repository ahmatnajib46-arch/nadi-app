import { extractAmountDigits, formatThousands } from '@/shared/utils/currency'

import { CONTROL_CLASS, type ControlA11yProps } from './FormField'

type AmountInputProps = ControlA11yProps & {
  /** Hanya digit (tanpa pemisah). */
  digits: string
  onDigitsChange: (digits: string) => void
  disabled?: boolean
}

/** Kolom nominal rupiah: menampilkan pemisah ribuan, menyimpan digit murni. */
export function AmountInput({ digits, onDigitsChange, disabled, ...a11y }: AmountInputProps) {
  return (
    <div className="relative">
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-3.5 grid place-items-center text-base text-muted-sage"
      >
        Rp
      </span>
      <input
        {...a11y}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="0"
        disabled={disabled}
        value={formatThousands(digits)}
        onChange={(event) => onDigitsChange(extractAmountDigits(event.target.value))}
        className={`${CONTROL_CLASS} pl-10 tabular-nums`}
      />
    </div>
  )
}
