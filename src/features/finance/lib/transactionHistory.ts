import { formatRupiah } from '@/shared/utils/currency'
import { formatShortDate, formatTime } from '@/shared/utils/dateFormat'
import type { AuditLog, Category, Transaction } from '@/types/finance'

export type HistoryEntry = {
  id: string
  at: Date
  title: string
  /** Rincian per field yang berubah (kosong untuk kejadian tanpa rincian). */
  changes: string[]
}

const FIELD_LABELS: Record<string, string> = {
  name: 'Nama',
  amount: 'Nominal',
  type: 'Jenis',
  categoryId: 'Kategori',
  transactionDate: 'Tanggal',
  notes: 'Catatan',
}

const EMPTY = '—'

/**
 * Menyusun riwayat perubahan satu transaksi dari log audit yang ada, terlama di atas.
 * Pembuatan tidak diaudit, jadi entri "Dicatat" diturunkan dari `createdAt` transaksi.
 */
export function describeTransactionHistory(
  transaction: Pick<Transaction, 'id' | 'createdAt'>,
  logs: readonly AuditLog[],
  categories: readonly Category[],
  zone: string,
): HistoryEntry[] {
  const categoryNames = new Map(categories.map((category) => [category.id, category.name]))

  const formatValue = (field: string, value: unknown): string => {
    if (value === undefined || value === null || value === '') return EMPTY
    if (field === 'amount' && typeof value === 'number') return formatRupiah(value)
    if (field === 'type') return value === 'income' ? 'Pemasukan' : 'Pengeluaran'
    if (field === 'categoryId' && typeof value === 'string') {
      return categoryNames.get(value) ?? 'Kategori tidak dikenal'
    }
    if (value instanceof Date) return `${formatShortDate(value, zone)}, ${formatTime(value, zone)}`
    return String(value)
  }

  const entries: HistoryEntry[] = [
    { id: `created-${transaction.id}`, at: transaction.createdAt, title: 'Dicatat', changes: [] },
  ]

  const ordered = [...logs].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
  for (const log of ordered) {
    if (log.action === 'transaction_updated') {
      const after = log.after ?? {}
      const before = log.before ?? {}
      const changes = Object.keys(after)
        .filter((field) => field in FIELD_LABELS)
        .map(
          (field) =>
            `${FIELD_LABELS[field]}: ${formatValue(field, before[field])} → ${formatValue(field, after[field])}`,
        )
      entries.push({ id: log.id, at: log.createdAt, title: 'Diubah', changes })
    } else if (log.action === 'transaction_deleted') {
      entries.push({ id: log.id, at: log.createdAt, title: 'Dipindahkan ke Sampah', changes: [] })
    } else if (log.action === 'transaction_restored') {
      entries.push({ id: log.id, at: log.createdAt, title: 'Dipulihkan dari Sampah', changes: [] })
    }
  }

  return entries
}
