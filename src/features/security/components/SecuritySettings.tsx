import { useRef, useState } from 'react'

import { AUTO_LOCK_MS, PIN_LENGTH } from '@/core/services'
import {
  PRIMARY_BUTTON_CLASS,
  SECONDARY_BUTTON_CLASS,
} from '@/features/finance/components/FormField'

import { formatCountdown } from '../lib/countdown'
import { useSecurity, type PinResult } from '../state/securityContext'
import { PinInput } from './PinInput'

type Mode = 'view' | 'setup' | 'change' | 'disable'
type Field = 'current' | 'next' | 'confirm'

const FIELD_LABELS: Record<Field, string> = {
  current: 'PIN saat ini',
  next: 'PIN baru',
  confirm: 'Ulangi PIN baru',
}

const MODE_FIELDS: Record<Exclude<Mode, 'view'>, Field[]> = {
  setup: ['next', 'confirm'],
  change: ['current', 'next', 'confirm'],
  disable: ['current'],
}

const MODE_SUBMIT: Record<Exclude<Mode, 'view'>, string> = {
  setup: 'Aktifkan PIN',
  change: 'Simpan PIN baru',
  disable: 'Nonaktifkan PIN',
}

function failureMessage(result: Exclude<PinResult, { ok: true }>): string {
  if (result.reason === 'wrong') {
    return `PIN saat ini salah. Sisa ${result.attemptsLeft} percobaan sebelum dikunci sementara.`
  }
  if (result.reason === 'locked') {
    const remaining = Math.max(0, result.lockedUntil.getTime() - Date.now())
    return `Terlalu banyak percobaan gagal. Coba lagi dalam ${formatCountdown(remaining)}.`
  }
  return result.message
}

/**
 * Pengaturan PIN (PRD 9.4): aktifkan, ubah, dan nonaktifkan. Mengubah atau menonaktifkan
 * selalu meminta PIN saat ini. Biometrik belum tersedia (menunggu keputusan mekanisme).
 */
export function SecuritySettings() {
  const { state, setupPin, changePin, disablePin } = useSecurity()
  const [mode, setMode] = useState<Mode>('view')
  const [values, setValues] = useState<Record<Field, string>>({
    current: '',
    next: '',
    confirm: '',
  })
  const [message, setMessage] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)

  if (state.status !== 'unlocked') return null
  const pinEnabled = state.pinEnabled

  const open = (next: Mode) => {
    setValues({ current: '', next: '', confirm: '' })
    setMessage(null)
    setNotice(null)
    setMode(next)
  }

  const submit = async () => {
    if (busyRef.current || mode === 'view') return
    const fields = MODE_FIELDS[mode]

    if (fields.some((field) => values[field].length !== PIN_LENGTH)) {
      setMessage(`PIN harus berupa ${PIN_LENGTH} digit angka.`)
      return
    }
    if (fields.includes('confirm') && values.next !== values.confirm) {
      setMessage('PIN baru dan ulangannya tidak sama.')
      return
    }

    busyRef.current = true
    setBusy(true)
    setMessage(null)
    try {
      const result =
        mode === 'setup'
          ? await setupPin(values.next)
          : mode === 'change'
            ? await changePin(values.current, values.next)
            : await disablePin(values.current)

      if (result.ok) {
        setNotice(
          mode === 'setup'
            ? 'PIN diaktifkan.'
            : mode === 'change'
              ? 'PIN diganti.'
              : 'PIN dinonaktifkan.',
        )
        setValues({ current: '', next: '', confirm: '' })
        setMode('view')
      } else {
        setValues((current) => ({ ...current, current: '' }))
        setMessage(failureMessage(result))
      }
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  return (
    <div>
      <p className="text-sm text-soft-white">PIN: {pinEnabled ? 'aktif' : 'nonaktif'}</p>
      <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-relaxed text-muted-sage">
        <li>PIN melindungi akses melalui antarmuka aplikasi.</li>
        <li>Database lokal di perangkat ini belum dienkripsi.</li>
        <li>
          Lupa PIN belum memiliki mekanisme pemulihan. Satu-satunya jalan saat ini adalah menghapus
          data situs di peramban, yang ikut menghapus seluruh data aplikasi di perangkat ini.
        </li>
        {pinEnabled ? (
          <li>
            Aplikasi terkunci otomatis setelah {AUTO_LOCK_MS / 60_000} menit di latar belakang.
          </li>
        ) : null}
      </ul>

      {notice ? (
        <p role="status" className="mt-3 text-sm font-medium text-soft-mint">
          {notice}
        </p>
      ) : null}

      {mode === 'view' ? (
        <div className="mt-4 flex flex-wrap gap-3">
          {pinEnabled ? (
            <>
              <button
                type="button"
                onClick={() => open('change')}
                className={SECONDARY_BUTTON_CLASS}
              >
                Ubah PIN
              </button>
              <button
                type="button"
                onClick={() => open('disable')}
                className={SECONDARY_BUTTON_CLASS}
              >
                Nonaktifkan PIN
              </button>
            </>
          ) : (
            <button type="button" onClick={() => open('setup')} className={SECONDARY_BUTTON_CLASS}>
              Aktifkan PIN
            </button>
          )}
        </div>
      ) : (
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            void submit()
          }}
          className="mt-4 flex flex-col gap-4"
        >
          {MODE_FIELDS[mode].map((field, index) => (
            <PinInput
              key={`${mode}-${field}`}
              id={`security-${field}`}
              label={FIELD_LABELS[field]}
              value={values[field]}
              onChange={(value) => setValues((current) => ({ ...current, [field]: value }))}
              disabled={busy}
              autoFocus={index === 0}
            />
          ))}
          {message ? (
            <p role="alert" className="text-sm font-medium">
              {message}
            </p>
          ) : null}
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => open('view')}
              className={SECONDARY_BUTTON_CLASS}
            >
              Batal
            </button>
            <button type="submit" disabled={busy} className={PRIMARY_BUTTON_CLASS}>
              {busy ? 'Memproses…' : MODE_SUBMIT[mode]}
            </button>
          </div>
        </form>
      )}
    </div>
  )
}
