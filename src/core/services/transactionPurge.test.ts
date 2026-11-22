import { afterEach, describe, expect, it, vi } from 'vitest'

import { TransactionRepository } from '@/core/repositories/transactionRepository'
import {
  closeTestDatabases,
  createFinanceTestContext,
  findCategory,
  seedFinancialProfile,
} from '@/test/testDatabase'

import { RecordNotFoundError, TrashExpiredError } from './errors'
import { TRASH_RETENTION_MS } from './transactionService'

afterEach(async () => {
  vi.restoreAllMocks()
  await closeTestDatabases()
})

const DAY = 24 * 60 * 60 * 1000
const t0 = new Date('2026-02-01T05:00:00Z')

async function setup() {
  const context = createFinanceTestContext(t0)
  await seedFinancialProfile(context.db, {
    openingBalance: 1_000_000,
    openingBalanceDate: new Date('2026-01-01T00:00:00Z'),
  })
  const food = await findCategory(context.db, 'Makanan', 'expense')
  const { services, db, setNow } = context

  const expense = (name: string, amount = 100_000) =>
    services.transactions.createTransaction({
      name,
      amount,
      type: 'expense',
      categoryId: food.id,
      transactionDate: new Date('2026-01-10T05:00:00Z'),
    })

  /** Membuat transaksi lalu menghapusnya pada `deletedAt`; jam dikembalikan ke `t0`. */
  const trashed = async (name: string, deletedAt: Date, amount = 100_000) => {
    setNow(t0)
    const tx = await expense(name, amount)
    setNow(deletedAt)
    await services.transactions.softDeleteTransaction(tx.id)
    return tx
  }

  const exists = async (id: string) => (await db.transactions.get(id)) !== undefined
  const auditCount = (id: string) =>
    db.audit_logs.where('[entityType+entityId]').equals(['transaction', id]).count()

  return { ...context, food, expense, trashed, exists, auditCount }
}

describe('Penghapusan permanen Sampah — batas waktu 30 × 24 jam', () => {
  it('retensi adalah tepat 30 hari dalam milidetik', () => {
    expect(TRASH_RETENTION_MS).toBe(30 * DAY)
  })

  it.each([
    ['baru dihapus', 0],
    ['29 hari', 29 * DAY],
    ['30 hari kurang 1 ms', 30 * DAY - 1],
    ['tepat 30 hari', 30 * DAY],
  ])('transaksi dihapus %s lalu TIDAK dihapus permanen', async (_label, age) => {
    const { services, trashed, exists, setNow } = await setup()
    const deletedAt = new Date('2026-02-01T05:00:00Z')
    const tx = await trashed('Kopi', deletedAt)

    setNow(new Date(deletedAt.getTime() + age))
    const result = await services.transactions.purgeExpiredTrash()

    expect(result.purgedIds).toEqual([])
    expect(await exists(tx.id)).toBe(true)
  })

  it.each([
    ['30 hari lebih 1 ms', 30 * DAY + 1],
    ['31 hari', 31 * DAY],
    ['1 tahun', 365 * DAY],
  ])('transaksi dihapus %s lalu dihapus permanen', async (_label, age) => {
    const { services, trashed, exists, setNow } = await setup()
    const deletedAt = new Date('2026-02-01T05:00:00Z')
    const tx = await trashed('Kopi', deletedAt)

    setNow(new Date(deletedAt.getTime() + age))
    const result = await services.transactions.purgeExpiredTrash()

    expect(result.purgedIds).toEqual([tx.id])
    expect(await exists(tx.id)).toBe(false)
  })

  it('batas purge sama dengan batas pemulihan: tepat 30 hari bisa dipulihkan, +1 ms purge', async () => {
    const { services, trashed, setNow } = await setup()
    const deletedAt = new Date('2026-02-01T05:00:00Z')
    const tx = await trashed('Kopi', deletedAt)

    setNow(new Date(deletedAt.getTime() + 30 * DAY))
    expect((await services.transactions.purgeExpiredTrash()).purgedIds).toEqual([])
    await expect(services.transactions.restoreTransaction(tx.id)).resolves.toMatchObject({
      id: tx.id,
    })
  })

  it('transaksi yang sudah dipulihkan tidak pernah dihapus permanen', async () => {
    const { services, trashed, exists, setNow } = await setup()
    const deletedAt = new Date('2026-02-01T05:00:00Z')
    const tx = await trashed('Kopi', deletedAt)

    setNow(new Date(deletedAt.getTime() + 10 * DAY))
    await services.transactions.restoreTransaction(tx.id)

    setNow(new Date(deletedAt.getTime() + 400 * DAY))
    expect((await services.transactions.purgeExpiredTrash()).purgedIds).toEqual([])
    expect(await exists(tx.id)).toBe(true)
    expect((await services.transactions.getTransaction(tx.id))?.deletedAt).toBeUndefined()
  })

  it('transaksi aktif yang sangat lama tidak tersentuh', async () => {
    const { services, expense, exists, setNow } = await setup()
    const tx = await expense('Aktif')

    setNow(new Date(t0.getTime() + 1000 * DAY))
    expect((await services.transactions.purgeExpiredTrash()).purgedIds).toEqual([])
    expect(await exists(tx.id)).toBe(true)
  })

  it('deletedAt di masa depan (jam mundur) tidak dihapus', async () => {
    const { services, trashed, exists, setNow } = await setup()
    const tx = await trashed('Kopi', new Date(t0.getTime() + 5 * DAY))

    // `trashed` meninggalkan jam pada waktu hapus; mundurkan ke t0 (sebelum deletedAt).
    setNow(t0)
    expect((await services.transactions.purgeExpiredTrash()).purgedIds).toEqual([])
    expect(await exists(tx.id)).toBe(true)
  })

  it('database kosong atau tanpa Sampah: tidak ada yang dihapus dan tidak ada galat', async () => {
    const { services } = await setup()
    expect(await services.transactions.purgeExpiredTrash()).toEqual({ purgedIds: [] })
  })
})

describe('Penghapusan permanen Sampah — pembersihan dan konsistensi data', () => {
  it('hanya yang kedaluwarsa yang dihapus; yang masih masa pemulihan dan aktif tetap utuh', async () => {
    const { services, expense, trashed, exists, setNow } = await setup()
    const base = new Date('2026-02-01T05:00:00Z')
    const old = await trashed('Lama', base)
    const edge = await trashed('Batas', new Date(base.getTime() + 1 * DAY))
    const fresh = await trashed('Baru', new Date(base.getTime() + 20 * DAY))
    setNow(base)
    const active = await expense('Aktif')

    // Lama: 31 hari; Batas: tepat 30 hari; Baru: 11 hari.
    setNow(new Date(base.getTime() + 31 * DAY))
    const result = await services.transactions.purgeExpiredTrash()

    expect(result.purgedIds).toEqual([old.id])
    expect(await exists(old.id)).toBe(false)
    expect(await exists(edge.id)).toBe(true)
    expect(await exists(fresh.id)).toBe(true)
    expect(await exists(active.id)).toBe(true)
  })

  it('menghapus beberapa transaksi kedaluwarsa sekaligus', async () => {
    const { services, trashed, exists, setNow } = await setup()
    const a = await trashed('A', new Date('2026-02-01T05:00:00Z'))
    const b = await trashed('B', new Date('2026-02-02T05:00:00Z'))

    setNow(new Date('2026-04-01T05:00:00Z'))
    const result = await services.transactions.purgeExpiredTrash()

    expect([...result.purgedIds].sort()).toEqual([a.id, b.id].sort())
    expect(await exists(a.id)).toBe(false)
    expect(await exists(b.id)).toBe(false)
  })

  it('idempoten: panggilan kedua tidak menghapus apa pun', async () => {
    const { services, trashed, setNow } = await setup()
    await trashed('Kopi', new Date('2026-02-01T05:00:00Z'))
    setNow(new Date('2026-04-01T05:00:00Z'))

    expect((await services.transactions.purgeExpiredTrash()).purgedIds).toHaveLength(1)
    expect((await services.transactions.purgeExpiredTrash()).purgedIds).toEqual([])
  })

  it('log audit transaksi yang dihapus permanen ikut dihapus; log lain tetap', async () => {
    const { services, db, expense, trashed, auditCount, setNow } = await setup()
    const old = await trashed('Lama', new Date('2026-02-01T05:00:00Z'))
    setNow(new Date('2026-02-01T05:00:00Z'))
    const keep = await expense('Dipertahankan')
    await services.transactions.updateTransaction(keep.id, { amount: 150_000 })
    await services.profile.saveOpeningBalance({
      amount: 2_000_000,
      date: new Date('2026-01-01T00:00:00Z'),
      confirmChange: true,
    })
    const profileAudit = await db.audit_logs.where('entityType').equals('financial_profile').count()
    expect(profileAudit).toBeGreaterThan(0)
    expect(await auditCount(old.id)).toBe(1)
    expect(await auditCount(keep.id)).toBe(1)

    setNow(new Date('2026-04-01T05:00:00Z'))
    await services.transactions.purgeExpiredTrash()

    expect(await auditCount(old.id)).toBe(0)
    expect(await auditCount(keep.id)).toBe(1)
    expect(await db.audit_logs.where('entityType').equals('financial_profile').count()).toBe(
      profileAudit,
    )
  })

  it('tidak menyisakan log audit yatim (semua log transaksi menunjuk transaksi yang ada)', async () => {
    const { services, db, expense, trashed, setNow } = await setup()
    const old = await trashed('Lama', new Date('2026-02-01T05:00:00Z'))
    await services.transactions.restoreTransaction(old.id) // audit restore pada jam yang sama
    await services.transactions.softDeleteTransaction(old.id)
    setNow(new Date('2026-02-02T05:00:00Z'))
    const keep = await expense('Aktif')
    await services.transactions.updateTransaction(keep.id, { name: 'Aktif 2' })

    setNow(new Date('2026-06-01T05:00:00Z'))
    await services.transactions.purgeExpiredTrash()

    const ids = new Set((await db.transactions.toArray()).map((row) => row.id))
    const logs = (await db.audit_logs.toArray()).filter((log) => log.entityType === 'transaction')
    expect(logs.length).toBeGreaterThan(0)
    for (const log of logs) expect(ids.has(log.entityId)).toBe(true)
  })

  it('saldo dan ringkasan tidak berubah oleh purge', async () => {
    const { services, expense, trashed, setNow } = await setup()
    await trashed('Lama', new Date('2026-02-01T05:00:00Z'), 300_000)
    setNow(new Date('2026-02-01T05:00:00Z'))
    await expense('Aktif', 50_000)
    const range = {
      start: new Date('2026-01-01T00:00:00Z'),
      end: new Date('2026-03-01T00:00:00Z'),
    }
    setNow(new Date('2026-04-01T05:00:00Z'))
    const balanceBefore = await services.balance.getBalance()
    const summaryBefore = await services.balance.getPeriodSummary(range)

    await services.transactions.purgeExpiredTrash()

    expect(await services.balance.getBalance()).toEqual(balanceBefore)
    expect(await services.balance.getPeriodSummary(range)).toEqual(summaryBefore)
    expect(balanceBefore.currentBalance).toBe(1_000_000 - 50_000)
  })

  it('listTrash tidak lagi memuat transaksi yang sudah dihapus permanen', async () => {
    const { services, trashed, setNow } = await setup()
    await trashed('Lama', new Date('2026-02-01T05:00:00Z'))
    await trashed('Baru', new Date('2026-03-20T05:00:00Z'))
    setNow(new Date('2026-04-01T05:00:00Z'))
    expect((await services.transactions.listTrash()).map((item) => item.transaction.name)).toEqual([
      'Baru',
      'Lama',
    ])

    await services.transactions.purgeExpiredTrash()

    const trash = await services.transactions.listTrash()
    expect(trash.map((item) => item.transaction.name)).toEqual(['Baru'])
    expect(trash[0].isRestorable).toBe(true)
  })

  it('memulihkan transaksi yang sudah dihapus permanen ditolak sebagai tidak ditemukan', async () => {
    const { services, trashed, setNow } = await setup()
    const tx = await trashed('Kopi', new Date('2026-02-01T05:00:00Z'))
    setNow(new Date('2026-04-01T05:00:00Z'))
    await services.transactions.purgeExpiredTrash()

    await expect(services.transactions.restoreTransaction(tx.id)).rejects.toBeInstanceOf(
      RecordNotFoundError,
    )
  })

  it('atomik: jika penghapusan gagal, transaksi DAN log audit tetap utuh', async () => {
    const { services, db, trashed, exists, auditCount, setNow } = await setup()
    const tx = await trashed('Kopi', new Date('2026-02-01T05:00:00Z'))
    setNow(new Date('2026-04-01T05:00:00Z'))
    const before = {
      transactions: await db.transactions.toArray(),
      audit: await db.audit_logs.toArray(),
    }
    vi.spyOn(TransactionRepository.prototype, 'deleteByIds').mockRejectedValueOnce(
      new Error('disk penuh'),
    )

    await expect(services.transactions.purgeExpiredTrash()).rejects.toThrow('disk penuh')

    expect(await exists(tx.id)).toBe(true)
    expect(await auditCount(tx.id)).toBe(1)
    expect({
      transactions: await db.transactions.toArray(),
      audit: await db.audit_logs.toArray(),
    }).toEqual(before)

    // Percobaan berikutnya (tanpa galat) berhasil.
    expect((await services.transactions.purgeExpiredTrash()).purgedIds).toEqual([tx.id])
  })
})

describe('Penghapusan permanen Sampah — pemulihan backup tidak menghidupkan kembali data kedaluwarsa', () => {
  /** Meniru backup: salinan seluruh isi tabel; "restore" menulis kembali apa adanya. */
  async function takeBackup(db: Awaited<ReturnType<typeof setup>>['db']) {
    return {
      transactions: await db.transactions.toArray(),
      audit: await db.audit_logs.toArray(),
    }
  }
  async function restoreBackup(
    db: Awaited<ReturnType<typeof setup>>['db'],
    backup: Awaited<ReturnType<typeof takeBackup>>,
  ) {
    await db.transactions.bulkPut(backup.transactions)
    await db.audit_logs.bulkPut(backup.audit)
  }

  it('data kedaluwarsa yang kembali dari backup lama tidak dihitung, tidak bisa dipulihkan, lalu dibersihkan lagi', async () => {
    const { services, db, expense, trashed, exists, auditCount, setNow } = await setup()
    const old = await trashed('Lama', new Date('2026-02-01T05:00:00Z'), 400_000)
    setNow(new Date('2026-02-01T05:00:00Z'))
    const keep = await expense('Aktif', 50_000)

    // Backup dibuat saat transaksi masih di Sampah.
    const backup = await takeBackup(db)

    // Lewat 31 hari: dibersihkan.
    setNow(new Date('2026-03-05T05:00:00Z'))
    await services.transactions.purgeExpiredTrash()
    expect(await exists(old.id)).toBe(false)
    const balanceAfterPurge = await services.balance.getBalance()

    // Pemulihan backup lama memasukkan kembali baris kedaluwarsa.
    await restoreBackup(db, backup)
    expect(await exists(old.id)).toBe(true)

    // Sebelum dibersihkan pun: tidak dihitung, tidak muncul, tidak dapat dipulihkan.
    expect(await services.balance.getBalance()).toEqual(balanceAfterPurge)
    expect((await services.transactions.listTransactions()).map((row) => row.id)).toEqual([keep.id])
    const trashItem = (await services.transactions.listTrash()).find(
      (item) => item.transaction.id === old.id,
    )
    expect(trashItem?.isRestorable).toBe(false)
    await expect(services.transactions.restoreTransaction(old.id)).rejects.toBeInstanceOf(
      TrashExpiredError,
    )

    // Pembersihan berikutnya (mis. saat aplikasi aktif lagi) menghapusnya kembali, beserta audit.
    const result = await services.transactions.purgeExpiredTrash()
    expect(result.purgedIds).toEqual([old.id])
    expect(await exists(old.id)).toBe(false)
    expect(await auditCount(old.id)).toBe(0)
    expect(await services.balance.getBalance()).toEqual(balanceAfterPurge)
    expect(await exists(keep.id)).toBe(true)
  })

  it('backup yang dibuat SETELAH pembersihan tidak memuat transaksi kedaluwarsa', async () => {
    const { services, db, trashed, setNow } = await setup()
    const old = await trashed('Lama', new Date('2026-02-01T05:00:00Z'))
    setNow(new Date('2026-04-01T05:00:00Z'))
    await services.transactions.purgeExpiredTrash()

    const backup = await takeBackup(db)

    expect(backup.transactions.map((row) => row.id)).not.toContain(old.id)
    expect(backup.audit.filter((log) => log.entityId === old.id)).toEqual([])
  })

  it('backup yang masih dalam masa pemulihan tetap dapat dipulihkan setelah restore backup', async () => {
    const { services, db, trashed, setNow } = await setup()
    const deletedAt = new Date('2026-02-01T05:00:00Z')
    const tx = await trashed('Kopi', deletedAt)
    const backup = await takeBackup(db)

    await db.transactions.clear()
    await db.audit_logs.where('entityType').equals('transaction').delete()
    await restoreBackup(db, backup)

    setNow(new Date(deletedAt.getTime() + 10 * DAY))
    expect((await services.transactions.purgeExpiredTrash()).purgedIds).toEqual([])
    await expect(services.transactions.restoreTransaction(tx.id)).resolves.toMatchObject({
      id: tx.id,
    })
  })
})

describe('Riwayat perubahan transaksi (Detail Lengkap)', () => {
  it('mengembalikan log audit transaksi itu saja, terlama di atas', async () => {
    const { services, expense, setNow } = await setup()
    const tx = await expense('Kopi')
    const other = await expense('Lain')

    setNow(new Date('2026-02-02T05:00:00Z'))
    await services.transactions.updateTransaction(tx.id, { amount: 120_000 })
    await services.transactions.updateTransaction(other.id, { amount: 1_000 })
    setNow(new Date('2026-02-03T05:00:00Z'))
    await services.transactions.softDeleteTransaction(tx.id)
    setNow(new Date('2026-02-04T05:00:00Z'))
    await services.transactions.restoreTransaction(tx.id)

    const history = await services.transactions.listTransactionHistory(tx.id)

    expect(history.map((log) => log.action)).toEqual([
      'transaction_updated',
      'transaction_deleted',
      'transaction_restored',
    ])
    expect(history.every((log) => log.entityId === tx.id)).toBe(true)
    expect(history[0]).toMatchObject({ before: { amount: 100_000 }, after: { amount: 120_000 } })
  })

  it('transaksi tanpa perubahan memiliki riwayat kosong', async () => {
    const { services, expense } = await setup()
    const tx = await expense('Kopi')

    expect(await services.transactions.listTransactionHistory(tx.id)).toEqual([])
  })

  it('transaksi yang tidak ada atau sudah dihapus permanen ditolak', async () => {
    const { services, trashed, setNow } = await setup()
    await expect(services.transactions.listTransactionHistory('tidak-ada')).rejects.toBeInstanceOf(
      RecordNotFoundError,
    )

    const tx = await trashed('Kopi', new Date('2026-02-01T05:00:00Z'))
    setNow(new Date('2026-04-01T05:00:00Z'))
    await services.transactions.purgeExpiredTrash()
    await expect(services.transactions.listTransactionHistory(tx.id)).rejects.toBeInstanceOf(
      RecordNotFoundError,
    )
  })
})
