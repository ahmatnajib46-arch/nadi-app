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
  const startsAt = profile.openingBalanceDate.getTime()
  let totalIncome = 0
  let totalExpense = 0

  for (const transaction of transactions) {
    if (transaction.deletedAt) continue
    if (transaction.transactionDate.getTime() < startsAt) continue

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
}
