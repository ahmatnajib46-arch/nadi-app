import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import type {
  CreateCategoryInput,
  CreateTransactionInput,
  DuplicateCandidate,
  FinanceServices,
  SaveOpeningBalanceInput,
  UpdateCategoryInput,
  UpdateTransactionInput,
} from '@/core/services'
import { getMonthRangeInTimeZone } from '@/shared/utils/timezone'

import { describeServiceError, GENERIC_EXPORT_ERROR, GENERIC_LOAD_ERROR } from '../lib/errors'
import {
  FinanceContext,
  type ActionResult,
  type ExportRequest,
  type ExportResult,
  type FinanceContextValue,
  type FinanceState,
  type HistoryResult,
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
      const [balance, summary, transactions, trash, categories] = await Promise.all([
        services.balance.getBalance(),
        services.balance.getPeriodSummary(range),
        services.transactions.listTransactions(),
        services.transactions.listTrash(),
        services.categories.listCategories({ includeInactive: true }),
      ])

      if (!isStale()) {
        setState({
          status: 'ready',
          profile,
          balance,
          month: { range, summary },
          transactions,
          trash,
          categories,
        })
      }
    } catch (error) {
      console.error('[Finance] Gagal memuat data:', error)
      if (!isStale()) setState({ status: 'error', message: GENERIC_LOAD_ERROR })
    }
  }, [services])

  /**
   * Pembersihan Sampah (Blueprint 8.6): menghapus permanen transaksi yang lewat 30 hari.
   * Kegagalan tidak boleh menghalangi aplikasi; hasilnya true jika ada yang terhapus.
   */
  const purgeExpiredTrash = useCallback(async (): Promise<boolean> => {
    try {
      const { purgedIds } = await services.transactions.purgeExpiredTrash()
      return purgedIds.length > 0
    } catch (error) {
      console.error('[Finance] Gagal membersihkan Sampah:', error)
      return false
    }
  }, [services])

  useEffect(() => {
    let active = true

    // Dibersihkan saat aplikasi dibuka, lalu data dimuat dari database yang sudah bersih.
    void purgeExpiredTrash().then(() => (active ? load() : undefined))

    // Dan setiap aplikasi kembali aktif (PWA yang dibiarkan terbuka berhari-hari).
    const handleVisibility = () => {
      if (document.visibilityState !== 'visible') return
      void purgeExpiredTrash().then((purged) => (purged && active ? load() : undefined))
    }
    document.addEventListener('visibilitychange', handleVisibility)

    return () => {
      active = false
      document.removeEventListener('visibilitychange', handleVisibility)
      // Membatalkan hasil muat yang masih berjalan saat unmount/ganti service.
      loadCounter.current += 1
    }
  }, [load, purgeExpiredTrash])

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
      updateTransaction: (id: string, input: UpdateTransactionInput) =>
        runWrite(() => services.transactions.updateTransaction(id, input)),
      deleteTransaction: (id: string) =>
        runWrite(() => services.transactions.softDeleteTransaction(id)),
      restoreTransaction: (id: string) =>
        runWrite(() => services.transactions.restoreTransaction(id)),
      exportFile: async (request: ExportRequest): Promise<ExportResult> => {
        try {
          const result =
            request.format === 'csv'
              ? await services.exports.exportCsv(request.scope)
              : await services.exports.exportPdf(request.period)
          return { ok: true, ...result }
        } catch (error) {
          return { ok: false, ...describeServiceError(error, GENERIC_EXPORT_ERROR) }
        }
      },
      createCategory: (input: CreateCategoryInput) =>
        runWrite(() => services.categories.createCategory(input)),
      updateCategory: (id: string, changes: UpdateCategoryInput) =>
        runWrite(() => services.categories.updateCategory(id, changes)),
      setCategoryActive: (id: string, isActive: boolean) =>
        runWrite(() => services.categories.setCategoryActive(id, isActive)),
      loadTransactionHistory: async (id: string): Promise<HistoryResult> => {
        try {
          return { ok: true, logs: await services.transactions.listTransactionHistory(id) }
        } catch (error) {
          return { ok: false, ...describeServiceError(error, GENERIC_LOAD_ERROR) }
        }
      },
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
