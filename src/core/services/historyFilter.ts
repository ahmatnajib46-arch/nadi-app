import { computePeriodSummary, type PeriodSummary } from './balanceService'
import { parseDateInputValue, zonedTimeToInstant } from '@/shared/utils/timezone'
import type { CalendarDate } from '@/shared/utils/timezone'
import type { Category, FinancialProfile, Transaction, TransactionType } from '@/types/finance'

/**
 * Periode Riwayat (PRD 6.3): satu bulan kalender (`yyyy-mm`) atau rentang tanggal khusus
 * (`yyyy-mm-dd`, kedua ujung termasuk), keduanya menurut zona waktu profil.
 */
export type HistoryPeriod =
  { kind: 'month'; month: string } | { kind: 'range'; from: string; to: string }

/** Pencarian dan filter Riwayat (PRD 6.5, 6.6). Semua kriteria berlaku bersamaan (AND). */
export type HistoryFilter = {
  period: HistoryPeriod
  type: TransactionType | 'all'
  categoryId: string | 'all'
  /** Kata kunci bebas: nama, kategori, catatan, atau nominal. Kosong = tanpa pencarian. */
  query: string
}

export type PeriodBounds = { start: Date; end: Date }

const MONTH_PATTERN = /^(\d{4})-(\d{2})$/

/** Hari kalender sesudah `date` (menangani akhir bulan/tahun). */
function nextDay(date: CalendarDate): CalendarDate {
  const next = new Date(Date.UTC(date.year, date.month - 1, date.day + 1))
  return { year: next.getUTCFullYear(), month: next.getUTCMonth() + 1, day: next.getUTCDate() }
}

/**
 * Batas instan periode: `start` termasuk, `end` eksklusif. Null jika periode tidak valid
 * (bulan/tanggal tidak terbaca, atau tanggal mulai setelah tanggal akhir).
 */
export function resolvePeriodBounds(period: HistoryPeriod, timeZone: string): PeriodBounds | null {
  const at = (date: CalendarDate) => zonedTimeToInstant(date, 0, 0, timeZone)

  if (period.kind === 'month') {
    const match = MONTH_PATTERN.exec(period.month)
    if (!match) return null
    const [year, month] = [Number(match[1]), Number(match[2])]
    if (month < 1 || month > 12) return null

    const first = { year, month, day: 1 }
    const following =
      month === 12 ? { year: year + 1, month: 1, day: 1 } : { year, month: month + 1, day: 1 }
    return { start: at(first), end: at(following) }
  }

  const from = parseDateInputValue(period.from)
  const to = parseDateInputValue(period.to)
  if (!from || !to) return null

  const start = at(from)
  const end = at(nextDay(to))
  return start.getTime() < end.getTime() ? { start, end } : null
}

/** Bulan `yyyy-mm` digeser `delta` bulan (negatif = mundur); null jika bukan bulan valid. */
export function shiftMonth(month: string, delta: number): string | null {
  const match = MONTH_PATTERN.exec(month)
  if (!match || Number(match[2]) < 1 || Number(match[2]) > 12) return null
  const shifted = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1 + delta, 1))
  return `${String(shifted.getUTCFullYear()).padStart(4, '0')}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}`
}

/**
 * Beralih antara pilihan per bulan dan rentang khusus tanpa kehilangan konteks: bulan menjadi
 * rentang awal–akhir bulan itu; rentang menjadi bulan dari tanggal mulainya (atau akhirnya).
 * Periode tetap bila tidak ada bulan yang dapat diturunkan.
 */
export function switchPeriodKind(period: HistoryPeriod): HistoryPeriod {
  if (period.kind === 'month') {
    const match = MONTH_PATTERN.exec(period.month)
    if (!match) return period
    const lastDay = new Date(Date.UTC(Number(match[1]), Number(match[2]), 0)).getUTCDate()
    return {
      kind: 'range',
      from: `${period.month}-01`,
      to: `${period.month}-${String(lastDay).padStart(2, '0')}`,
    }
  }
  const month = [period.from, period.to]
    .map((value) => value.slice(0, 7))
    .find((value) => shiftMonth(value, 0))
  return month ? { kind: 'month', month } : period
}

/** Nominal dari kata kunci ("50000", "50.000", "Rp 50.000"); null jika bukan nominal. */
function parseAmountQuery(query: string): number | null {
  const compact = query.replace(/^rp/i, '').replace(/[\s.,]/g, '')
  return /^\d{1,15}$/.test(compact) ? Number(compact) : null
}

/**
 * Menyaring transaksi aktif untuk Riwayat. Pencarian tidak peka huruf besar/kecil dan
 * mencocokkan sebagian teks nama, nama kategori, dan catatan; nominal dicocokkan persis.
 * Transaksi yang dihapus (`deletedAt`) tidak pernah ikut. Urutan masukan dipertahankan.
 */
export function filterTransactions(
  transactions: readonly Transaction[],
  filter: HistoryFilter,
  categories: readonly Category[],
  timeZone: string,
): Transaction[] {
  const bounds = resolvePeriodBounds(filter.period, timeZone)
  if (!bounds) return []

  const query = filter.query.trim().toLowerCase()
  const amount = query === '' ? null : parseAmountQuery(query)
  const categoryNames = new Map(categories.map((category) => [category.id, category.name]))

  return transactions.filter((transaction) => {
    if (transaction.deletedAt) return false

    const at = transaction.transactionDate.getTime()
    if (at < bounds.start.getTime() || at >= bounds.end.getTime()) return false
    if (filter.type !== 'all' && transaction.type !== filter.type) return false
    if (filter.categoryId !== 'all' && transaction.categoryId !== filter.categoryId) return false
    if (query === '') return true

    if (amount !== null && transaction.amount === amount) return true
    const categoryName = categoryNames.get(transaction.categoryId) ?? ''
    return [transaction.name, categoryName, transaction.notes ?? ''].some((text) =>
      text.toLowerCase().includes(query),
    )
  })
}

/**
 * Saldo Awal hanya tampil bila tanggal mulainya jatuh dalam periode dan tidak ada pencarian
 * atau filter jenis/kategori: ia bukan transaksi, jadi tidak boleh "lolos" sebagai hasil
 * pencarian atau filter.
 */
export function shouldShowOpeningBalance(
  profile: Pick<FinancialProfile, 'openingBalanceDate' | 'timezone'>,
  filter: HistoryFilter,
): boolean {
  if (filter.query.trim() !== '' || filter.type !== 'all' || filter.categoryId !== 'all') {
    return false
  }
  const bounds = resolvePeriodBounds(filter.period, profile.timezone)
  if (!bounds) return false
  const at = profile.openingBalanceDate.getTime()
  return at >= bounds.start.getTime() && at < bounds.end.getTime()
}

/**
 * Ringkasan pemasukan, pengeluaran, dan selisih untuk periode Riwayat (PRD 6.4). Memakai
 * `computePeriodSummary` (aturan yang sama dengan saldo: transaksi terhapus dan sebelum tanggal
 * mulai tidak dihitung; Saldo Awal bukan pemasukan). Hanya bergantung pada periode, bukan pada
 * pencarian atau filter. Null jika periode tidak valid.
 */
export function summarizeHistoryPeriod(
  profile: FinancialProfile,
  transactions: readonly Transaction[],
  period: HistoryPeriod,
): PeriodSummary | null {
  const bounds = resolvePeriodBounds(period, profile.timezone)
  return bounds ? computePeriodSummary(profile, transactions, bounds) : null
}
