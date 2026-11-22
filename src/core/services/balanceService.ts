import type { FinancialProfileRepository } from '@/core/repositories/financialProfileRepository'
import type { TransactionRepository } from '@/core/repositories/transactionRepository'
import type { FinancialProfile, Transaction } from '@/types/finance'

import { FinancialProfileNotSetError } from './errors'

export type BalanceSummary = {
  openingBalance: number
  openingBalanceDate: Date
  /** Total pemasukan aktif sejak tanggal mulai. Tidak termasuk saldo awal. */
  totalIncome: number
  totalExpense: number
  /** openingBalance + totalIncome - totalExpense */
  currentBalance: number
}

/** Rentang waktu [start, end): `start` inklusif, `end` eksklusif. */
export type PeriodRange = { start: Date; end: Date }

export type PeriodSummary = {
  totalIncome: number
  totalExpense: number
  /** totalIncome - totalExpense (arus kas bersih periode; saldo awal tidak ikut). */
  netCashFlow: number
  /** Jumlah transaksi yang dihitung pada periode. */
  transactionCount: number
}

/** Aturan tunggal: transaksi aktif dan pada/setelah tanggal mulai pencatatan. */
function countsTowardBalance(profile: FinancialProfile, transaction: Transaction): boolean {
  if (transaction.deletedAt) return false
  return transaction.transactionDate.getTime() >= profile.openingBalanceDate.getTime()
}

/**
 * Ringkasan pemasukan/pengeluaran dalam satu periode, memakai aturan yang sama dengan
 * `computeBalance` (transaksi yang dihapus dan yang sebelum tanggal mulai tidak dihitung).
 * Saldo awal tidak pernah menjadi pemasukan.
 */
export function computePeriodSummary(
  profile: FinancialProfile,
  transactions: readonly Transaction[],
  range: PeriodRange,
): PeriodSummary {
  const from = range.start.getTime()
  const until = range.end.getTime()
  let totalIncome = 0
  let totalExpense = 0
  let transactionCount = 0

  for (const transaction of transactions) {
    if (!countsTowardBalance(profile, transaction)) continue
    const at = transaction.transactionDate.getTime()
    if (at < from || at >= until) continue

    transactionCount += 1
    if (transaction.type === 'income') totalIncome += transaction.amount
    else totalExpense += transaction.amount
  }

  const netCashFlow = totalIncome - totalExpense
  if (!Number.isSafeInteger(totalIncome) || !Number.isSafeInteger(totalExpense)) {
    throw new RangeError('Perhitungan ringkasan melebihi batas bilangan bulat yang aman.')
  }

  return { totalIncome, totalExpense, netCashFlow, transactionCount }
}

/**
 * SATU-SATUNYA sumber aturan perhitungan saldo (PRD 5.2 dan 11):
 *   saldo = saldo awal + pemasukan aktif - pengeluaran aktif
 * - Transaksi di Trash (`deletedAt` terisi) tidak dihitung.
 * - Transaksi sebelum tanggal mulai pencatatan tidak dihitung.
 * - Saldo awal bukan pemasukan.
 */
export function computeBalance(
  profile: FinancialProfile,
  transactions: readonly Transaction[],
): BalanceSummary {
  let totalIncome = 0
  let totalExpense = 0

  for (const transaction of transactions) {
    if (!countsTowardBalance(profile, transaction)) continue

    if (transaction.type === 'income') totalIncome += transaction.amount
    else totalExpense += transaction.amount
  }

  const currentBalance = profile.openingBalance + totalIncome - totalExpense
  if (
    !Number.isSafeInteger(totalIncome) ||
    !Number.isSafeInteger(totalExpense) ||
    !Number.isSafeInteger(currentBalance)
  ) {
    throw new RangeError('Perhitungan saldo melebihi batas bilangan bulat yang aman.')
  }

  return {
    openingBalance: profile.openingBalance,
    openingBalanceDate: profile.openingBalanceDate,
    totalIncome,
    totalExpense,
    currentBalance,
  }
}

type Dependencies = {
  profiles: FinancialProfileRepository
  transactions: TransactionRepository
}

export class BalanceService {
  private readonly profiles: FinancialProfileRepository
  private readonly transactions: TransactionRepository

  constructor(deps: Dependencies) {
    this.profiles = deps.profiles
    this.transactions = deps.transactions
  }

  /** @throws FinancialProfileNotSetError jika saldo awal belum diatur. */
  async getBalance(): Promise<BalanceSummary> {
    const profile = await this.profiles.get()
    if (!profile) throw new FinancialProfileNotSetError()

    const active = await this.transactions.list({ includeDeleted: false })
    return computeBalance(profile, active)
  }

  /**
   * Ringkasan pemasukan/pengeluaran untuk satu periode (mis. bulan berjalan).
   * @throws FinancialProfileNotSetError jika saldo awal belum diatur.
   */
  async getPeriodSummary(range: PeriodRange): Promise<PeriodSummary> {
    const profile = await this.profiles.get()
    if (!profile) throw new FinancialProfileNotSetError()

    const active = await this.transactions.list({ includeDeleted: false })
    return computePeriodSummary(profile, active, range)
  }
}
