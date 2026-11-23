import { useRef, useState } from 'react'

import { PIN_LENGTH } from '@/core/services'

import { formatCountdown, useRemainingMs } from '../lib/countdown'
import { describePinFailure } from '../lib/pinMessages'
import { useSecurity } from '../state/securityContext'
import { PinInput } from './PinInput'

/**
 * Layar kunci. Selama tampil, konten aplikasi tidak dirender. Pemeriksaan PIN dan batas
 * percobaan dilakukan service; layar ini hanya menampilkan hasilnya.
 */
export function LockScreen() {
  const { state, unlock } = useSecurity()
  const lockedUntil = state.status === 'locked' ? state.lockedUntil : undefined
  const remaining = useRemainingMs(lockedUntil)
  const isLocked = remaining > 0
  const [pin, setPin] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)

  const submit = async (value: string) => {
    if (busyRef.current || value.length !== PIN_LENGTH) return
    busyRef.current = true
    setBusy(true)
    setMessage(null)
    try {
      const result = await unlock(value)
      if (!result.ok) {
        setPin('')
        setMessage(describePinFailure(result))
      }
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const handleChange = (value: string) => {
    setPin(value)
    if (value.length === PIN_LENGTH) void submit(value)
  }

  return (
    <main className="grid min-h-dvh place-items-center bg-near-black px-gutter text-soft-white">
      <section
        aria-labelledby="lock-title"
        className="w-full max-w-sm rounded-card border border-soft-white/10 bg-charcoal/60 p-6 shadow-card"
      >
        <p className="text-[0.625rem] font-medium uppercase tracking-[0.24em] text-muted-sage/80">
          NADI
        </p>
        <h1 id="lock-title" className="mt-1 text-xl font-semibold">
          Aplikasi terkunci
        </h1>
        <p className="mt-1.5 text-sm text-muted-sage">
          Masukkan PIN {PIN_LENGTH} digit untuk membuka.
        </p>

        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            void submit(pin)
          }}
          className="mt-5"
        >
          <PinInput
            id="lock-pin"
            label="PIN"
            value={pin}
            onChange={handleChange}
            disabled={busy || isLocked}
            autoFocus
          />
        </form>

        {isLocked ? (
          <p role="alert" className="mt-4 text-sm font-medium">
            Terlalu banyak percobaan gagal. Coba lagi dalam {formatCountdown(remaining)}.
          </p>
        ) : message ? (
          <p role="alert" className="mt-4 text-sm font-medium">
            {message}
          </p>
        ) : null}

        <p className="mt-5 text-xs leading-relaxed text-muted-sage">
          Lupa PIN belum memiliki mekanisme pemulihan.
        </p>
      </section>
    </main>
  )
}
