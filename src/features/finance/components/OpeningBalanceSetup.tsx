import { useMemo, useRef, useState, type FormEvent } from 'react'

import {
  getDeviceTimeZone,
  normalizeTimeZone,
  parseDateInputValue,
  toDateInputValue,
  zonedTimeToInstant,
} from '@/shared/utils/timezone'

import { useFinance } from '../state/financeContext'
import { AmountInput } from './AmountInput'
import { CONTROL_CLASS, FormField, PRIMARY_BUTTON_CLASS } from './FormField'

type OpeningBalanceSetupProps = {
  /** Dipanggil setelah service mengonfirmasi saldo awal tersimpan. */
  onDone: () => void
}

type Errors = Partial<Record<'amount' | 'date' | 'timezone', string>>

const PREFERRED_ZONES = ['Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura']

function listTimeZones(deviceZone: string): string[] {
  const supported =
    typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : []
  return [...new Set([deviceZone, ...PREFERRED_ZONES, ...supported])]
}

/**
 * Setup saldo awal (first-run). Saldo awal BUKAN pemasukan dan tidak membuat transaksi.
 * Tanggal mulai ditafsirkan pada zona waktu yang dipilih dan keduanya disimpan di profil.
 */
export function OpeningBalanceSetup({ onDone }: OpeningBalanceSetupProps) {
  const { saveOpeningBalance } = useFinance()
  const deviceZone = useMemo(() => getDeviceTimeZone(), [])
  const zones = useMemo(() => listTimeZones(deviceZone), [deviceZone])

  const [amountDigits, setAmountDigits] = useState('')
  const [timezone, setTimezone] = useState(deviceZone)
  const [dateValue, setDateValue] = useState(() => toDateInputValue(new Date(), deviceZone))
  const [errors, setErrors] = useState<Errors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const submittingRef = useRef(false)
  const dateTouched = useRef(false)

  const handleTimezoneChange = (next: string) => {
    setTimezone(next)
    // Selama tanggal belum diubah pengguna, "hari ini" mengikuti zona waktu yang dipilih.
    if (!dateTouched.current) setDateValue(toDateInputValue(new Date(), next))
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (submittingRef.current) return

    const nextErrors: Errors = {}
    if (amountDigits === '') nextErrors.amount = 'Isi saldo awal (boleh 0).'

    const calendarDate = parseDateInputValue(dateValue)
    if (!calendarDate) nextErrors.date = 'Pilih tanggal mulai pencatatan yang valid.'

    let zone = timezone
    try {
      zone = normalizeTimeZone(timezone)
    } catch {
      nextErrors.timezone = 'Pilih zona waktu yang valid.'
    }

    setErrors(nextErrors)
    setFormError(null)
    if (Object.keys(nextErrors).length > 0 || !calendarDate) return

    submittingRef.current = true
    setSubmitting(true)
    try {
      const result = await saveOpeningBalance({
        amount: Number(amountDigits),
        date: zonedTimeToInstant(calendarDate, 12, 0, zone),
        timezone: zone,
      })

      if (result.ok) {
        onDone()
        return
      }

      if (result.field === 'amount' || result.field === 'date' || result.field === 'timezone') {
        setErrors({ [result.field]: result.message })
      } else {
        setFormError(result.message)
      }
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  return (
    <section
      aria-labelledby="opening-balance-title"
      className="rounded-card border border-soft-white/10 bg-charcoal/60 p-5 shadow-card"
    >
      <h3 id="opening-balance-title" className="text-lg font-semibold text-soft-white">
        Atur saldo awal
      </h3>
      <p className="mt-1.5 text-sm leading-relaxed text-muted-sage">
        Masukkan uang yang kamu miliki saat mulai mencatat. Saldo awal bukan pemasukan dan hanya
        menjadi dasar perhitungan saldo.
      </p>

      <form onSubmit={handleSubmit} noValidate className="mt-5 flex flex-col gap-4">
        <FormField id="opening-amount" label="Saldo awal" error={errors.amount}>
          {(control) => (
            <AmountInput
              {...control}
              digits={amountDigits}
              onDigitsChange={setAmountDigits}
              disabled={submitting}
            />
          )}
        </FormField>

        <FormField
          id="opening-date"
          label="Tanggal mulai pencatatan"
          hint="Transaksi sebelum tanggal ini tidak dihitung ke saldo."
          error={errors.date}
        >
          {(control) => (
            <input
              {...control}
              type="date"
              value={dateValue}
              disabled={submitting}
              onChange={(event) => {
                dateTouched.current = true
                setDateValue(event.target.value)
              }}
              className={CONTROL_CLASS}
            />
          )}
        </FormField>

        <FormField
          id="opening-timezone"
          label="Zona waktu"
          hint="Batas tanggal dihitung menurut zona waktu ini dan tidak berubah saat zona waktu perangkat berubah."
          error={errors.timezone}
        >
          {(control) => (
            <select
              {...control}
              value={timezone}
              disabled={submitting}
              onChange={(event) => handleTimezoneChange(event.target.value)}
              className={CONTROL_CLASS}
            >
              {zones.map((zone) => (
                <option key={zone} value={zone}>
                  {zone}
                </option>
              ))}
            </select>
          )}
        </FormField>

        {formError ? (
          <p role="alert" className="rounded-card border border-soft-white/20 p-3 text-sm">
            {formError}
          </p>
        ) : null}

        <button type="submit" disabled={submitting} className={PRIMARY_BUTTON_CLASS}>
          {submitting ? 'Menyimpan…' : 'Mulai mencatat'}
        </button>
      </form>
    </section>
  )
}
