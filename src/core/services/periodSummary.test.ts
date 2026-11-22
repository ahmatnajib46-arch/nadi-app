import { afterEach, describe, expect, it } from 'vitest'

import { getMonthRangeInTimeZone } from '@/shared/utils/timezone'
import { closeTestDatabases, createFinanceTestContext, findCategory } from '@/test/testDatabase'
import type { FinancialProfile, Transaction } from '@/types/finance'

import { computePeriodSummary } from './balanceService'
import { FinancialProfileNotSetError } from './errors'

afterEach(async () => {
  await closeTestDatabases()
})

const profile: FinancialProfile = {
  id: 'main',
  openingBalance: 1_000_000,
  openingBalanceDate: new Date('2026-01-10T17:00:00Z'), // 11 Jan 2026 00:00 WIB
  timezone: 'Asia/Jakarta',
  currency: 'IDR',
  createdAt: new Date('2026-01-10T17:00:00Z'),
  updatedAt: new Date('2026-01-10T17:00:00Z'),
}

const tx = (overrides: Partial<Transaction>): Transaction => ({
  id: crypto.randomUUID(),
  name: 't',
  amount: 10_000,
  type: 'expense',
  categoryId: 'c',
  transactionDate: new Date('2026-01-15T05:00:00Z'),
  source: 'manual',
  createdAt: new Date('2026-01-15T05:00:00Z'),
  updatedAt: new Date('2026-01-15T05:00:00Z'),
  ...overrides,
})

const january = {
  start: new Date('2025-12-31T17:00:00Z'),
  end: new Date('2026-01-31T17:00:00Z'),
}

describe('computePeriodSummary (fungsi murni)', () => {
  it('menjumlahkan pemasukan dan pengeluaran periode serta arus kas bersih', () => {
    const result = computePeriodSummary(
      profile,
      [
        tx({ type: 'income', amount: 5_000_000 }),
        tx({ type: 'expense', amount: 25_000 }),
        tx({ type: 'expense', amount: 75_000 }),
      ],
      january,
    )

    expect(result).toEqual({
      totalIncome: 5_000_000,
      totalExpense: 100_000,
      netCashFlow: 4_900_000,
      transactionCount: 3,
    })
  })

  it('saldo awal tidak termasuk pemasukan', () => {
    expect(computePeriodSummary(profile, [], january)).toEqual({
      totalIncome: 0,
      totalExpense: 0,
      netCashFlow: 0,
      transactionCount: 0,
    })
  })

  it('mengabaikan transaksi dihapus, sebelum tanggal mulai, dan di luar periode', () => {
    const result = computePeriodSummary(
      profile,
      [
        tx({ amount: 1_000 }),
        tx({ amount: 999, deletedAt: new Date('2026-01-16T00:00:00Z') }),
        tx({ amount: 998, transactionDate: new Date('2026-01-10T16:59:59Z') }), // sebelum mulai
        tx({ amount: 997, transactionDate: new Date('2026-01-31T17:00:00Z') }), // batas akhir eksklusif
        tx({ amount: 996, transactionDate: new Date('2025-12-31T16:59:59Z') }), // sebelum periode
      ],
      january,
    )

    expect(result).toMatchObject({ totalExpense: 1_000, transactionCount: 1 })
  })

  it('batas awal periode inklusif dan batas akhir eksklusif', () => {
    const result = computePeriodSummary(
      { ...profile, openingBalanceDate: new Date('2025-01-01T00:00:00Z') },
      [
        tx({ amount: 1, transactionDate: january.start }),
        tx({ amount: 2, transactionDate: new Date(january.end.getTime() - 1) }),
        tx({ amount: 4, transactionDate: january.end }),
      ],
      january,
    )

    expect(result.totalExpense).toBe(3)
  })

  it('melempar RangeError jika total melebihi safe integer', () => {
    const big = Number.MAX_SAFE_INTEGER
    const rows = [tx({ amount: big }), tx({ amount: big })]

    expect(() => computePeriodSummary(profile, rows, january)).toThrow(RangeError)
  })
})

describe('BalanceService.getPeriodSummary', () => {
  it('menolak jika saldo awal belum diatur', async () => {
    const { services } = createFinanceTestContext()

    await expect(services.balance.getPeriodSummary(january)).rejects.toBeInstanceOf(
      FinancialProfileNotSetError,
    )
  })

  it('merangkum bulan berjalan menurut zona waktu profil dan mengikuti soft delete', async () => {
    const { db, services } = createFinanceTestContext()
    await services.profile.saveOpeningBalance({
      amount: 1_000_000,
      date: new Date('2026-01-01T05:00:00Z'),
      timezone: 'Asia/Jakarta',
    })
    const food = await findCategory(db, 'Makanan', 'expense')
    const salary = await findCategory(db, 'Gaji', 'income')
    const create = (amount: number, type: 'income' | 'expense', instant: string) =>
      services.transactions.createTransaction({
        name: type,
        amount,
        type,
        categoryId: type === 'income' ? salary.id : food.id,
        transactionDate: new Date(instant),
      })

    await create(5_000_000, 'income', '2026-01-20T03:00:00Z')
    const coffee = await create(25_000, 'expense', '2026-01-20T04:00:00Z')
    await create(900_000, 'expense', '2026-02-01T03:00:00Z') // Februari menurut WIB
    const month = getMonthRangeInTimeZone(new Date('2026-01-25T00:00:00Z'), 'Asia/Jakarta')

    expect(await services.balance.getPeriodSummary(month)).toEqual({
      totalIncome: 5_000_000,
      totalExpense: 25_000,
      netCashFlow: 4_975_000,
      transactionCount: 2,
    })

    await services.transactions.softDeleteTransaction(coffee.id)
    expect(await services.balance.getPeriodSummary(month)).toMatchObject({
      totalExpense: 0,
      transactionCount: 1,
    })
  })
})
