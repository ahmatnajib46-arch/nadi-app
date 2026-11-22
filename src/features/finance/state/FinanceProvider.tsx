import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import type {
  CreateTransactionInput,
  DuplicateCandidate,
  FinanceServices,
  SaveOpeningBalanceInput,
} from '@/core/services'
import { getMonthRangeInTimeZone } from '@/shared/utils/timezone'

import { describeServiceError, GENERIC_LOAD_ERROR } from '../lib/errors'
import {
  FinanceContext,
  type ActionResult,
  type FinanceContextValue,
  type FinanceState,
} from './financeContext'

type FinanceProviderProps = {
  services: FinanceServices
  children: ReactNode
}

/**
 * Memuat dan menyimpan data Finance MELALUI service (bukan database). UI hanya membaca
 * `state` dan memanggil aksi; setiap aksi sukses memuat ulang data sehingga saldo,
 * ringkasan, dan riwayat selalu konsisten tanpa reload halaman.
 */
export function FinanceProvider({ services, children }: FinanceProviderProps) {
  const [state, setState] = useState<FinanceState>({ status: 'loading' })
  const loadCounter = useRef(0)
  const writing = useRef(false)

  const load = useCallback(async (): Promise<void> => {
    const loadId = ++loadCounter.current
    const isStale = () => loadId !== loadCounter.current

    try {
      const profile = await services.profile.getProfile()
      if (!profile) {
        if (!isStale()) setState({ status: 'needs-setup' })
        return
      }

      const range = getMonthRangeInTimeZone(new Date(), profile.timezone)
      const [balance, summary, transactions, categories] = await Promise.all([
        services.balance.getBalance(),
        services.balance.getPeriodSummary(range),
        services.transactions.listTransactions(),
        services.categories.listCategories({ includeInactive: true }),
      ])

      if (!isStale()) {
        setState({
          status: 'ready',
          profile,
          balance,
          month: { range, summary },
          transactions,
          categories,
        })
      }
    } catch (error) {
      console.error('[Finance] Gagal memuat data:', error)
      if (!isStale()) setState({ status: 'error', message: GENERIC_LOAD_ERROR })
    }
  }, [services])

  useEffect(() => {
    void load()
    return () => {
      // Membatalkan hasil muat yang masih berjalan saat unmount/ganti service.
      loadCounter.current += 1
    }
  }, [load])

  /** Satu penulisan pada satu waktu: mencegah double submission di lapisan state. */
  const runWrite = useCallback(
    async (work: () => Promise<unknown>): Promise<ActionResult> => {
      if (writing.current) {
        return { ok: false, message: 'Penyimpanan sedang berlangsung. Tunggu sebentar.' }
      }
      writing.current = true

      try {
        await work()
      } catch (error) {
        return { ok: false, ...describeServiceError(error) }
      } finally {
        writing.current = false
      }

      // Data sudah tersimpan; muat ulang agar tampilan konsisten.
      await load()
      return { ok: true }
    },
    [load],
  )

  const value = useMemo<FinanceContextValue>(
    () => ({
      state,
      reload: load,
      saveOpeningBalance: (input: SaveOpeningBalanceInput) =>
        runWrite(() => services.profile.saveOpeningBalance(input)),
      createTransaction: (input: CreateTransactionInput) =>
        runWrite(() => services.transactions.createTransaction(input)),
      findDuplicates: async (candidate: DuplicateCandidate) => {
        try {
          return await services.transactions.findPossibleDuplicates(candidate)
        } catch (error) {
          // Peringatan duplikat bersifat bantuan; kegagalannya tidak boleh menghalangi pencatatan.
          console.error('[Finance] Gagal memeriksa transaksi serupa:', error)
          return []
        }
      },
    }),
    [state, load, runWrite, services],
  )

  return <FinanceContext.Provider value={value}>{children}</FinanceContext.Provider>
}
