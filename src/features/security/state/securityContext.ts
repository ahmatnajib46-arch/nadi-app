import { createContext, useContext } from 'react'

export type SecurityState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  /** Terkunci: konten aplikasi tidak dirender sama sekali. */
  | { status: 'locked'; lockedUntil?: Date }
  | { status: 'unlocked'; pinEnabled: boolean }

/** Hasil operasi PIN yang siap ditampilkan; tidak pernah memuat PIN. */
export type PinResult =
  | { ok: true }
  | { ok: false; reason: 'wrong'; attemptsLeft: number }
  | { ok: false; reason: 'locked'; lockedUntil: Date }
  | { ok: false; reason: 'error'; message: string }

export type SecurityContextValue = {
  state: SecurityState
  /** Memeriksa PIN; bila benar, aplikasi terbuka. */
  unlock: (pin: string) => Promise<PinResult>
  /** Mengunci aplikasi sekarang (juga dipakai auto-lock). */
  lock: () => void
  setupPin: (pin: string) => Promise<PinResult>
  changePin: (currentPin: string, newPin: string) => Promise<PinResult>
  disablePin: (currentPin: string) => Promise<PinResult>
  /** Memuat ulang status keamanan setelah gagal. */
  retry: () => Promise<void>
}

export const SecurityContext = createContext<SecurityContextValue | null>(null)

export function useSecurity(): SecurityContextValue {
  const value = useContext(SecurityContext)
  if (!value) throw new Error('useSecurity harus dipakai di dalam <SecurityProvider>.')
  return value
}
