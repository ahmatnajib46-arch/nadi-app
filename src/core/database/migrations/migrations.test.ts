import { afterEach, describe, expect, it } from 'vitest'

import { getDeviceTimeZone } from '@/shared/utils/timezone'
import { closeTestDatabases, openTestDatabase } from '@/test/testDatabase'
import type { AuditLog, Category, FinancialProfile, Transaction } from '@/types/finance'

import type { NadiDatabase } from '../db'
import { DEFAULT_CATEGORY_SEEDS } from '../defaultCategories'
import { migrations, type SchemaMigration } from './index'
import { migration001 } from './v001-initial'

afterEach(async () => {
  await closeTestDatabases()
})

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const at = new Date(2026, 0, 15, 10)

/**
 * Menyiapkan database "versi 1 lama": hanya migrasi 001, kategori bawaan ber-ID ACAK,
 * profil tanpa `timezone`, serta transaksi dan audit yang merujuk ID kategori lama.
 */
async function createLegacyV1Database(name: string) {
  const legacy = openTestDatabase({ name, migrations: [migration001] })
  await legacy.open()

  // Menggantikan kategori bawaan dengan ID acak seperti pada database sebelum Sprint 2 final.
  const seeded = await legacy.categories.toArray()
  const legacyIdBySeedId = new Map<string, string>()
  await legacy.categories.clear()
  const legacyRows: Category[] = seeded.map((category) => {
    const legacyId = crypto.randomUUID()
    legacyIdBySeedId.set(category.id, legacyId)
    return { ...category, id: legacyId }
  })
  await legacy.categories.bulkAdd(legacyRows)

  const idOf = (name: string, type: 'income' | 'expense') => {
    const seed = DEFAULT_CATEGORY_SEEDS.find((row) => row.name === name && row.type === type)!
    return { seedId: seed.id, legacyId: legacyIdBySeedId.get(seed.id)! }
  }
  const food = idOf('Makanan', 'expense')
  const salary = idOf('Gaji', 'income')

  const profile = {
    id: 'main',
    openingBalance: 1_000_000,
    openingBalanceDate: new Date(2026, 0, 10),
    currency: 'IDR',
    createdAt: at,
    updatedAt: at,
  } as unknown as FinancialProfile
  await legacy.financial_profile.put(profile)

  const transaction = (
    id: string,
    categoryId: string,
    type: 'income' | 'expense',
  ): Transaction => ({
    id,
    name: `tx-${id}`,
    amount: 10_000,
    type,
    categoryId,
    transactionDate: new Date(2026, 0, 12, 9),
    source: 'manual',
    createdAt: at,
    updatedAt: at,
  })
  await legacy.transactions.bulkAdd([
    transaction('t-food-1', food.legacyId, 'expense'),
    transaction('t-food-2', food.legacyId, 'expense'),
    transaction('t-salary', salary.legacyId, 'income'),
    { ...transaction('t-deleted', food.legacyId, 'expense'), deletedAt: at },
  ])

  const audit: AuditLog = {
    id: 'a-1',
    entityType: 'transaction',
    entityId: 't-food-1',
    action: 'transaction_updated',
    before: { categoryId: salary.legacyId, amount: 1 },
    after: { categoryId: food.legacyId, amount: 10_000 },
    createdAt: at,
  }
  await legacy.audit_logs.add(audit)

  const snapshot = {
    profile: await legacy.financial_profile.toArray(),
    transactions: await legacy.transactions.orderBy('id').toArray(),
    categoryCount: await legacy.categories.count(),
    legacyIds: [...legacyIdBySeedId.values()],
  }
  legacy.close()

  return { food, salary, snapshot }
}

/** Versi skema terbaru; tes tidak boleh mengunci nomor versi tertentu. */
const LATEST_VERSION = migrations[migrations.length - 1].version

async function openLatest(name: string): Promise<NadiDatabase> {
  const upgraded = openTestDatabase({ name, migrations })
  await upgraded.open()
  return upgraded
}

describe('Migrasi v2: timezone profil dan ID kategori bawaan', () => {
  it('menaikkan versi ke 2 dan mempertahankan seluruh data lama', async () => {
    const name = `NadiTest-${crypto.randomUUID()}`
    const { snapshot } = await createLegacyV1Database(name)

    const db = await openLatest(name)

    expect(db.verno).toBe(LATEST_VERSION)
    expect(await db.categories.count()).toBe(snapshot.categoryCount)
    expect(await db.transactions.count()).toBe(snapshot.transactions.length)
    expect(await db.audit_logs.count()).toBe(1)
    expect(await db.financial_profile.count()).toBe(1)
  })

  it('mengisi timezone profil lama dengan zona waktu perangkat tanpa mengubah data lain', async () => {
    const name = `NadiTest-${crypto.randomUUID()}`
    const { snapshot } = await createLegacyV1Database(name)

    const db = await openLatest(name)
    const [profile] = await db.financial_profile.toArray()

    expect(profile.timezone).toBe(getDeviceTimeZone())
    expect(profile).toMatchObject({
      id: 'main',
      openingBalance: 1_000_000,
      openingBalanceDate: snapshot.profile[0].openingBalanceDate,
      currency: 'IDR',
      createdAt: at,
      updatedAt: at,
    })
  })

  it('tidak menimpa timezone yang sudah ada pada profil', async () => {
    const name = `NadiTest-${crypto.randomUUID()}`
    await createLegacyV1Database(name)
    const v1 = openTestDatabase({ name, migrations: [migration001] })
    await v1.open()
    await v1.financial_profile.update('main', { timezone: 'Pacific/Auckland' } as never)
    v1.close()

    const db = await openLatest(name)

    expect((await db.financial_profile.get('main'))?.timezone).toBe('Pacific/Auckland')
  })

  it('mengubah ID kategori bawaan ber-ID acak menjadi ID tetap', async () => {
    const name = `NadiTest-${crypto.randomUUID()}`
    const { snapshot } = await createLegacyV1Database(name)

    const db = await openLatest(name)
    const ids = (await db.categories.toArray()).map((category) => category.id).sort()

    expect(ids).toEqual(DEFAULT_CATEGORY_SEEDS.map((seed) => seed.id).sort())
    expect(ids.every((id) => UUID_PATTERN.test(id))).toBe(true)
    expect(snapshot.legacyIds.some((id) => ids.includes(id))).toBe(false)
  })

  it('mengarahkan rujukan transaksi ke ID baru tanpa kehilangan data transaksi', async () => {
    const name = `NadiTest-${crypto.randomUUID()}`
    const { food, salary, snapshot } = await createLegacyV1Database(name)

    const db = await openLatest(name)
    const after = await db.transactions.orderBy('id').toArray()

    expect(after.map((tx) => tx.id)).toEqual(snapshot.transactions.map((tx) => tx.id))
    expect(after.find((tx) => tx.id === 't-food-1')?.categoryId).toBe(food.seedId)
    expect(after.find((tx) => tx.id === 't-food-2')?.categoryId).toBe(food.seedId)
    expect(after.find((tx) => tx.id === 't-salary')?.categoryId).toBe(salary.seedId)
    // Transaksi yang sudah dihapus (Trash) ikut dipertahankan dan dirujukkan.
    expect(after.find((tx) => tx.id === 't-deleted')).toMatchObject({
      categoryId: food.seedId,
      deletedAt: at,
    })
    // Field lain tidak berubah.
    for (const tx of after) {
      const original = snapshot.transactions.find((row) => row.id === tx.id)!
      expect({ ...tx, categoryId: '' }).toEqual({ ...original, categoryId: '' })
    }
    // Setiap transaksi merujuk kategori yang benar-benar ada.
    const categoryIds = new Set((await db.categories.toArray()).map((category) => category.id))
    expect(after.every((tx) => categoryIds.has(tx.categoryId))).toBe(true)
  })

  it('mengarahkan rujukan kategori pada riwayat audit ke ID baru', async () => {
    const name = `NadiTest-${crypto.randomUUID()}`
    const { food, salary } = await createLegacyV1Database(name)

    const db = await openLatest(name)
    const log = await db.audit_logs.get('a-1')

    expect(log?.before).toEqual({ categoryId: salary.seedId, amount: 1 })
    expect(log?.after).toEqual({ categoryId: food.seedId, amount: 10_000 })
  })

  it('menggabungkan ke kategori ber-ID tetap jika sudah ada tanpa membuat duplikat', async () => {
    const name = `NadiTest-${crypto.randomUUID()}`
    const { food } = await createLegacyV1Database(name)
    // Kondisi campuran: kategori ber-ID tetap juga sudah ada di database lama.
    const v1 = openTestDatabase({ name, migrations: [migration001] })
    await v1.open()
    const template = (await v1.categories.toArray())[0]
    await v1.categories.add({ ...template, id: food.seedId, name: 'Makanan', type: 'expense' })
    v1.close()

    const db = await openLatest(name)
    const makanan = (await db.categories.toArray()).filter(
      (category) => category.name === 'Makanan' && category.type === 'expense',
    )

    expect(makanan).toHaveLength(1)
    expect(makanan[0].id).toBe(food.seedId)
    expect((await db.transactions.get('t-food-1'))?.categoryId).toBe(food.seedId)
  })

  it('tidak menyentuh kategori buatan pengguna (bukan bawaan)', async () => {
    const name = `NadiTest-${crypto.randomUUID()}`
    await createLegacyV1Database(name)
    const v1 = openTestDatabase({ name, migrations: [migration001] })
    await v1.open()
    const custom: Category = {
      id: 'custom-1',
      name: 'Makanan',
      type: 'expense',
      icon: 'x',
      isDefault: false,
      isActive: true,
      createdAt: at,
      updatedAt: at,
    }
    await v1.categories.add(custom)
    v1.close()

    const db = await openLatest(name)

    expect(await db.categories.get('custom-1')).toEqual(custom)
    expect(await db.categories.count()).toBe(15)
  })

  it('database baru langsung berada di versi terbaru dengan ID tetap (upgrade tidak dijalankan)', async () => {
    const db = openTestDatabase()
    await db.open()

    expect(db.verno).toBe(LATEST_VERSION)
    expect((await db.categories.toArray()).map((category) => category.id).sort()).toEqual(
      DEFAULT_CATEGORY_SEEDS.map((seed) => seed.id).sort(),
    )
  })
})

describe('Migrasi yang gagal', () => {
  const failingMigration: SchemaMigration = {
    version: LATEST_VERSION + 1,
    description: 'Migrasi uji yang merusak data lalu gagal',
    stores: { transactions: 'id, transactionDate, categoryId, deletedAt, createdAt, updatedAt' },
    async upgrade(transaction) {
      // Perubahan yang sudah terjadi sebelum kegagalan harus ikut dibatalkan.
      await transaction.table('categories').clear()
      await transaction.table('transactions').clear()
      throw new Error('migrasi uji gagal')
    },
  }

  it('tidak merusak data lama: database tetap utuh pada versi sebelumnya', async () => {
    const name = `NadiTest-${crypto.randomUUID()}`
    const { snapshot } = await createLegacyV1Database(name)
    // Naik ke versi 2 secara normal terlebih dahulu.
    await openLatest(name).then((db) => db.close())
    const before = openTestDatabase({ name, migrations })
    await before.open()
    const categoriesBefore = await before.categories.toArray()
    const transactionsBefore = await before.transactions.orderBy('id').toArray()
    const profileBefore = await before.financial_profile.toArray()
    before.close()

    const failing = openTestDatabase({ name, migrations: [...migrations, failingMigration] })
    await expect(failing.open()).rejects.toThrow('migrasi uji gagal')
    failing.close()

    const after = openTestDatabase({ name, migrations })
    await after.open()

    expect(after.verno).toBe(LATEST_VERSION)
    expect(await after.categories.toArray()).toEqual(categoriesBefore)
    expect(await after.transactions.orderBy('id').toArray()).toEqual(transactionsBefore)
    expect(await after.financial_profile.toArray()).toEqual(profileBefore)
    expect(transactionsBefore).toHaveLength(snapshot.transactions.length)
    expect(await after.audit_logs.count()).toBe(1)
  })

  it('upgrade v2 yang gagal di tengah jalan membatalkan seluruh perubahan v2', async () => {
    const name = `NadiTest-${crypto.randomUUID()}`
    const { snapshot } = await createLegacyV1Database(name)
    const brokenV2: SchemaMigration = {
      ...migrations[1],
      async upgrade(transaction) {
        await migrations[1].upgrade?.(transaction)
        throw new Error('gagal setelah migrasi v2')
      },
    }

    const broken = openTestDatabase({ name, migrations: [migration001, brokenV2] })
    await expect(broken.open()).rejects.toThrow('gagal setelah migrasi v2')
    broken.close()

    // Database masih versi 1 dengan ID kategori lama, profil tanpa timezone, dan semua data.
    const v1 = openTestDatabase({ name, migrations: [migration001] })
    await v1.open()
    expect(v1.verno).toBe(1)
    const ids = (await v1.categories.toArray()).map((category) => category.id)
    expect(ids.sort()).toEqual([...snapshot.legacyIds].sort())
    expect(await v1.transactions.count()).toBe(snapshot.transactions.length)
    expect('timezone' in (await v1.financial_profile.get('main'))!).toBe(false)
  })
})
