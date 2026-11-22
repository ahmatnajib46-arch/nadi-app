import { createContext, useContext } from 'react'

import type {
  BalanceSummary,
  CreateTransactionInput,
  DuplicateCandidate,
  PeriodRange,
  PeriodSummary,
  SaveOpeningBalanceInput,
} from '@/core/services'
import type { Category, FinancialProfile, Transaction } from '@/types/finance'

import type { FormError } from '../lib/errors'

/** Data Finance yang ditampilkan setelah saldo awal diatur. */
export type FinanceData = {
  profile: FinancialProfile
  balance: BalanceSummary
  /** Ringkasan bulan berjalan menurut zona waktu profil. */
  month: { range: PeriodRange; summary: PeriodSummary }
  /** Transaksi aktif, terbaru di atas. */
  transactions: Transaction[]
  /** Semua kategori (termasuk tidak aktif) agar riwayat dapat menampilkan namanya. */
  categories: Category[]
}

export type FinanceState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'needs-setup' }
  | ({ status: 'ready' } & FinanceData)

export type ActionResult = { ok: true } | ({ ok: false } & FormError)

export type FinanceContextValue = {
  state: FinanceState
  /** Menyimpan saldo awal lewat service, lalu memuat ulang data. */
  saveOpeningBalance: (input: SaveOpeningBalanceInput) => Promise<ActionResult>
  /** Menyimpan transaksi lewat service, lalu memuat ulang data. Tidak berhasil sebelum service sukses. */
  createTransaction: (input: CreateTransactionInput) => Promise<ActionResult>
  /** Transaksi aktif yang mirip dengan kandidat (hanya untuk peringatan). Gagal = daftar kosong. */
  findDuplicates: (candidate: DuplicateCandidate) => Promise<Transaction[]>
  reload: () => Promise<void>
}

export const FinanceContext = createContext<FinanceContextValue | null>(null)

export function useFinance(): FinanceContextValue {
  const value = useContext(FinanceContext)
  if (!value) {
    throw new Error('useFinance harus dipakai di dalam <FinanceProvider>.')
  }
  return value
}
