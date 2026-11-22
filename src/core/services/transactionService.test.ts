import { afterEach, describe, expect, it, vi } from 'vitest'

import { AuditLogRepository } from '@/core/repositories/auditLogRepository'
import { CategoryRepository } from '@/core/repositories/categoryRepository'
import { FinancialProfileRepository } from '@/core/repositories/financialProfileRepository'
import { TransactionRepository } from '@/core/repositories/transactionRepository'
import {
  closeTestDatabases,
  createFinanceTestContext,
  findCategory,
  openTestDatabase,
  seedFinancialProfile,
} from '@/test/testDatabase'

import { FinancialProfileNotSetError, RecordNotFoundError, ValidationError } from './errors'
import { TransactionService } from './transactionService'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const created = new Date(2026, 0, 15, 10)
const txDate = new Date(2026, 0, 14, 8, 30)

afterEach(async () => {
  await closeTestDatabases()
})

/** Profil keuangan sudah ada (prasyarat pembuatan transaksi). */
async function setup() {
  const context = createFinanceTestContext(created)
  await seedFinancialProfile(context.db)
  const food = await findCategory(context.db, 'Makanan', 'expense')
  const transport = await findCategory(context.db, 'Transportasi', 'expense')
  const salary = await findCategory(context.db, 'Gaji', 'income')
  return { ...context, food, transport, salary }
}

describe('Prasyarat saldo awal', () => {
  const input = (categoryId: string) => ({
    name: 'Kopi',
    amount: 25_000,
    type: 'expense' as const,
    categoryId,
    transactionDate: txDate,
  })

  it('menolak membuat transaksi jika financial profile belum tersedia', async () => {
    const { db, services } = createFinanceTestContext(created)
    const food = await findCategory(db, 'Makanan', 'expense')

    await expect(services.transactions.createTransaction(input(food.id))).rejects.toBeInstanceOf(
      FinancialProfileNotSetError,
    )
    expect(await db.transactions.count()).toBe(0)
  })

  it('menerima transaksi setelah saldo awal diatur lewat service', async () => {
    const { db, services } = createFinanceTestContext(created)
    const food = await findCategory(db, 'Makanan', 'expense')
    await expect(services.transactions.createTransaction(input(food.id))).rejects.toBeInstanceOf(
      FinancialProfileNotSetError,
    )

    await services.profile.saveOpeningBalance({ amount: 0, date: new Date(2026, 0, 1) })
    const tx = await services.transactions.createTransaction(input(food.id))

    expect(tx.name).toBe('Kopi')
    expect(await db.transactions.count()).toBe(1)
  })

  it('validasi input tetap lebih dulu daripada pemeriksaan profil', async () => {
    const { services } = createFinanceTestContext(created)

    await expect(
      services.transactions.createTransaction({ ...input('x'), amount: 0 }),
    ).rejects.toBeInstanceOf(ValidationError)
  })
})

describe('Pembuatan dan pembacaan transaksi', () => {
  it('membuat transaksi dengan id UUID, default manual, dan timestamp', async () => {
    const { services, food } = await setup()

    const tx = await services.transactions.createTransaction({
      name: '  Kopi  ',
      amount: 25_000,
      type: 'expense',
      categoryId: food.id,
      transactionDate: txDate,
      notes: '  pagi  ',
    })

    expect(tx.id).toMatch(UUID_PATTERN)
    expect(tx).toMatchObject({
      name: 'Kopi',
      amount: 25_000,
      type: 'expense',
      categoryId: food.id,
      transactionDate: txDate,
      notes: 'pagi',
      source: 'manual',
      createdAt: created,
      updatedAt: created,
    })
    expect(tx.deletedAt).toBeUndefined()
    expect(await services.transactions.getTransaction(tx.id)).toEqual(tx)
  })

  it('tidak menyimpan field opsional yang kosong', async () => {
    const { services, db, food } = await setup()

    const tx = await services.transactions.createTransaction({
      name: 'Kopi',
      amount: 25_000,
      type: 'expense',
      categoryId: food.id,
      transactionDate: txDate,
      notes: '   ',
    })

    const stored = (await db.transactions.get(tx.id)) as unknown as Record<string, unknown>
    expect('notes' in stored).toBe(false)
    expect('receiptId' in stored).toBe(false)
    expect('deletedAt' in stored).toBe(false)
  })

  it('menyimpan referensi nota hanya lewat receiptId', async () => {
    const { services, food } = await setup()

    const tx = await services.transactions.createTransaction({
      name: 'Belanja nota',
      amount: 100_000,
      type: 'expense',
      categoryId: food.id,
      transactionDate: txDate,
      source: 'receipt_scan',
      receiptId: 'receipt-1',
    })

    expect(tx).toMatchObject({ source: 'receipt_scan', receiptId: 'receipt-1' })
  })

  it('mengembalikan undefined untuk id yang tidak ada', async () => {
    const { services } = await setup()

    expect(await services.transactions.getTransaction('tidak-ada')).toBeUndefined()
  })

  it('mendaftar transaksi dari yang terbaru (tanggal lalu waktu dibuat)', async () => {
    const { services, food, setNow } = await setup()
    const make = (name: string, date: Date) =>
      services.transactions.createTransaction({
        name,
        amount: 1000,
        type: 'expense',
        categoryId: food.id,
        transactionDate: date,
      })

    await make('lama', new Date(2026, 0, 10, 9))
    await make('baru', new Date(2026, 0, 14, 9))
    setNow(new Date(2026, 0, 15, 11))
    await make('sama-tanggal-dibuat-belakangan', new Date(2026, 0, 14, 9))

    const names = (await services.transactions.listTransactions()).map((tx) => tx.name)

    expect(names).toEqual(['sama-tanggal-dibuat-belakangan', 'baru', 'lama'])
  })
})

describe('Validasi transaksi', () => {
  it.each([
    ['nol', 0],
    ['negatif', -5000],
    ['desimal', 1500.5],
    ['NaN', Number.NaN],
    ['tak hingga', Number.POSITIVE_INFINITY],
    ['melebihi safe integer', Number.MAX_SAFE_INTEGER + 1],
    ['bukan angka', '25000' as unknown as number],
  ])('menolak nominal %s', async (_label, amount) => {
    const { services, db, food } = await setup()

    await expect(
      services.transactions.createTransaction({
        name: 'Kopi',
        amount,
        type: 'expense',
        categoryId: food.id,
        transactionDate: txDate,
      }),
    ).rejects.toMatchObject({ name: 'ValidationError', field: 'amount' })
    expect(await db.transactions.count()).toBe(0)
  })

  it('menerima nominal safe integer maksimum', async () => {
    const { services, food } = await setup()

    const tx = await services.transactions.createTransaction({
      name: 'Besar',
      amount: Number.MAX_SAFE_INTEGER,
      type: 'expense',
      categoryId: food.id,
      transactionDate: txDate,
    })

    expect(tx.amount).toBe(Number.MAX_SAFE_INTEGER)
  })

  it('menolak nama kosong, tipe tidak valid, dan tanggal tidak valid', async () => {
    const { services, food } = await setup()
    const base = {
      name: 'Kopi',
      amount: 1000,
      type: 'expense' as const,
      categoryId: food.id,
      transactionDate: txDate,
    }

    await expect(
      services.transactions.createTransaction({ ...base, name: '   ' }),
    ).rejects.toMatchObject({ field: 'name' })
    await expect(
      services.transactions.createTransaction({ ...base, type: 'transfer' as never }),
    ).rejects.toMatchObject({ field: 'type' })
    await expect(
      services.transactions.createTransaction({
        ...base,
        transactionDate: new Date('bukan tanggal'),
      }),
    ).rejects.toMatchObject({ field: 'transactionDate' })
    await expect(
      services.transactions.createTransaction({ ...base, source: 'lainnya' as never }),
    ).rejects.toMatchObject({ field: 'source' })
  })

  it('menolak kategori yang tidak ada', async () => {
    const { services } = await setup()

    await expect(
      services.transactions.createTransaction({
        name: 'Kopi',
        amount: 1000,
        type: 'expense',
        categoryId: 'tidak-ada',
        transactionDate: txDate,
      }),
    ).rejects.toMatchObject({ name: 'ValidationError', field: 'categoryId' })
  })

  it('menolak kategori yang tipenya tidak sesuai dengan transaksi', async () => {
    const { services, salary, food } = await setup()

    await expect(
      services.transactions.createTransaction({
        name: 'Kopi',
        amount: 1000,
        type: 'expense',
        categoryId: salary.id,
        transactionDate: txDate,
      }),
    ).rejects.toThrow(/tidak sesuai/)
    await expect(
      services.transactions.createTransaction({
        name: 'Gaji',
        amount: 1000,
        type: 'income',
        categoryId: food.id,
        transactionDate: txDate,
      }),
    ).rejects.toBeInstanceOf(ValidationError)
  })

  it('menolak kategori yang tidak aktif', async () => {
    const { services, db, food } = await setup()
    await db.categories.update(food.id, { isActive: false })

    await expect(
      services.transactions.createTransaction({
        name: 'Kopi',
        amount: 1000,
        type: 'expense',
        categoryId: food.id,
        transactionDate: txDate,
      }),
    ).rejects.toThrow(/tidak aktif/)
  })
})

describe('Pembaruan transaksi', () => {
  async function createCoffee() {
    const ctx = await setup()
    const tx = await ctx.services.transactions.createTransaction({
      name: 'Kopi',
      amount: 25_000,
      type: 'expense',
      categoryId: ctx.food.id,
      transactionDate: txDate,
      notes: 'pagi',
    })
    return { ...ctx, tx }
  }

  it('memperbarui record yang sama dan mencatat audit sebelum/sesudah', async () => {
    const { services, db, tx, transport, setNow } = await createCoffee()
    setNow(new Date(2026, 0, 16, 12))

    const updated = await services.transactions.updateTransaction(tx.id, {
      name: 'Bensin',
      amount: 50_000,
      categoryId: transport.id,
    })

    expect(updated).toMatchObject({
      id: tx.id,
      name: 'Bensin',
      amount: 50_000,
      categoryId: transport.id,
      createdAt: created,
      updatedAt: new Date(2026, 0, 16, 12),
    })
    expect(await db.transactions.count()).toBe(1)

    const logs = await db.audit_logs.toArray()
    expect(logs).toHaveLength(1)
    expect(logs[0]).toMatchObject({
      entityType: 'transaction',
      entityId: tx.id,
      action: 'transaction_updated',
      before: { name: 'Kopi', amount: 25_000 },
      after: { name: 'Bensin', amount: 50_000, categoryId: transport.id },
    })
  })

  it('tidak menulis dan tidak mencatat audit jika tidak ada nilai yang berubah', async () => {
    const { services, db, tx, setNow } = await createCoffee()
    setNow(new Date(2026, 0, 16, 12))

    const same = await services.transactions.updateTransaction(tx.id, {
      name: 'Kopi',
      amount: 25_000,
      transactionDate: new Date(txDate),
    })

    expect(same).toEqual(tx)
    expect(await db.audit_logs.count()).toBe(0)
  })

  it('menghapus catatan saat notes dikosongkan', async () => {
    const { services, db, tx } = await createCoffee()

    const updated = await services.transactions.updateTransaction(tx.id, { notes: '  ' })

    expect(updated.notes).toBeUndefined()
    const stored = (await db.transactions.get(tx.id)) as unknown as Record<string, unknown>
    expect('notes' in stored).toBe(false)
  })

  it('memvalidasi kategori saat kategori atau tipe berubah', async () => {
    const { services, tx, salary } = await createCoffee()

    await expect(
      services.transactions.updateTransaction(tx.id, { categoryId: salary.id }),
    ).rejects.toThrow(/tidak sesuai/)
    // Mengubah tipe saja membuat kategori lama (expense) tidak cocok.
    await expect(
      services.transactions.updateTransaction(tx.id, { type: 'income' }),
    ).rejects.toThrow(/tidak sesuai/)
    expect((await services.transactions.getTransaction(tx.id))?.type).toBe('expense')
  })

  it('mengizinkan perubahan tipe bersama kategori yang sesuai', async () => {
    const { services, tx, salary } = await createCoffee()

    const updated = await services.transactions.updateTransaction(tx.id, {
      type: 'income',
      categoryId: salary.id,
    })

    expect(updated).toMatchObject({ type: 'income', categoryId: salary.id })
  })

  it('menolak nominal tidak valid dan transaksi yang tidak ada', async () => {
    const { services, tx } = await createCoffee()

    await expect(
      services.transactions.updateTransaction(tx.id, { amount: 0 }),
    ).rejects.toMatchObject({ field: 'amount' })
    await expect(
      services.transactions.updateTransaction('tidak-ada', { name: 'x' }),
    ).rejects.toBeInstanceOf(RecordNotFoundError)
  })

  it('tidak dapat memperbarui transaksi yang sudah dihapus', async () => {
    const { services, tx } = await createCoffee()
    await services.transactions.softDeleteTransaction(tx.id)

    await expect(
      services.transactions.updateTransaction(tx.id, { name: 'Teh' }),
    ).rejects.toBeInstanceOf(RecordNotFoundError)
  })
})

describe('Soft delete transaksi', () => {
  it('mengisi deletedAt tanpa menghapus record dan mengeluarkannya dari daftar aktif', async () => {
    const { services, db, food, setNow } = await setup()
    const tx = await services.transactions.createTransaction({
      name: 'Kopi',
      amount: 25_000,
      type: 'expense',
      categoryId: food.id,
      transactionDate: txDate,
    })
    setNow(new Date(2026, 0, 17, 8))

    const deleted = await services.transactions.softDeleteTransaction(tx.id)

    expect(deleted.deletedAt).toEqual(new Date(2026, 0, 17, 8))
    expect(await db.transactions.count()).toBe(1)
    expect(await services.transactions.listTransactions()).toEqual([])
    expect(await services.transactions.listTransactions({ includeDeleted: true })).toHaveLength(1)
    expect((await services.transactions.getTransaction(tx.id))?.deletedAt).toEqual(
      new Date(2026, 0, 17, 8),
    )

    const logs = await new AuditLogRepository(db).listByEntity('transaction', tx.id)
    expect(logs.map((log) => log.action)).toEqual(['transaction_deleted'])
  })

  it('menolak menghapus transaksi yang tidak ada atau sudah dihapus', async () => {
    const { services, food } = await setup()
    const tx = await services.transactions.createTransaction({
      name: 'Kopi',
      amount: 25_000,
      type: 'expense',
      categoryId: food.id,
      transactionDate: txDate,
    })

    await expect(services.transactions.softDeleteTransaction('tidak-ada')).rejects.toBeInstanceOf(
      RecordNotFoundError,
    )
    await services.transactions.softDeleteTransaction(tx.id)
    await expect(services.transactions.softDeleteTransaction(tx.id)).rejects.toThrow(
      /sudah dihapus/,
    )
  })
})

describe('Atomisitas operasi transaksi', () => {
  function createServiceWithFailingAudit() {
    const db = openTestDatabase()
    const transactions = new TransactionRepository(db)
    const auditLogs = new AuditLogRepository(db)
    const service = new TransactionService({
      transactions,
      categories: new CategoryRepository(db),
      profiles: new FinancialProfileRepository(db),
      auditLogs,
      runInTransaction: (work) => db.runInTransaction(work),
      now: () => new Date(2026, 0, 16, 12),
    })
    return { db, auditLogs, service }
  }

  async function seedTransaction(
    db: ReturnType<typeof openTestDatabase>,
    service: TransactionService,
  ) {
    await seedFinancialProfile(db)
    const food = await findCategory(db, 'Makanan', 'expense')
    const tx = await service.createTransaction({
      name: 'Kopi',
      amount: 25_000,
      type: 'expense',
      categoryId: food.id,
      transactionDate: txDate,
    })
    return { food, tx }
  }

  it('membatalkan pembaruan jika audit gagal ditulis', async () => {
    const { db, auditLogs, service } = createServiceWithFailingAudit()
    const { tx } = await seedTransaction(db, service)
    vi.spyOn(auditLogs, 'add').mockRejectedValue(new Error('audit gagal'))

    await expect(service.updateTransaction(tx.id, { amount: 99_000 })).rejects.toThrow(
      'audit gagal',
    )

    expect((await db.transactions.get(tx.id))?.amount).toBe(25_000)
    expect(await db.audit_logs.count()).toBe(0)
  })

  it('membatalkan soft delete jika audit gagal ditulis', async () => {
    const { db, auditLogs, service } = createServiceWithFailingAudit()
    const { tx } = await seedTransaction(db, service)
    vi.spyOn(auditLogs, 'add').mockRejectedValue(new Error('audit gagal'))

    await expect(service.softDeleteTransaction(tx.id)).rejects.toThrow('audit gagal')

    expect((await db.transactions.get(tx.id))?.deletedAt).toBeUndefined()
    expect(await service.listTransactions()).toHaveLength(1)
  })
})
