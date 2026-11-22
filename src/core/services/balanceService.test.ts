import { afterEach, describe, expect, it } from 'vitest'

import type { FinancialProfile, Transaction } from '@/types/finance'
import { closeTestDatabases, createFinanceTestContext, findCategory } from '@/test/testDatabase'

import { computeBalance } from './balanceService'
import { FinancialProfileNotSetError, TransactionBeforeOpeningDateError } from './errors'

afterEach(async () => {
  await closeTestDatabases()
})

const openingDate = new Date(2026, 0, 10)

async function setup(openingBalance = 1_000_000) {
  const context = createFinanceTestContext(new Date(2026, 0, 15, 10))
  await context.services.profile.saveOpeningBalance({
    amount: openingBalance,
    date: openingDate,
  })
  const food = await findCategory(context.db, 'Makanan', 'expense')
  const salary = await findCategory(context.db, 'Gaji', 'income')

  const income = (amount: number, date = new Date(2026, 0, 12, 9)) =>
    context.services.transactions.createTransaction({
      name: 'Gaji',
      amount,
      type: 'income',
      categoryId: salary.id,
      transactionDate: date,
    })
  const expense = (amount: number, date = new Date(2026, 0, 12, 10)) =>
    context.services.transactions.createTransaction({
      name: 'Makan',
      amount,
      type: 'expense',
      categoryId: food.id,
      transactionDate: date,
    })

  return { ...context, food, salary, income, expense }
}

describe('BalanceService', () => {
  it('menolak menghitung saldo sebelum saldo awal diatur', async () => {
    const { services } = createFinanceTestContext()

    await expect(services.balance.getBalance()).rejects.toBeInstanceOf(FinancialProfileNotSetError)
  })

  it('saldo awal bukan pemasukan: total pemasukan tetap nol tanpa transaksi', async () => {
    const { services } = await setup(2_000_000)

    expect(await services.balance.getBalance()).toEqual({
      openingBalance: 2_000_000,
      openingBalanceDate: openingDate,
      totalIncome: 0,
      totalExpense: 0,
      currentBalance: 2_000_000,
    })
  })

  it('saldo = saldo awal + pemasukan - pengeluaran', async () => {
    const { services, income, expense } = await setup(1_000_000)
    await income(5_000_000)
    await income(750_000)
    await expense(25_000)
    await expense(50_000)

    expect(await services.balance.getBalance()).toMatchObject({
      totalIncome: 5_750_000,
      totalExpense: 75_000,
      currentBalance: 6_675_000,
    })
  })

  it('transaksi yang dihapus tidak dihitung dalam saldo', async () => {
    const { services, income, expense } = await setup(1_000_000)
    const salary = await income(5_000_000)
    const coffee = await expense(25_000)
    expect((await services.balance.getBalance()).currentBalance).toBe(5_975_000)

    await services.transactions.softDeleteTransaction(coffee.id)
    expect((await services.balance.getBalance()).currentBalance).toBe(6_000_000)

    await services.transactions.softDeleteTransaction(salary.id)
    expect(await services.balance.getBalance()).toMatchObject({
      totalIncome: 0,
      totalExpense: 0,
      currentBalance: 1_000_000,
    })
  })

  it('pembaruan nominal dan tipe transaksi memperbarui saldo', async () => {
    const { services, expense, salary } = await setup(1_000_000)
    const tx = await expense(100_000)
    expect((await services.balance.getBalance()).currentBalance).toBe(900_000)

    await services.transactions.updateTransaction(tx.id, { amount: 40_000 })
    expect((await services.balance.getBalance()).currentBalance).toBe(960_000)

    await services.transactions.updateTransaction(tx.id, { type: 'income', categoryId: salary.id })
    expect((await services.balance.getBalance()).currentBalance).toBe(1_040_000)
  })

  it('transaksi sebelum tanggal mulai pencatatan tidak dihitung', async () => {
    const { services, income, expense } = await setup(1_000_000)
    await income(9_000_000)
    await expense(500_000)
    expect((await services.balance.getBalance()).currentBalance).toBe(9_500_000)

    // Tanggal mulai dipindah ke setelah kedua transaksi (terkonfirmasi): keduanya tidak dihitung.
    await services.profile.saveOpeningBalance({
      amount: 1_000_000,
      date: new Date(2026, 0, 13),
      confirmChange: true,
    })

    expect((await services.balance.getBalance()).currentBalance).toBe(1_000_000)
  })

  it('service menolak membuat transaksi sebelum tanggal mulai sehingga tidak pernah dihitung', async () => {
    const { services, income } = await setup(1_000_000)

    await expect(income(9_000_000, new Date(2026, 0, 9, 23, 59))).rejects.toBeInstanceOf(
      TransactionBeforeOpeningDateError,
    )

    expect((await services.balance.getBalance()).currentBalance).toBe(1_000_000)
  })

  it('transaksi pada tanggal mulai (jam berapa pun) dihitung', async () => {
    const { services, income, expense } = await setup(1_000_000)
    await income(100_000, new Date(2026, 0, 10, 0, 0))
    await expense(30_000, new Date(2026, 0, 10, 23, 59))

    expect((await services.balance.getBalance()).currentBalance).toBe(1_070_000)
  })

  it('mengubah tanggal mulai (terkonfirmasi) menghitung ulang transaksi yang masuk', async () => {
    const { services, income } = await setup(1_000_000)
    await income(200_000)
    expect((await services.balance.getBalance()).currentBalance).toBe(1_200_000)

    await services.profile.saveOpeningBalance({
      amount: 1_000_000,
      date: new Date(2026, 0, 13),
      confirmChange: true,
    })
    expect((await services.balance.getBalance()).currentBalance).toBe(1_000_000)

    await services.profile.saveOpeningBalance({
      amount: 1_000_000,
      date: new Date(2026, 0, 10),
      confirmChange: true,
    })
    expect((await services.balance.getBalance()).currentBalance).toBe(1_200_000)
  })
})

describe('computeBalance (fungsi murni)', () => {
  const profile: FinancialProfile = {
    id: 'main',
    openingBalance: 100,
    openingBalanceDate: new Date(2026, 0, 1),
    timezone: 'UTC',
    currency: 'IDR',
    createdAt: new Date(2026, 0, 1),
    updatedAt: new Date(2026, 0, 1),
  }
  const tx = (overrides: Partial<Transaction>): Transaction => ({
    id: crypto.randomUUID(),
    name: 't',
    amount: 10,
    type: 'income',
    categoryId: 'c',
    transactionDate: new Date(2026, 0, 2),
    source: 'manual',
    createdAt: new Date(2026, 0, 2),
    updatedAt: new Date(2026, 0, 2),
    ...overrides,
  })

  it('mengabaikan transaksi yang dihapus dan yang sebelum tanggal mulai', () => {
    const result = computeBalance(profile, [
      tx({ amount: 50, type: 'income' }),
      tx({ amount: 20, type: 'expense' }),
      tx({ amount: 999, type: 'income', deletedAt: new Date(2026, 0, 3) }),
      tx({ amount: 999, type: 'expense', transactionDate: new Date(2025, 11, 31) }),
    ])

    expect(result).toMatchObject({ totalIncome: 50, totalExpense: 20, currentBalance: 130 })
  })

  it('melempar RangeError jika hasil melebihi safe integer', () => {
    const big = Number.MAX_SAFE_INTEGER

    expect(() =>
      computeBalance({ ...profile, openingBalance: big }, [tx({ amount: big, type: 'income' })]),
    ).toThrow(RangeError)
  })
})

describe('Batas tanggal saldo awal menurut timezone tersimpan', () => {
  async function setupInZone(timezone: string, date: Date) {
    const context = createFinanceTestContext(new Date('2026-01-15T10:00:00Z'))
    await context.services.profile.saveOpeningBalance({ amount: 1_000_000, date, timezone })
    const food = await findCategory(context.db, 'Makanan', 'expense')
    const spend = (instant: string) =>
      context.services.transactions.createTransaction({
        name: 'Makan',
        amount: 100_000,
        type: 'expense',
        categoryId: food.id,
        transactionDate: new Date(instant),
      })
    // Data yang sudah ada sebelum tanggal mulai (service kini menolak membuatnya).
    const legacySpend = (instant: string) =>
      context.db.transactions.add({
        id: crypto.randomUUID(),
        name: 'Data lama',
        amount: 100_000,
        type: 'expense',
        categoryId: food.id,
        transactionDate: new Date(instant),
        source: 'manual',
        createdAt: new Date(instant),
        updatedAt: new Date(instant),
      })
    return { ...context, spend, legacySpend }
  }

  it('Asia/Jakarta: batas tepat pada 00:00 WIB (17:00Z hari sebelumnya)', async () => {
    // Tanggal mulai 11 Jan 2026 WIB → batas 2026-01-10T17:00:00Z.
    const { services, spend, legacySpend } = await setupInZone(
      'Asia/Jakarta',
      new Date('2026-01-10T20:00:00Z'),
    )
    expect((await services.profile.getProfile())?.openingBalanceDate).toEqual(
      new Date('2026-01-10T17:00:00Z'),
    )

    // 23:59:59.999 WIB tanggal 10: ditolak service, dan jika sudah ada tetap tidak dihitung.
    await expect(spend('2026-01-10T16:59:59.999Z')).rejects.toBeInstanceOf(
      TransactionBeforeOpeningDateError,
    )
    await legacySpend('2026-01-10T16:59:59.999Z')
    expect((await services.balance.getBalance()).currentBalance).toBe(1_000_000)

    await spend('2026-01-10T17:00:00.000Z') // 00:00:00 WIB tanggal 11 → dihitung
    expect((await services.balance.getBalance()).currentBalance).toBe(900_000)
  })

  it('America/New_York: batas mengikuti EST/EDT, bukan offset tetap', async () => {
    // Tanggal mulai 9 Mar 2026 (setelah DST dimulai) → 00:00 EDT = 04:00Z.
    const { services, spend, legacySpend } = await setupInZone(
      'America/New_York',
      new Date('2026-03-09T15:00:00Z'),
    )
    expect((await services.profile.getProfile())?.openingBalanceDate).toEqual(
      new Date('2026-03-09T04:00:00Z'),
    )

    // 23:59:59 EDT tanggal 8: ditolak service, dan jika sudah ada tidak dihitung.
    await expect(spend('2026-03-09T03:59:59Z')).rejects.toBeInstanceOf(
      TransactionBeforeOpeningDateError,
    )
    await legacySpend('2026-03-09T03:59:59Z')
    await spend('2026-03-09T04:00:00Z') // 00:00 EDT tanggal 9 → dihitung
    expect((await services.balance.getBalance()).currentBalance).toBe(900_000)
  })

  it('transaksi pada tanggal yang sama tetap dihitung sepanjang hari menurut zona tersimpan', async () => {
    const { services, spend } = await setupInZone('Asia/Jakarta', new Date('2026-01-10T20:00:00Z'))

    await spend('2026-01-11T16:59:59Z') // 23:59:59 WIB tanggal 11
    await spend('2026-01-10T17:00:01Z') // 00:00:01 WIB tanggal 11

    expect((await services.balance.getBalance()).currentBalance).toBe(800_000)
  })
})
