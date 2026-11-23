import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'

import { onVisibilityChange } from '@/core/platform/lifecycle/visibility'
import {
  AUTO_LOCK_MS,
  ValidationError,
  type SecurityService,
  type VerifyOutcome,
} from '@/core/services'
import { useUiStore } from '@/stores/uiStore'

import {
  SecurityContext,
  type PinResult,
  type SecurityContextValue,
  type SecurityState,
} from './securityContext'

const LOAD_ERROR = 'Status keamanan tidak dapat dimuat. Aplikasi tetap terkunci. Coba lagi.'
const GENERIC_PIN_ERROR =
  'PIN tidak dapat diproses di perangkat ini. Pastikan aplikasi dibuka lewat HTTPS, lalu coba lagi.'

function toResult(outcome: VerifyOutcome): PinResult {
  if (outcome.ok) return { ok: true }
  return outcome.reason === 'wrong'
    ? { ok: false, reason: 'wrong', attemptsLeft: outcome.attemptsLeft }
    : { ok: false, reason: 'locked', lockedUntil: outcome.lockedUntil }
}

function toError(error: unknown): PinResult {
  if (error instanceof ValidationError)
    return { ok: false, reason: 'error', message: error.message }
  console.error('[Security] Kesalahan tak terduga:', error)
  return { ok: false, reason: 'error', message: GENERIC_PIN_ERROR }
}

/**
 * Menyimpan status kunci aplikasi (hanya state UI). Gagal tertutup: selama status belum
 * diketahui atau gagal dimuat, konten aplikasi tidak ditampilkan. Setiap pembukaan aplikasi
 * baru dimulai dalam keadaan terkunci bila PIN aktif.
 */
export function SecurityProvider({
  security,
  children,
}: {
  security: SecurityService
  children: ReactNode
}) {
  const [state, setState] = useState<SecurityState>({ status: 'loading' })

  const load = useCallback(async () => {
    try {
      const status = await security.getStatus()
      setState(
        status.pinEnabled
          ? { status: 'locked', lockedUntil: status.lockedUntil }
          : { status: 'unlocked', pinEnabled: false },
      )
    } catch (error) {
      console.error('[Security] Gagal memuat status:', error)
      setState({ status: 'error', message: LOAD_ERROR })
    }
  }, [security])

  useEffect(() => {
    void load()
  }, [load])

  const lock = useCallback(() => {
    // Halaman Profil tidak boleh muncul kembali tanpa PIN setelah dibuka.
    useUiStore.getState().closeProfile()
    setState({ status: 'locked' })
    void security
      .getStatus()
      .then((status) => {
        setState((current) =>
          current.status === 'locked'
            ? { status: 'locked', lockedUntil: status.lockedUntil }
            : current,
        )
      })
      .catch(() => undefined)
  }, [security])

  const pinEnabled = state.status === 'unlocked' && state.pinEnabled

  // Auto-lock (PRD 9.4): dihitung dari selisih waktu saat kembali tampil, bukan timer, karena
  // peramban menahan timer pada tab latar belakang. Jam yang mundur dianggap tanda utak-atik.
  useEffect(() => {
    if (!pinEnabled) return
    let hiddenAt: number | null = null

    return onVisibilityChange((visible) => {
      if (!visible) {
        hiddenAt = Date.now()
        return
      }
      const elapsed = hiddenAt === null ? 0 : Date.now() - hiddenAt
      hiddenAt = null
      if (elapsed < 0 || elapsed >= AUTO_LOCK_MS) lock()
    })
  }, [pinEnabled, lock])

  const value = useMemo<SecurityContextValue>(() => {
    const run = async (work: () => Promise<VerifyOutcome | void>): Promise<PinResult> => {
      try {
        const outcome = await work()
        return outcome ? toResult(outcome) : { ok: true }
      } catch (error) {
        return toError(error)
      }
    }

    return {
      state,
      lock,
      retry: load,
      unlock: async (pin) => {
        const result = await run(() => security.verifyPin(pin))
        if (result.ok) setState({ status: 'unlocked', pinEnabled: true })
        else if (result.reason === 'locked')
          setState({ status: 'locked', lockedUntil: result.lockedUntil })
        return result
      },
      setupPin: async (pin) => {
        const result = await run(() => security.setupPin(pin))
        if (result.ok) setState({ status: 'unlocked', pinEnabled: true })
        return result
      },
      changePin: (currentPin, newPin) => run(() => security.changePin(currentPin, newPin)),
      disablePin: async (currentPin) => {
        const result = await run(() => security.disablePin(currentPin))
        if (result.ok) setState({ status: 'unlocked', pinEnabled: false })
        return result
      },
    }
  }, [state, lock, load, security])

  return <SecurityContext.Provider value={value}>{children}</SecurityContext.Provider>
}
