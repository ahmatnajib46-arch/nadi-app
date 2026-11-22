import { toDateInputValue } from '@/shared/utils/timezone'
import type { FinancialProfile, Transaction } from '@/types/finance'

/** Entri riwayat: transaksi, atau entri khusus Saldo Awal (bukan pemasukan). */
export type HistoryItem =
  | { kind: 'transaction'; transaction: Transaction; counted: boolean }
  | { kind: 'opening'; amount: number; date: Date }

export type HistoryGroup = {
  /** Tanggal kalender pada zona waktu profil (yyyy-mm-dd). */
  key: string
  /** Instan yang mewakili hari itu (untuk pemformatan tanggal). */
  date: Date
  items: HistoryItem[]
  /** Jumlah transaksi pada hari itu (Saldo Awal tidak dihitung). */
  transactionCount: number
}

/**
 * Mengelompokkan riwayat per tanggal pada zona waktu profil (PRD 6.7).
 * - Tanggal terbaru di atas; dalam satu hari, waktu terbaru di atas.
 * - Saldo Awal muncul sebagai entri khusus pada tanggal mulai pencatatan (paling bawah
 *   pada harinya) dan tidak pernah diperlakukan sebagai pemasukan.
 * - Transaksi sebelum tanggal mulai tetap ditampilkan tetapi ditandai `counted: false`.
 */
export function buildHistoryGroups(
  transactions: readonly Transaction[],
  profile: FinancialProfile,
  includeOpening = true,
): HistoryGroup[] {
  const startsAt = profile.openingBalanceDate.getTime()
  const groups = new Map<string, HistoryGroup>()

  const groupFor = (instant: Date): HistoryGroup => {
    const key = toDateInputValue(instant, profile.timezone)
    let group = groups.get(key)
    if (!group) {
      group = { key, date: instant, items: [], transactionCount: 0 }
      groups.set(key, group)
    }
    return group
  }

  const sorted = [...transactions].sort(
    (a, b) =>
      b.transactionDate.getTime() - a.transactionDate.getTime() ||
      b.createdAt.getTime() - a.createdAt.getTime(),
  )

  for (const transaction of sorted) {
    const group = groupFor(transaction.transactionDate)
    group.items.push({
      kind: 'transaction',
      transaction,
      counted: transaction.transactionDate.getTime() >= startsAt,
    })
    group.transactionCount += 1
  }

  if (includeOpening) {
    groupFor(profile.openingBalanceDate).items.push({
      kind: 'opening',
      amount: profile.openingBalance,
      date: profile.openingBalanceDate,
    })
  }

  return [...groups.values()].sort((a, b) => (a.key < b.key ? 1 : a.key > b.key ? -1 : 0))
}
