import { useRef, useState } from 'react'

import { formatRupiah } from '@/shared/utils/currency'
import { formatLongDate } from '@/shared/utils/dateFormat'
import { parseDateInputValue, toDateInputValue, zonedTimeToInstant } from '@/shared/utils/timezone'
import type { FinancialProfile } from '@/types/finance'

import { AmountInput } from '../components/AmountInput'
import {
  CONTROL_CLASS,
  FormField,
  PRIMARY_BUTTON_CLASS,
  SECONDARY_BUTTON_CLASS,
} from '../components/FormField'
import { useFinance } from '../state/financeContext'

type Mode = 'view' | 'edit' | 'confirm'
type Errors = Partial<Record<'amount' | 'date', string>>

/**
 * Melihat dan mengubah saldo awal. Perubahan wajib dikonfirmasi (PRD aturan bisnis 14) dan
 * dicatat audit oleh service. Zona waktu tidak diubah dari sini.
 */
export function OpeningBalanceEditor({ profile }: { profile: FinancialProfile }) {
  const { saveOpeningBalance } = useFinance()
  const zone = profile.timezone
  const [mode, setMode] = useState<Mode>('view')
  const [digits, setDigits] = useState('')
  const [dateValue, setDateValue] = useState('')
  const [errors, setErrors] = useState<Errors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)

  const startEdit = () => {
    setDigits(String(profile.openingBalance))
    setDateValue(toDateInputValue(profile.openingBalanceDate, zone))
    setErrors({})
    setFormError(null)
    setMode('edit')
  }

  const cancel = () => {
    setFormError(null)
    setMode('view')
  }

  const review = () => {
    const next: Errors = {}
    if (digits === '') next.amount = 'Isi saldo awal (boleh 0).'
    if (!parseDateInputValue(dateValue)) next.date = 'Pilih tanggal mulai pencatatan yang valid.'
    setErrors(next)
    if (Object.keys(next).length === 0) setMode('confirm')
  }

  const confirm = async () => {
    const calendarDate = parseDateInputValue(dateValue)
    if (busyRef.current || !calendarDate) return
    busyRef.current = true
    setBusy(true)
    setFormError(null)
    try {
      const result = await saveOpeningBalance({
        amount: Number(digits),
        date: zonedTimeToInstant(calendarDate, 12, 0, zone),
        confirmChange: true,
      })
      if (result.ok) setMode('view')
      else setFormError(result.message)
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  return (
    <div>
      <dl className="flex flex-col gap-3 text-sm">
        <div className="flex flex-col gap-0.5">
          <dt className="text-xs text-muted-sage">Saldo awal</dt>
          <dd data-testid="opening-balance-value" className="text-soft-white">
            {formatRupiah(profile.openingBalance)}
          </dd>
        </div>
        <div className="flex flex-col gap-0.5">
          <dt className="text-xs text-muted-sage">Tanggal mulai pencatatan</dt>
          <dd className="text-soft-white">{formatLongDate(profile.openingBalanceDate, zone)}</dd>
        </div>
      </dl>

      {mode === 'view' ? (
        <button type="button" onClick={startEdit} className={`${SECONDARY_BUTTON_CLASS} mt-4`}>
          Ubah saldo awal
        </button>
      ) : null}

      {mode === 'edit' ? (
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            review()
          }}
          className="mt-4 flex flex-col gap-4"
        >
          <FormField id="profile-opening-amount" label="Saldo awal baru" error={errors.amount}>
            {(control) => <AmountInput {...control} digits={digits} onDigitsChange={setDigits} />}
          </FormField>
          <FormField
            id="profile-opening-date"
            label="Tanggal mulai pencatatan baru"
            error={errors.date}
          >
            {(control) => (
              <input
                {...control}
                type="date"
                value={dateValue}
                onChange={(event) => setDateValue(event.target.value)}
                className={CONTROL_CLASS}
              />
            )}
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <button type="button" onClick={cancel} className={SECONDARY_BUTTON_CLASS}>
              Batal
            </button>
            <button type="submit" className={PRIMARY_BUTTON_CLASS}>
              Lanjutkan
            </button>
          </div>
        </form>
      ) : null}

      {mode === 'confirm' ? (
        <div
          role="group"
          aria-label="Konfirmasi ubah saldo awal"
          className="mt-4 flex flex-col gap-4"
        >
          <p className="text-sm leading-relaxed text-muted-sage">
            Saldo awal akan menjadi {formatRupiah(Number(digits))}. Saldo dan ringkasan dihitung
            ulang, dan perubahan ini dicatat. Lanjutkan?
          </p>
          {formError ? (
            <p role="alert" className="rounded-card border border-soft-white/20 p-3 text-sm">
              {formError}
            </p>
          ) : null}
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => setMode('edit')}
              className={SECONDARY_BUTTON_CLASS}
            >
              Kembali
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void confirm()}
              className={PRIMARY_BUTTON_CLASS}
            >
              {busy ? 'Menyimpan…' : 'Ya, ubah'}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
