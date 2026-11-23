import { IDBKeyRange, indexedDB } from 'fake-indexeddb'
import { afterEach, describe, expect, it } from 'vitest'

import { closeTestDatabases, openTestDatabase } from '@/test/testDatabase'

import { createDatabase } from './db'
import { DEFAULT_CATEGORY_SEEDS } from './defaultCategories'
import { assertValidMigrations, migrations, type SchemaMigration } from './migrations'
import { DATABASE_NAME } from './schema'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

afterEach(async () => {
  await closeTestDatabases()
})

describe('Inisialisasi database', () => {
  it('memakai nama database NADI secara default', () => {
    const db = createDatabase({ dexie: { indexedDB, IDBKeyRange } })

    expect(DATABASE_NAME).toBe('NadiDB')
    expect(db.name).toBe('NadiDB')
    db.close()
  })

  it('membuat tabel Finance dan keamanan pada versi skema terbaru', async () => {
    const db = openTestDatabase()
    await db.open()

    expect(db.verno).toBe(migrations[migrations.length - 1].version)
    expect(db.tables.map((table) => table.name).sort()).toEqual([
      'audit_logs',
      'categories',
      'financial_profile',
      'security_credentials',
      'transactions',
    ])
  })

  it('mengisi kategori bawaan PRD 9.2 saat database pertama kali dibuat', async () => {
    const db = openTestDatabase()
    await db.open()

    const all = await db.categories.toArray()
    const income = all.filter((category) => category.type === 'income')
    const expense = all.filter((category) => category.type === 'expense')

    expect(income.map((category) => category.name).sort()).toEqual(
      ['Bisnis', 'Freelance', 'Gaji', 'Hadiah', 'Investasi', 'Lainnya'].sort(),
    )
    expect(expense.map((category) => category.name).sort()).toEqual(
      [
        'Belanja',
        'Hiburan',
        'Kesehatan',
        'Lainnya',
        'Makanan',
        'Pendidikan',
        'Tagihan',
        'Transportasi',
      ].sort(),
    )
    expect(all.every((category) => category.isDefault && category.isActive)).toBe(true)
    expect(all.every((category) => UUID_PATTERN.test(category.id))).toBe(true)
    expect(new Set(all.map((category) => category.id)).size).toBe(all.length)
  })

  it('memakai ID kategori bawaan yang sama pada setiap database baru (lintas perangkat)', async () => {
    const first = openTestDatabase()
    const second = openTestDatabase()
    await Promise.all([first.open(), second.open()])

    const idsByKey = async (db: typeof first) =>
      Object.fromEntries(
        (await db.categories.toArray()).map((category) => [
          `${category.type}:${category.name}`,
          category.id,
        ]),
      )

    const firstIds = await idsByKey(first)
    expect(await idsByKey(second)).toEqual(firstIds)
    expect(Object.keys(firstIds)).toHaveLength(14)
    expect(
      DEFAULT_CATEGORY_SEEDS.every((seed) => firstIds[`${seed.type}:${seed.name}`] === seed.id),
    ).toBe(true)
    // ID dibekukan: perubahan akan memutus kompatibilitas backup/restore.
    expect(firstIds['income:Gaji']).toBe('73ee0eca-8e1c-4beb-80d9-3a0717db4ed6')
    expect(firstIds['expense:Lainnya']).toBe('5e3a21df-4e7a-4aaf-9820-0f20a2eb00cd')
  })

  it('tidak menggandakan kategori bawaan saat database dibuka ulang', async () => {
    const name = `NadiTest-${crypto.randomUUID()}`
    const first = openTestDatabase({ name })
    await first.open()
    first.close()

    const second = openTestDatabase({ name })
    await second.open()

    expect(await second.categories.count()).toBe(14)
  })
})

describe('Migration', () => {
  it('mempertahankan data lama saat skema dinaikkan ke versi baru', async () => {
    const name = `NadiTest-${crypto.randomUUID()}`
    const now = new Date(2026, 0, 15, 10)

    const v1 = openTestDatabase({ name })
    await v1.open()
    const category = (await v1.categories.toArray())[0]
    await v1.transactions.add({
      id: crypto.randomUUID(),
      name: 'Kopi',
      amount: 25_000,
      type: category.type,
      categoryId: category.id,
      transactionDate: now,
      source: 'manual',
      createdAt: now,
      updatedAt: now,
    })
    v1.close()

    // Versi baru selalu setelah migrasi resmi terakhir, apa pun jumlahnya.
    const next = migrations[migrations.length - 1].version + 1
    const addIndex: SchemaMigration = {
      version: next,
      description: 'Menambah indeks updatedAt pada transactions',
      stores: { transactions: 'id, transactionDate, categoryId, deletedAt, createdAt, updatedAt' },
    }
    const v3 = openTestDatabase({ name, migrations: [...migrations, addIndex] })
    await v3.open()

    expect(v3.verno).toBe(next)
    expect(v3.transactions.schema.idxByName).toHaveProperty('updatedAt')
    expect(await v3.transactions.count()).toBe(1)
    expect((await v3.transactions.toArray())[0]).toMatchObject({ name: 'Kopi', amount: 25_000 })
    expect(await v3.categories.count()).toBe(14)
  })

  it('menolak daftar migrasi yang tidak valid', () => {
    const [first] = migrations

    expect(() => assertValidMigrations([])).toThrow(/tidak boleh kosong/)
    expect(() => assertValidMigrations([first, first])).toThrow(/naik secara ketat/)
    expect(() => assertValidMigrations([{ ...first, version: 0 }])).toThrow(/tidak valid/)
    expect(() => assertValidMigrations([{ ...first, version: 1.5 }])).toThrow(/tidak valid/)
    expect(() => assertValidMigrations(migrations)).not.toThrow()
  })
})
