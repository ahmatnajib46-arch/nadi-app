import { createContext, useContext } from 'react'

import type {
  BalanceSummary,
  CreateCategoryInput,
  CreateTransactionInput,
  DuplicateCandidate,
  ExportScope,
  HistoryPeriod,
  PeriodRange,
  PeriodSummary,
  SaveOpeningBalanceInput,
  TrashItem,
  UpdateCategoryInput,
  UpdateTransactionInput,
} from '@/core/services'
import type { AuditLog, Category, FinancialProfile, Transaction } from '@/types/finance'

import type { FormError } from '../lib/errors'

/** Data Finance yang ditampilkan setelah saldo awal diatur. */
export type FinanceData = {
  profile: FinancialProfile
  balance: BalanceSummary
  /** Ringkasan bulan berjalan menurut zona waktu profil. */
  month: { range: PeriodRange; summary: PeriodSummary }
  /** Transaksi aktif, terbaru di atas. */
  transactions: Transaction[]
  /** Transaksi di Sampah (terbaru dihapus di atas), lengkap dengan batas pemulihan 30 hari. */
  trash: TrashItem[]
  /** Semua kategori (termasuk tidak aktif) agar riwayat dapat menampilkan namanya. */
  categories: Category[]
}

export type FinanceState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'needs-setup' }
  | ({ status: 'ready' } & FinanceData)

export type ActionResult = { ok: true } | ({ ok: false } & FormError)

export type ExportRequest =
  { format: 'csv'; scope: ExportScope } | { format: 'pdf'; period: HistoryPeriod }

export type ExportResult =
  { ok: true; filename: string; notice?: string } | ({ ok: false } & FormError)

export type HistoryResult = { ok: true; logs: AuditLog[] } | ({ ok: false } & FormError)

export type FinanceContextValue = {
  state: FinanceState
  /** Menyimpan saldo awal lewat service, lalu memuat ulang data. */
  saveOpeningBalance: (input: SaveOpeningBalanceInput) => Promise<ActionResult>
  /** Menyimpan transaksi lewat service, lalu memuat ulang data. Tidak berhasil sebelum service sukses. */
  createTransaction: (input: CreateTransactionInput) => Promise<ActionResult>
  /** Memperbarui transaksi yang sama (bukan record baru) lewat service. */
  updateTransaction: (id: string, input: UpdateTransactionInput) => Promise<ActionResult>
  /** Soft delete: transaksi masuk Sampah dan keluar dari saldo/ringkasan. */
  deleteTransaction: (id: string) => Promise<ActionResult>
  /** Memulihkan dari Sampah (maksimal 30 hari sejak dihapus; dicek di service). */
  restoreTransaction: (id: string) => Promise<ActionResult>
  /** Log audit transaksi (perubahan, hapus, pulihkan) untuk Detail Lengkap, terlama di atas. */
  loadTransactionHistory: (id: string) => Promise<HistoryResult>
  /** Transaksi aktif yang mirip dengan kandidat (hanya untuk peringatan). Gagal = daftar kosong. */
  findDuplicates: (candidate: DuplicateCandidate) => Promise<Transaction[]>
  /** Membuat dan menyimpan berkas CSV/PDF lewat service. Tidak mengubah data Finance. */
  exportFile: (request: ExportRequest) => Promise<ExportResult>
  /** Kategori baru (aktif) lewat service; nama unik per jenis. */
  createCategory: (input: CreateCategoryInput) => Promise<ActionResult>
  /** Mengubah nama/ikon kategori. Jenisnya tidak dapat diubah. */
  updateCategory: (id: string, changes: UpdateCategoryInput) => Promise<ActionResult>
  /** Kategori tidak dihapus, hanya dinonaktifkan atau diaktifkan kembali. */
  setCategoryActive: (id: string, isActive: boolean) => Promise<ActionResult>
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
