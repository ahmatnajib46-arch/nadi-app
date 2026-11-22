import { afterEach, describe, expect, it } from 'vitest'

import {
  closeTestDatabases,
  createFinanceTestContext,
  findCategory,
  seedFinancialProfile,
} from '@/test/testDatabase'
import type { Transaction } from '@/types/finance'

import {
  areNamesSimilar,
  DUPLICATE_SIMILAR_NAME_WINDOW_MS,
  DUPLICATE_STRICT_WINDOW_MS,
  findPossibleDuplicates,
} from './duplicateDetection'

afterEach(async () => {
  await closeTestDatabases()
})

const base = new Date('2026-01-15T03:30:00Z')
const minutes = (value: number) => new Date(base.getTime() + value * 60_000)

const tx = (overrides: Partial<Transaction>): Transaction => ({
  id: crypto.randomUUID(),
  name: 'Beli kopi',
  amount: 25_000,
  type: 'expense',
  categoryId: 'c',
  transactionDate: base,
  source: 'manual',
  createdAt: base,
  updatedAt: base,
  ...overrides,
})

const candidate = {
  type: 'expense' as const,
  amount: 25_000,
  name: 'Beli kopi',
  transactionDate: base,
}

describe('areNamesSimilar', () => {
  it.each([
    ['Beli kopi', 'beli kopi', true],
    ['Beli kopi', 'Kopi', true],
    ['Kopi susu', 'Kopi', true],
    ['Makan siang', 'Makan siang kantor', true],
    ['Makan siang', 'Makan malam', false],
    ['Beli kopi', 'Bayar listrik', false],
    ['', 'kopi', false],
    ['!!!', '???', false],
  ])('"%s" ~ "%s" → %s', (a, b, expected) => {
    expect(areNamesSimilar(a, b)).toBe(expected)
  })
})

describe('findPossibleDuplicates (fungsi murni)', () => {
  it('mengenali transaksi sama (jenis, nominal, nama mirip, waktu berdekatan)', () => {
    const existing = tx({ transactionDate: minutes(-30) })

    expect(findPossibleDuplicates(candidate, [existing])).toEqual([existing])
  })

  it('klik berulang: nominal dan jenis sama dalam 5 menit meski nama berbeda', () => {
    const existing = tx({ name: 'Sesuatu yang lain', transactionDate: minutes(-4) })

    expect(findPossibleDuplicates(candidate, [existing])).toEqual([existing])
  })

  it('batas waktu: tepat 5 menit termasuk, lebih dari itu hanya jika nama mirip', () => {
    const exactlyStrict = tx({
      name: 'Lain',
      transactionDate: new Date(base.getTime() - DUPLICATE_STRICT_WINDOW_MS),
    })
    const justBeyond = tx({
      name: 'Lain',
      transactionDate: new Date(base.getTime() - DUPLICATE_STRICT_WINDOW_MS - 1),
    })

    expect(findPossibleDuplicates(candidate, [exactlyStrict])).toHaveLength(1)
    expect(findPossibleDuplicates(candidate, [justBeyond])).toHaveLength(0)
  })

  it('nama mirip hanya dihitung dalam jendela 6 jam', () => {
    const inside = tx({
      transactionDate: new Date(base.getTime() - DUPLICATE_SIMILAR_NAME_WINDOW_MS),
    })
    const outside = tx({
      transactionDate: new Date(base.getTime() - DUPLICATE_SIMILAR_NAME_WINDOW_MS - 1),
    })

    expect(findPossibleDuplicates(candidate, [inside])).toHaveLength(1)
    expect(findPossibleDuplicates(candidate, [outside])).toHaveLength(0)
  })

  it('nominal atau jenis berbeda bukan duplikat', () => {
    const rows = [tx({ amount: 26_000 }), tx({ type: 'income' })]

    expect(findPossibleDuplicates(candidate, rows)).toEqual([])
  })

  it('transaksi yang sudah dihapus diabaikan', () => {
    expect(findPossibleDuplicates(candidate, [tx({ deletedAt: base })])).toEqual([])
  })

  it('mengurutkan dari yang terdekat dan membatasi hasil', () => {
    const rows = [minutes(-4), minutes(-1), minutes(-3), minutes(-2), minutes(-5)].map(
      (transactionDate) => tx({ transactionDate }),
    )

    const result = findPossibleDuplicates(candidate, rows)

    expect(result).toHaveLength(3)
    expect(result.map((row) => row.transactionDate)).toEqual([
      minutes(-1),
      minutes(-2),
      minutes(-3),
    ])
  })

  it('dua transaksi sah dengan nominal sama pada hari berbeda bukan duplikat', () => {
    const yesterday = tx({ transactionDate: new Date(base.getTime() - 24 * 3_600_000) })

    expect(findPossibleDuplicates(candidate, [yesterday])).toEqual([])
  })
})

describe('TransactionService.findPossibleDuplicates (database)', () => {
  async function setup() {
    const context = createFinanceTestContext()
    await seedFinancialProfile(context.db, { openingBalanceDate: new Date('2026-01-01T00:00:00Z') })
    const food = await findCategory(context.db, 'Makanan', 'expense')
    const create = (name: string, amount: number, transactionDate: Date) =>
      context.services.transactions.createTransaction({
        name,
        amount,
        type: 'expense',
        categoryId: food.id,
        transactionDate,
      })
    return { ...context, create }
  }

  it('menemukan transaksi aktif yang mirip dan tidak menolak apa pun', async () => {
    const { services, create } = await setup()
    const first = await create('Beli kopi', 25_000, minutes(-2))

    const found = await services.transactions.findPossibleDuplicates(candidate)
    const second = await create('Beli kopi', 25_000, base)

    expect(found.map((row) => row.id)).toEqual([first.id])
    expect(second.id).not.toBe(first.id)
    expect(await services.transactions.listTransactions()).toHaveLength(2)
  })

  it('tidak menemukan transaksi yang sudah dihapus', async () => {
    const { services, create } = await setup()
    const first = await create('Beli kopi', 25_000, minutes(-2))
    await services.transactions.softDeleteTransaction(first.id)

    expect(await services.transactions.findPossibleDuplicates(candidate)).toEqual([])
  })

  it('tidak menulis apa pun ke database atau audit', async () => {
    const { db, services, create } = await setup()
    await create('Beli kopi', 25_000, minutes(-2))
    const before = [await db.transactions.count(), await db.audit_logs.count()]

    await services.transactions.findPossibleDuplicates(candidate)

    expect([await db.transactions.count(), await db.audit_logs.count()]).toEqual(before)
  })
})
