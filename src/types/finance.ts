/**
 * Model domain Finance (Muka 1).
 *
 * Konvensi data:
 * - Nominal rupiah selalu integer (bukan floating-point).
 * - Waktu disimpan sebagai `Date` (instan UTC di IndexedDB). Tanggal mulai pencatatan
 *   dinormalisasi ke awal hari pada zona waktu perangkat oleh service.
 * - Soft delete direpresentasikan HANYA oleh `deletedAt` (kosong = aktif). Tidak ada
 *   field `status` terpisah agar tidak ada dua sumber kebenaran.
 * - Referensi nota direpresentasikan HANYA oleh `receiptId`.
 */
export type TransactionType = 'income' | 'expense'
export type TransactionSource = 'manual' | 'receipt_scan'

export const TRANSACTION_TYPES: readonly TransactionType[] = ['income', 'expense']
export const TRANSACTION_SOURCES: readonly TransactionSource[] = ['manual', 'receipt_scan']

/**
 * Kategori cadangan ("Lainnya") per jenis, dikenali lewat ID tetap, bukan namanya, sehingga
 * tetap berfungsi walau pengguna mengganti namanya. ID sama dengan seed kategori bawaan.
 */
export const FALLBACK_CATEGORY_IDS: Record<TransactionType, string> = {
  income: '4c2c2ed7-48a8-4277-a456-393a996995f7',
  expense: '5e3a21df-4e7a-4aaf-9820-0f20a2eb00cd',
}

export type Transaction = {
  id: string
  name: string
  /** Integer rupiah, > 0 dan safe integer. */
  amount: number
  type: TransactionType
  categoryId: string
  transactionDate: Date
  notes?: string
  source: TransactionSource
  receiptId?: string
  createdAt: Date
  updatedAt: Date
  /** Kosong = aktif. Terisi = berada di Trash dan tidak dihitung dalam saldo. */
  deletedAt?: Date
}

export type Category = {
  id: string
  name: string
  /** Kategori pemasukan dan pengeluaran dibedakan. */
  type: TransactionType
  /** Kunci ikon (dipetakan ke aset ikon oleh lapisan UI). */
  icon: string
  isDefault: boolean
  isActive: boolean
  createdAt: Date
  updatedAt: Date
}

/** Id tetap untuk satu-satunya baris `financial_profile`. */
export const FINANCIAL_PROFILE_ID = 'main' as const

/** Profil keuangan (satu baris, id tetap). Saldo awal BUKAN transaksi pemasukan. */
export type FinancialProfile = {
  id: typeof FINANCIAL_PROFILE_ID
  /** Integer rupiah, >= 0 dan safe integer. */
  openingBalance: number
  /**
   * Instan awal hari tanggal mulai pencatatan pada `timezone`. Transaksi sebelum instan ini
   * tidak dihitung.
   */
  openingBalanceDate: Date
  /**
   * Zona waktu IANA yang menjadi acuan batas tanggal (mis. `Asia/Jakarta`). Ditetapkan saat
   * setup saldo awal dan tidak mengikuti perubahan zona waktu perangkat.
   */
  timezone: string
  currency: 'IDR'
  createdAt: Date
  updatedAt: Date
}

export type AuditEntityType = 'financial_profile' | 'transaction'
export type AuditAction =
  | 'opening_balance_set'
  | 'opening_balance_changed'
  | 'transaction_updated'
  | 'transaction_deleted'
  | 'transaction_restored'

export type AuditLog = {
  id: string
  entityType: AuditEntityType
  entityId: string
  action: AuditAction
  before?: Record<string, unknown>
  after?: Record<string, unknown>
  createdAt: Date
}
