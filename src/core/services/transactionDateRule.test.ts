import { afterEach, describe, expect, it } from 'vitest'

import {
  closeTestDatabases,
  createFinanceTestContext,
  findCategory,
  seedFinancialProfile,
} from '@/test/testDatabase'

import { TransactionBeforeOpeningDateError, ValidationError } from './errors'

afterEach(async () => {
  await closeTestDatabases()
})

/** Aturan: transactionDate >= openingBalanceDate ditegakkan di service (PRD 5.2). */
const startsAt = new Date('2026-01-10T17:00:00Z') // 11 Jan 2026 00:00 WIB

async function setup() {
  const context = createFinanceTestContext(new Date('2026-01-15T10:00:00Z'))
  await seedFinancialProfile(context.db, {
    openingBalance: 1_000_000,
    openingBalanceDate: startsAt,
    timezone: 'Asia/Jakarta',
  })
  const food = await findCategory(context.db, 'Makanan', 'expense')
  const salary = await findCategory(context.db, 'Gaji', 'income')
  const create = (transactionDate: Date, overrides: { amount?: number } = {}) =>
    context.services.transactions.createTransaction({
      name: 'Kopi',
      amount: overrides.amount ?? 25_000,
      type: 'expense',
      categoryId: food.id,
      transactionDate,
    })

  /** Snapshot seluruh isi database yang relevan untuk membuktikan tidak ada perubahan. */
  const snapshot = async () => ({
    transactions: await context.db.transactions.orderBy('id').toArray(),
    audit: await context.db.audit_logs.orderBy('id').toArray(),
    profile: await context.db.financial_profile.toArray(),
  })

  return { ...context, food, salary, create, snapshot }
}

describe('Pembuatan transaksi sebelum tanggal mulai pencatatan', () => {
  it('menolak transaksi yang lebih awal dari tanggal mulai', async () => {
    const { create } = await setup()

    const failure = await create(new Date('2026-01-01T05:00:00Z')).catch((error: unknown) => error)

    expect(failure).toBeInstanceOf(TransactionBeforeOpeningDateError)
    expect(failure).toBeInstanceOf(ValidationError)
    expect(failure).toMatchObject({
      name: 'TransactionBeforeOpeningDateError',
      field: 'transactionDate',
    })
  })

  it('penolakan tidak mengubah database maupun audit log', async () => {
    const { create, snapshot } = await setup()
    const before = await snapshot()

    await expect(create(new Date('2026-01-10T16:59:59.999Z'))).rejects.toBeInstanceOf(
      TransactionBeforeOpeningDateError,
    )

    expect(await snapshot()).toEqual(before)
    expect(before.transactions).toHaveLength(0)
    expect(before.audit).toHaveLength(0)
  })

  it('satu milidetik sebelum batas ditolak, tepat pada batas diterima', async () => {
    const { create, db } = await setup()

    await expect(create(new Date(startsAt.getTime() - 1))).rejects.toBeInstanceOf(
      TransactionBeforeOpeningDateError,
    )
    expect(await db.transactions.count()).toBe(0)

    const accepted = await create(new Date(startsAt))

    expect(accepted.transactionDate).toEqual(startsAt)
    expect(await db.transactions.count()).toBe(1)
  })

  it('transaksi setelah tanggal mulai (termasuk masa depan) diterima', async () => {
    const { create, db } = await setup()

    await create(new Date('2026-01-11T03:00:00Z'))
    await create(new Date('2030-06-01T00:00:00Z'))

    expect(await db.transactions.count()).toBe(2)
  })

  it('batas mengikuti tanggal mulai yang tersimpan di profil (zona waktu profil)', async () => {
    const { db, services, food } = await setup()
    // Memindahkan tanggal mulai ke 20 Jan 2026 00:00 WIB lewat service (terkonfirmasi).
    await services.profile.saveOpeningBalance({
      amount: 1_000_000,
      date: new Date('2026-01-20T05:00:00Z'),
      confirmChange: true,
    })
    const auditBefore = await db.audit_logs.count()
    const input = (iso: string) => ({
      name: 'Kopi',
      amount: 25_000,
      type: 'expense' as const,
      categoryId: food.id,
      transactionDate: new Date(iso),
    })

    // 19 Jan 23:59:59 WIB → ditolak; 20 Jan 00:00 WIB → diterima.
    await expect(
      services.transactions.createTransaction(input('2026-01-19T16:59:59Z')),
    ).rejects.toBeInstanceOf(TransactionBeforeOpeningDateError)
    await services.transactions.createTransaction(input('2026-01-19T17:00:00Z'))

    expect(await db.transactions.count()).toBe(1)
    expect(await db.audit_logs.count()).toBe(auditBefore)
  })

  it('validasi tanggal bersama aturan lain: nominal tidak valid tetap ditolak lebih dulu', async () => {
    const { create } = await setup()

    await expect(create(new Date('2026-01-01T05:00:00Z'), { amount: 0 })).rejects.toMatchObject({
      field: 'amount',
    })
  })
})

describe('Pembaruan tanggal transaksi', () => {
  async function withTransaction() {
    const context = await setup()
    const tx = await context.create(new Date('2026-01-15T05:00:00Z'))
    return { ...context, tx }
  }

  it('menolak memindahkan tanggal ke sebelum tanggal mulai tanpa mengubah database atau audit', async () => {
    const { services, tx, snapshot } = await withTransaction()
    const before = await snapshot()

    await expect(
      services.transactions.updateTransaction(tx.id, {
        transactionDate: new Date('2026-01-10T16:59:59Z'),
      }),
    ).rejects.toBeInstanceOf(TransactionBeforeOpeningDateError)

    expect(await snapshot()).toEqual(before)
    expect(before.audit).toHaveLength(0)
  })

  it('penolakan bersama perubahan lain membatalkan seluruh pembaruan', async () => {
    const { services, tx, snapshot } = await withTransaction()
    const before = await snapshot()

    await expect(
      services.transactions.updateTransaction(tx.id, {
        name: 'Nama baru',
        amount: 99_000,
        transactionDate: new Date('2026-01-01T05:00:00Z'),
      }),
    ).rejects.toBeInstanceOf(TransactionBeforeOpeningDateError)

    expect(await snapshot()).toEqual(before)
  })

  it('menerima pemindahan tanggal ke batas atau sesudahnya dan mencatat audit', async () => {
    const { services, tx, db } = await withTransaction()

    const updated = await services.transactions.updateTransaction(tx.id, {
      transactionDate: new Date(startsAt),
    })

    expect(updated.transactionDate).toEqual(startsAt)
    expect(await db.audit_logs.count()).toBe(1)
  })

  it('tidak memeriksa aturan jika tanggal tidak diubah (data lama sebelum tanggal mulai tetap dapat diedit)', async () => {
    const { services, db, food } = await setup()
    // Data lama: tercatat sebelum aturan ini berlaku atau sebelum tanggal mulai dipindah.
    const legacyDate = new Date('2026-01-01T05:00:00Z')
    await db.transactions.add({
      id: 'legacy-1',
      name: 'Lama',
      amount: 10_000,
      type: 'expense',
      categoryId: food.id,
      transactionDate: legacyDate,
      source: 'manual',
      createdAt: legacyDate,
      updatedAt: legacyDate,
    })

    const renamed = await services.transactions.updateTransaction('legacy-1', {
      name: 'Lama (revisi)',
    })
    const sameDate = await services.transactions.updateTransaction('legacy-1', {
      transactionDate: new Date(legacyDate),
    })

    expect(renamed.name).toBe('Lama (revisi)')
    expect(sameDate.transactionDate).toEqual(legacyDate)
    // Namun memindahkannya ke tanggal sebelum mulai yang lain tetap ditolak.
    await expect(
      services.transactions.updateTransaction('legacy-1', {
        transactionDate: new Date('2026-01-05T05:00:00Z'),
      }),
    ).rejects.toBeInstanceOf(TransactionBeforeOpeningDateError)
  })
})
