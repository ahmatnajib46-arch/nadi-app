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

import {
  RecordNotFoundError,
  TransactionBeforeOpeningDateError,
  TransactionNotDeletedError,
  TrashExpiredError,
  ValidationError,
} from './errors'
import { TRASH_RETENTION_DAYS, TRASH_RETENTION_MS, TransactionService } from './transactionService'

afterEach(async () => {
  await closeTestDatabases()
})

const DAY = 24 * 60 * 60 * 1000
const t0 = new Date('2026-02-01T05:00:00Z')
const openingDate = new Date('2026-01-01T00:00:00Z')

async function setup() {
  const context = createFinanceTestContext(t0)
  await seedFinancialProfile(context.db, {
    openingBalance: 1_000_000,
    openingBalanceDate: openingDate,
  })
  const food = await findCategory(context.db, 'Makanan', 'expense')
  const transport = await findCategory(context.db, 'Transportasi', 'expense')
  const salary = await findCategory(context.db, 'Gaji', 'income')
  const { services } = context

  const expense = (amount = 100_000, name = 'Makan', date = new Date('2026-01-10T05:00:00Z')) =>
    services.transactions.createTransaction({
      name,
      amount,
      type: 'expense',
      categoryId: food.id,
      transactionDate: date,
    })
  const income = (amount = 500_000, name = 'Gaji', date = new Date('2026-01-10T06:00:00Z')) =>
    services.transactions.createTransaction({
      name,
      amount,
      type: 'income',
      categoryId: salary.id,
      transactionDate: date,
    })

  const snapshot = async () => ({
    transactions: await context.db.transactions.orderBy('id').toArray(),
    audit: await context.db.audit_logs.orderBy('id').toArray(),
  })

  /** Saldo dan ringkasan dari service harus selalu sama dengan hitungan dari daftar aktif. */
  const assertConsistent = async () => {
    const active = await services.transactions.listTransactions()
    const income_ = active.filter((tx) => tx.type === 'income').reduce((s, tx) => s + tx.amount, 0)
    const expense_ = active
      .filter((tx) => tx.type === 'expense')
      .reduce((s, tx) => s + tx.amount, 0)
    const balance = await services.balance.getBalance()
    expect(balance).toMatchObject({
      totalIncome: income_,
      totalExpense: expense_,
      currentBalance: 1_000_000 + income_ - expense_,
    })
    const summary = await services.balance.getPeriodSummary({
      start: new Date('2026-01-01T00:00:00Z'),
      end: new Date('2026-03-01T00:00:00Z'),
    })
    expect(summary).toMatchObject({
      totalIncome: income_,
      totalExpense: expense_,
      netCashFlow: income_ - expense_,
      transactionCount: active.length,
    })
    return balance.currentBalance
  }

  return { ...context, food, transport, salary, expense, income, snapshot, assertConsistent }
}

describe('Edit transaksi', () => {
  it('memperbarui transaksi yang SAMA (bukan record baru) dan mencatat audit', async () => {
    const { services, db, expense, setNow } = await setup()
    const tx = await expense(100_000, 'Makan')
    setNow(new Date('2026-02-02T08:00:00Z'))

    const updated = await services.transactions.updateTransaction(tx.id, {
      name: 'Makan siang',
      amount: 120_000,
      notes: 'kantor',
    })

    expect(updated).toMatchObject({
      id: tx.id,
      name: 'Makan siang',
      amount: 120_000,
      notes: 'kantor',
      createdAt: tx.createdAt,
      updatedAt: new Date('2026-02-02T08:00:00Z'),
    })
    expect(await db.transactions.count()).toBe(1)
    expect((await services.transactions.listTransactions()).map((row) => row.id)).toEqual([tx.id])
    const logs = await db.audit_logs.toArray()
    expect(logs).toHaveLength(1)
    expect(logs[0]).toMatchObject({
      action: 'transaction_updated',
      entityId: tx.id,
      before: { name: 'Makan', amount: 100_000 },
      after: { name: 'Makan siang', amount: 120_000 },
    })
  })

  it('perubahan nominal, jenis, dan tanggal memperbarui saldo dan ringkasan', async () => {
    const { services, expense, salary, assertConsistent } = await setup()
    const tx = await expense(100_000)
    expect(await assertConsistent()).toBe(900_000)

    await services.transactions.updateTransaction(tx.id, { amount: 40_000 })
    expect(await assertConsistent()).toBe(960_000)

    await services.transactions.updateTransaction(tx.id, { type: 'income', categoryId: salary.id })
    expect(await assertConsistent()).toBe(1_040_000)

    // Dipindah ke bulan lain di luar rentang ringkasan Jan–Feb tetap konsisten pada saldo.
    await services.transactions.updateTransaction(tx.id, {
      transactionDate: new Date('2026-02-20T05:00:00Z'),
    })
    expect(await assertConsistent()).toBe(1_040_000)
  })

  it('mengubah kategori dan catatan (menghapus catatan dengan teks kosong)', async () => {
    const { services, db, expense, transport } = await setup()
    const tx = await expense()
    await services.transactions.updateTransaction(tx.id, { notes: 'catatan awal' })

    const updated = await services.transactions.updateTransaction(tx.id, {
      categoryId: transport.id,
      notes: '',
    })

    expect(updated.categoryId).toBe(transport.id)
    expect(updated.notes).toBeUndefined()
    expect('notes' in ((await db.transactions.get(tx.id)) as object)).toBe(false)
  })

  it('tanpa perubahan nilai: tidak ada tulisan dan tidak ada audit', async () => {
    const { services, expense, snapshot } = await setup()
    const tx = await expense()
    const before = await snapshot()

    const result = await services.transactions.updateTransaction(tx.id, {
      name: tx.name,
      amount: tx.amount,
      transactionDate: new Date(tx.transactionDate),
    })

    expect(result).toEqual(tx)
    expect(await snapshot()).toEqual(before)
  })

  describe('data tidak valid ditolak di service tanpa mengubah database atau audit', () => {
    it.each([
      ['nominal nol', { amount: 0 }, ValidationError],
      ['nominal negatif', { amount: -5000 }, ValidationError],
      ['nominal desimal', { amount: 1500.5 }, ValidationError],
      ['nominal NaN', { amount: Number.NaN }, ValidationError],
      ['nominal melebihi safe integer', { amount: Number.MAX_SAFE_INTEGER + 1 }, ValidationError],
      ['nama kosong', { name: '   ' }, ValidationError],
      ['jenis tidak valid', { type: 'transfer' as never }, ValidationError],
      ['tanggal tidak valid', { transactionDate: new Date('bukan tanggal') }, ValidationError],
      ['kategori tidak ada', { categoryId: 'tidak-ada' }, ValidationError],
      [
        'tanggal sebelum tanggal mulai',
        { transactionDate: new Date('2025-12-31T23:59:59Z') },
        TransactionBeforeOpeningDateError,
      ],
    ])('%s', async (_label, changes, errorType) => {
      const { services, expense, snapshot } = await setup()
      const tx = await expense()
      const before = await snapshot()

      await expect(services.transactions.updateTransaction(tx.id, changes)).rejects.toBeInstanceOf(
        errorType,
      )

      expect(await snapshot()).toEqual(before)
    })

    it('kategori bertipe lain dan kategori nonaktif ditolak', async () => {
      const { services, db, expense, salary, transport, snapshot } = await setup()
      const tx = await expense()
      await db.categories.update(transport.id, { isActive: false })
      const before = await snapshot()

      await expect(
        services.transactions.updateTransaction(tx.id, { categoryId: salary.id }),
      ).rejects.toThrow(/tidak sesuai/)
      await expect(
        services.transactions.updateTransaction(tx.id, { categoryId: transport.id }),
      ).rejects.toThrow(/tidak aktif/)

      expect(await snapshot()).toEqual(before)
    })

    it('transaksi tidak ada atau sudah dihapus tidak dapat diedit', async () => {
      const { services, expense, snapshot } = await setup()
      const tx = await expense()
      await services.transactions.softDeleteTransaction(tx.id)
      const before = await snapshot()

      await expect(
        services.transactions.updateTransaction('tidak-ada', { name: 'x' }),
      ).rejects.toBeInstanceOf(RecordNotFoundError)
      await expect(
        services.transactions.updateTransaction(tx.id, { name: 'x' }),
      ).rejects.toBeInstanceOf(RecordNotFoundError)

      expect(await snapshot()).toEqual(before)
    })
  })
})

describe('Hapus transaksi (soft delete)', () => {
  it('mengisi deletedAt, mempertahankan record, dan mengeluarkannya dari daftar, saldo, dan ringkasan', async () => {
    const { services, db, expense, income, setNow, assertConsistent } = await setup()
    const salary = await income(500_000)
    const coffee = await expense(100_000)
    expect(await assertConsistent()).toBe(1_400_000)
    setNow(new Date('2026-02-03T09:00:00Z'))

    const deleted = await services.transactions.softDeleteTransaction(coffee.id)

    expect(deleted.deletedAt).toEqual(new Date('2026-02-03T09:00:00Z'))
    expect(await db.transactions.count()).toBe(2)
    expect((await services.transactions.listTransactions()).map((row) => row.id)).toEqual([
      salary.id,
    ])
    expect(await assertConsistent()).toBe(1_500_000)
    const logs = await db.audit_logs.toArray()
    expect(logs.map((log) => log.action)).toEqual(['transaction_deleted'])
  })

  it('menghapus semua transaksi mengembalikan saldo ke saldo awal', async () => {
    const { services, expense, income, assertConsistent } = await setup()
    const a = await expense(100_000)
    const b = await income(500_000)

    await services.transactions.softDeleteTransaction(a.id)
    await services.transactions.softDeleteTransaction(b.id)

    expect(await assertConsistent()).toBe(1_000_000)
  })

  it('menghapus dua kali atau menghapus yang tidak ada ditolak tanpa perubahan', async () => {
    const { services, expense, snapshot } = await setup()
    const tx = await expense()
    await services.transactions.softDeleteTransaction(tx.id)
    const before = await snapshot()

    await expect(services.transactions.softDeleteTransaction(tx.id)).rejects.toBeInstanceOf(
      RecordNotFoundError,
    )
    await expect(services.transactions.softDeleteTransaction('tidak-ada')).rejects.toBeInstanceOf(
      RecordNotFoundError,
    )

    expect(await snapshot()).toEqual(before)
  })
})

describe('Pulihkan transaksi (restore)', () => {
  async function deleted(expenseAmount = 100_000) {
    const ctx = await setup()
    const tx = await ctx.expense(expenseAmount)
    ctx.setNow(new Date('2026-02-03T09:00:00Z'))
    const removed = await ctx.services.transactions.softDeleteTransaction(tx.id)
    return { ...ctx, tx, removed, deletedAt: removed.deletedAt as Date }
  }

  it('mengembalikan transaksi yang sama ke kondisi aktif dan ikut dihitung lagi', async () => {
    const { services, db, tx, assertConsistent, setNow } = await deleted(100_000)
    expect(await assertConsistent()).toBe(1_000_000)
    setNow(new Date('2026-02-10T10:00:00Z'))

    const restored = await services.transactions.restoreTransaction(tx.id)

    expect(restored).toMatchObject({
      id: tx.id,
      name: tx.name,
      amount: tx.amount,
      type: tx.type,
      categoryId: tx.categoryId,
      transactionDate: tx.transactionDate,
      createdAt: tx.createdAt,
      updatedAt: new Date('2026-02-10T10:00:00Z'),
    })
    expect(restored.deletedAt).toBeUndefined()
    // Representasi aktif = field deletedAt benar-benar tidak ada.
    expect('deletedAt' in ((await db.transactions.get(tx.id)) as object)).toBe(false)
    expect(await db.transactions.count()).toBe(1)
    expect((await services.transactions.listTransactions()).map((row) => row.id)).toEqual([tx.id])
    expect(await assertConsistent()).toBe(900_000)
    expect(await services.transactions.listTrash()).toEqual([])
  })

  it('mencatat audit pemulihan berisi nilai deletedAt sebelumnya', async () => {
    const { services, db, tx, deletedAt } = await deleted()

    await services.transactions.restoreTransaction(tx.id)

    const log = (await db.audit_logs.toArray()).find((row) => row.action === 'transaction_restored')
    expect(log).toMatchObject({
      entityType: 'transaction',
      entityId: tx.id,
      before: { deletedAt },
      after: { deletedAt: null },
    })
  })

  it('transaksi yang dipulihkan dapat diedit dan dihapus lagi', async () => {
    const { services, tx, assertConsistent } = await deleted(100_000)
    await services.transactions.restoreTransaction(tx.id)

    await services.transactions.updateTransaction(tx.id, { amount: 60_000 })
    expect(await assertConsistent()).toBe(940_000)

    await services.transactions.softDeleteTransaction(tx.id)
    expect(await assertConsistent()).toBe(1_000_000)
  })

  describe('batas 30 hari', () => {
    it('konstanta retensi adalah 30 hari', () => {
      expect(TRASH_RETENTION_DAYS).toBe(30)
      expect(TRASH_RETENTION_MS).toBe(30 * DAY)
    })

    it.each([
      ['segera setelah dihapus', 0],
      ['hari ke-29', 29 * DAY],
      ['satu milidetik sebelum 30 hari', 30 * DAY - 1],
      ['tepat 30 hari', 30 * DAY],
    ])('boleh dipulihkan: %s', async (_label, elapsed) => {
      const { services, tx, deletedAt, setNow } = await deleted()
      setNow(new Date(deletedAt.getTime() + elapsed))

      const restored = await services.transactions.restoreTransaction(tx.id)

      expect(restored.deletedAt).toBeUndefined()
    })

    it.each([
      ['satu milidetik lewat 30 hari', 30 * DAY + 1],
      ['31 hari', 31 * DAY],
      ['1 tahun', 365 * DAY],
    ])('ditolak: %s, tanpa mengubah database atau audit', async (_label, elapsed) => {
      const { services, tx, deletedAt, setNow, snapshot, assertConsistent } = await deleted()
      setNow(new Date(deletedAt.getTime() + elapsed))
      const before = await snapshot()

      await expect(services.transactions.restoreTransaction(tx.id)).rejects.toBeInstanceOf(
        TrashExpiredError,
      )

      expect(await snapshot()).toEqual(before)
      expect(await assertConsistent()).toBe(1_000_000)
    })
  })

  describe('data tidak valid', () => {
    it('transaksi yang masih aktif tidak dapat dipulihkan', async () => {
      const { services, expense, snapshot } = await setup()
      const tx = await expense()
      const before = await snapshot()

      await expect(services.transactions.restoreTransaction(tx.id)).rejects.toBeInstanceOf(
        TransactionNotDeletedError,
      )

      expect(await snapshot()).toEqual(before)
    })

    it('memulihkan dua kali: yang kedua ditolak', async () => {
      const { services, tx, snapshot } = await deleted()
      await services.transactions.restoreTransaction(tx.id)
      const before = await snapshot()

      await expect(services.transactions.restoreTransaction(tx.id)).rejects.toBeInstanceOf(
        TransactionNotDeletedError,
      )

      expect(await snapshot()).toEqual(before)
    })

    it('id yang tidak ada ditolak', async () => {
      const { services, snapshot } = await setup()
      const before = await snapshot()

      await expect(services.transactions.restoreTransaction('tidak-ada')).rejects.toBeInstanceOf(
        RecordNotFoundError,
      )

      expect(await snapshot()).toEqual(before)
    })
  })

  it('tanggal mulai dipindah setelah transaksi: pemulihan tetap boleh, tetapi tidak dihitung', async () => {
    const { services, tx, setNow } = await deleted(100_000)
    setNow(new Date('2026-02-04T00:00:00Z'))
    await services.profile.saveOpeningBalance({
      amount: 1_000_000,
      date: new Date('2026-01-20T05:00:00Z'),
      confirmChange: true,
    })

    const restored = await services.transactions.restoreTransaction(tx.id)

    expect(restored.deletedAt).toBeUndefined()
    // Transaksi (10 Jan) berada sebelum tanggal mulai baru (20 Jan): aktif tetapi tidak dihitung.
    const balance = await services.balance.getBalance()
    expect(balance.currentBalance).toBe(1_000_000)
    expect(await assertConsistentIgnoringOpening(services)).toBe(1_000_000)
  })

  it('atomik: jika audit gagal ditulis, pemulihan dibatalkan', async () => {
    const db = openTestDatabase()
    await seedFinancialProfile(db, { openingBalance: 1_000_000, openingBalanceDate: openingDate })
    const auditLogs = new AuditLogRepository(db)
    let clock = t0
    const service = new TransactionService({
      transactions: new TransactionRepository(db),
      categories: new CategoryRepository(db),
      profiles: new FinancialProfileRepository(db),
      auditLogs,
      runInTransaction: (work) => db.runInTransaction(work),
      now: () => clock,
    })
    const food = await findCategory(db, 'Makanan', 'expense')
    const tx = await service.createTransaction({
      name: 'Makan',
      amount: 100_000,
      type: 'expense',
      categoryId: food.id,
      transactionDate: new Date('2026-01-10T05:00:00Z'),
    })
    clock = new Date('2026-02-03T09:00:00Z')
    await service.softDeleteTransaction(tx.id)
    clock = new Date('2026-02-04T09:00:00Z')
    vi.spyOn(auditLogs, 'add').mockRejectedValue(new Error('audit gagal'))

    await expect(service.restoreTransaction(tx.id)).rejects.toThrow('audit gagal')

    expect((await db.transactions.get(tx.id))?.deletedAt).toEqual(new Date('2026-02-03T09:00:00Z'))
    expect(await service.listTransactions()).toEqual([])
    expect(await db.audit_logs.count()).toBe(1) // hanya audit penghapusan
  })
})

/** Saldo ulang dari semua transaksi aktif yang >= tanggal mulai (pembanding independen). */
async function assertConsistentIgnoringOpening(
  services: Awaited<ReturnType<typeof setup>>['services'],
): Promise<number> {
  const profile = (await services.profile.getProfile())!
  const active = await services.transactions.listTransactions()
  const counted = active.filter(
    (tx) => tx.transactionDate.getTime() >= profile.openingBalanceDate.getTime(),
  )
  return counted.reduce(
    (sum, tx) => sum + (tx.type === 'income' ? tx.amount : -tx.amount),
    profile.openingBalance,
  )
}

describe('Daftar Sampah', () => {
  it('berisi hanya transaksi terhapus, terbaru dihapus di atas, dengan batas pemulihan', async () => {
    const { services, expense, income, setNow } = await setup()
    const a = await expense(10_000, 'A')
    const b = await income(20_000, 'B')
    await expense(30_000, 'C-aktif')
    setNow(new Date('2026-02-02T00:00:00Z'))
    await services.transactions.softDeleteTransaction(a.id)
    setNow(new Date('2026-02-05T00:00:00Z'))
    await services.transactions.softDeleteTransaction(b.id)

    const trash = await services.transactions.listTrash()

    expect(trash.map((item) => item.transaction.name)).toEqual(['B', 'A'])
    expect(trash[0].restorableUntil).toEqual(new Date('2026-03-07T00:00:00Z'))
    expect(trash.every((item) => item.isRestorable)).toBe(true)
  })

  it('menandai transaksi yang sudah lewat 30 hari sebagai tidak dapat dipulihkan', async () => {
    const { services, expense, setNow } = await setup()
    const tx = await expense()
    setNow(new Date('2026-02-02T00:00:00Z'))
    await services.transactions.softDeleteTransaction(tx.id)

    setNow(new Date('2026-03-04T00:00:00Z')) // tepat 30 hari
    expect((await services.transactions.listTrash())[0].isRestorable).toBe(true)

    setNow(new Date('2026-03-04T00:00:00.001Z')) // 30 hari + 1 ms
    expect((await services.transactions.listTrash())[0].isRestorable).toBe(false)
  })

  it('kosong jika tidak ada transaksi terhapus', async () => {
    const { services, expense } = await setup()
    await expense()

    expect(await services.transactions.listTrash()).toEqual([])
  })
})

describe('Konsistensi saldo setelah rangkaian operasi', () => {
  it('setiap langkah menghasilkan saldo dan ringkasan yang sama dengan hitungan dari data aktif', async () => {
    const { services, expense, income, setNow, assertConsistent } = await setup()
    const a = await expense(100_000, 'A')
    expect(await assertConsistent()).toBe(900_000)
    const b = await income(700_000, 'B')
    expect(await assertConsistent()).toBe(1_600_000)

    await services.transactions.updateTransaction(a.id, { amount: 250_000 })
    expect(await assertConsistent()).toBe(1_450_000)

    setNow(new Date('2026-02-02T00:00:00Z'))
    await services.transactions.softDeleteTransaction(b.id)
    expect(await assertConsistent()).toBe(750_000)

    await services.transactions.restoreTransaction(b.id)
    expect(await assertConsistent()).toBe(1_450_000)

    await services.transactions.updateTransaction(b.id, { amount: 100_000 })
    expect(await assertConsistent()).toBe(850_000)

    await services.transactions.softDeleteTransaction(a.id)
    await services.transactions.softDeleteTransaction(b.id)
    expect(await assertConsistent()).toBe(1_000_000)

    await services.transactions.restoreTransaction(a.id)
    expect(await assertConsistent()).toBe(750_000)
  })
})
