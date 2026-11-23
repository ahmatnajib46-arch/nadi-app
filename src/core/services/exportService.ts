import type { FileSaver, SavableFile } from '@/core/platform/file/fileSaver'
import { formatMonthYear, formatNumericDate, formatTime } from '@/shared/utils/dateFormat'
import { formatRupiah } from '@/shared/utils/currency'
import { toDateInputValue } from '@/shared/utils/timezone'
import type { Category, FinancialProfile, Transaction } from '@/types/finance'

import { computeBalance, computePeriodSummary } from './balanceService'
import type { CategoryService } from './categoryService'
import { FinancialProfileNotSetError, NothingToExportError, ValidationError } from './errors'
import type { FinancialProfileService } from './financialProfileService'
import { buildCsv, type CsvTransactionRow } from './exportCsv'
import { PDF_UNSUPPORTED_NOTICE, renderReportPdf, type PdfRow } from './exportPdf'
import {
  filterTransactions,
  resolvePeriodBounds,
  type HistoryFilter,
  type HistoryPeriod,
} from './historyFilter'
import type { TransactionService } from './transactionService'
import type { ServiceOptions } from './types'

/** Cakupan CSV (PRD 10.1): seluruh transaksi, atau mengikuti periode dan filter Riwayat. */
export type ExportScope = { kind: 'all' } | { kind: 'filter'; filter: HistoryFilter }

type Dependencies = {
  profile: FinancialProfileService
  transactions: TransactionService
  categories: CategoryService
  saveFile: FileSaver
} & ServiceOptions

type Dataset = { profile: FinancialProfile; transactions: Transaction[]; categories: Category[] }

const SOURCE_LABELS = { manual: 'Manual', receipt_scan: 'Receipt Scan' } as const

/** Penanda transaksi sebelum tanggal mulai pencatatan; sama di CSV (Catatan) dan PDF (`*`). */
const NOT_COUNTED_LABEL = 'Sebelum tanggal mulai pencatatan, tidak dihitung ke saldo dan total'

const encoder = new TextEncoder()

function periodTag(period: HistoryPeriod): string {
  return period.kind === 'month' ? period.month : `${period.from}_${period.to}`
}

/**
 * Ekspor CSV dan PDF (PRD 10). Hanya transaksi aktif (Sampah tidak ikut). Saldo Awal bukan
 * transaksi: tidak ada di CSV, dan di PDF hanya tampil sebagai entri khusus, tidak pernah
 * dihitung sebagai pemasukan. Ringkasan dan saldo memakai fungsi perhitungan yang sama
 * dengan BalanceService.
 */
export class ExportService {
  private readonly profile: FinancialProfileService
  private readonly transactions: TransactionService
  private readonly categories: CategoryService
  private readonly saveFile: FileSaver
  private readonly now: () => Date

  constructor(deps: Dependencies) {
    this.profile = deps.profile
    this.transactions = deps.transactions
    this.categories = deps.categories
    this.saveFile = deps.saveFile
    this.now = deps.now ?? (() => new Date())
  }

  async exportCsv(scope: ExportScope): Promise<{ filename: string }> {
    const file = await this.buildCsv(scope)
    await this.saveFile(file)
    return { filename: file.filename }
  }

  /** `notice` terisi bila ada karakter yang tidak dapat ditampilkan PDF dan diganti "?". */
  async exportPdf(period: HistoryPeriod): Promise<{ filename: string; notice?: string }> {
    const { hasUnsupportedCharacters, ...file } = await this.buildPdf(period)
    await this.saveFile(file)
    return {
      filename: file.filename,
      ...(hasUnsupportedCharacters ? { notice: PDF_UNSUPPORTED_NOTICE } : {}),
    }
  }

  /** CSV terurut dari transaksi terbaru ke terlama, sama seperti Riwayat. */
  async buildCsv(scope: ExportScope): Promise<SavableFile> {
    const { profile, transactions, categories } = await this.load()
    const zone = profile.timezone
    let rows = transactions

    if (scope.kind === 'filter') {
      if (!resolvePeriodBounds(scope.filter.period, zone)) throw invalidPeriod()
      rows = filterTransactions(transactions, scope.filter, categories, zone)
    }
    if (rows.length === 0) throw new NothingToExportError()

    const names = new Map(categories.map((category) => [category.id, category.name]))
    const openingAt = profile.openingBalanceDate.getTime()
    const csvRows: CsvTransactionRow[] = rows.map((transaction) => {
      const notes = transaction.notes ?? ''
      return {
        date: `${formatNumericDate(transaction.transactionDate, zone)} ${formatTime(transaction.transactionDate, zone)}`,
        name: transaction.name,
        type: transaction.type === 'income' ? 'Pemasukan' : 'Pengeluaran',
        category: names.get(transaction.categoryId) ?? 'Tanpa kategori',
        amount: transaction.amount,
        // Kolom PRD tidak ditambah: penanda ditaruh di awal Catatan, sama artinya dengan "*" PDF.
        notes:
          transaction.transactionDate.getTime() >= openingAt
            ? notes
            : `[${NOT_COUNTED_LABEL}] ${notes}`.trim(),
        source: SOURCE_LABELS[transaction.source],
      }
    })

    const tag =
      scope.kind === 'all'
        ? `semua-${toDateInputValue(this.now(), zone)}`
        : periodTag(scope.filter.period)
    return {
      filename: `nadi-transaksi-${tag}.csv`,
      mimeType: 'text/csv;charset=utf-8',
      data: encoder.encode(buildCsv(csvRows)),
    }
  }

  /**
   * Laporan periode (PRD 10.2). "Saldo" adalah saldo saat ini (satu-satunya definisi saldo di
   * PRD 5.2), bukan saldo akhir periode; labelnya menyebut hal itu.
   */
  async buildPdf(
    period: HistoryPeriod,
  ): Promise<SavableFile & { hasUnsupportedCharacters: boolean }> {
    const { profile, transactions, categories } = await this.load()
    const zone = profile.timezone
    const bounds = resolvePeriodBounds(period, zone)
    if (!bounds) throw invalidPeriod()

    const visible = filterTransactions(
      transactions,
      { period, type: 'all', categoryId: 'all', query: '' },
      categories,
      zone,
    )
    if (visible.length === 0) throw new NothingToExportError()

    const summary = computePeriodSummary(profile, transactions, bounds)
    const balance = computeBalance(profile, transactions)
    const names = new Map(categories.map((category) => [category.id, category.name]))
    const openingAt = profile.openingBalanceDate.getTime()
    const openingInPeriod = openingAt >= bounds.start.getTime() && openingAt < bounds.end.getTime()

    const dated = (instant: Date) =>
      `${formatNumericDate(instant, zone)} ${formatTime(instant, zone)}`
    const rows: PdfRow[] = visible.map((transaction) => {
      const counted = transaction.transactionDate.getTime() >= openingAt
      const sign = transaction.type === 'income' ? '+' : '-'
      return {
        cells: [
          dated(transaction.transactionDate),
          transaction.name,
          names.get(transaction.categoryId) ?? 'Tanpa kategori',
          `${sign}${formatRupiah(transaction.amount)}${counted ? '' : ' *'}`,
        ],
        muted: !counted,
      }
    })
    if (openingInPeriod) {
      // Seperti Riwayat: Saldo Awal di bawah transaksi yang dihitung, di atas yang sebelumnya.
      const before = visible.findIndex((row) => row.transactionDate.getTime() < openingAt)
      rows.splice(before === -1 ? rows.length : before, 0, {
        cells: [
          formatNumericDate(profile.openingBalanceDate, zone),
          'Saldo Awal',
          'Bukan pemasukan',
          formatRupiah(profile.openingBalance),
        ],
      })
    }

    const periodLabel =
      period.kind === 'month'
        ? formatMonthYear(bounds.start, zone)
        : `${formatNumericDate(bounds.start, zone)} – ${formatNumericDate(new Date(bounds.end.getTime() - 1), zone)}`
    const net = summary.netCashFlow
    const now = this.now()

    const { data, hasUnsupportedCharacters } = renderReportPdf({
      title: 'Laporan Keuangan NADI',
      summary: [
        ['Periode', periodLabel],
        ['Total pemasukan', formatRupiah(summary.totalIncome)],
        ['Total pengeluaran', formatRupiah(summary.totalExpense)],
        ['Selisih', net > 0 ? `+${formatRupiah(net)}` : formatRupiah(net)],
        // Bukan saldo akhir periode (keputusan produk); tanggal pembuatan menegaskannya.
        ['Saldo saat ini', `${formatRupiah(balance.currentBalance)} (per ${dated(now)})`],
      ],
      tableTitle: `Daftar transaksi (${visible.length})`,
      header: ['Tanggal', 'Nama', 'Kategori', 'Nominal'],
      rows,
      footnotes: rows.some((row) => row.muted) ? [`* ${NOT_COUNTED_LABEL}.`] : [],
      footer: `Dibuat ${dated(now)} (${zone})`,
    })

    return {
      filename: `nadi-laporan-${periodTag(period)}.pdf`,
      mimeType: 'application/pdf',
      data,
      hasUnsupportedCharacters,
    }
  }

  private async load(): Promise<Dataset> {
    const profile = await this.profile.getProfile()
    if (!profile) throw new FinancialProfileNotSetError()

    const [transactions, categories] = await Promise.all([
      this.transactions.listTransactions(),
      this.categories.listCategories({ includeInactive: true }),
    ])
    return { profile, transactions, categories }
  }
}

function invalidPeriod(): ValidationError {
  return new ValidationError('Periode tidak valid.', 'period')
}
