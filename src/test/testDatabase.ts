import { IDBKeyRange, indexedDB } from 'fake-indexeddb'

import { createDatabase, type CreateDatabaseOptions, type NadiDatabase } from '@/core/database/db'
import { createFinanceServices, type FinanceServices } from '@/core/services'
import { getDeviceTimeZone } from '@/shared/utils/timezone'
import type { Category, FinancialProfile, TransactionType } from '@/types/finance'

const openedDatabases: NadiDatabase[] = []

/**
 * Database uji berbasis fake-indexeddb dengan nama unik (tanpa polusi global dan tanpa
 * saling memengaruhi antar-test). Panggil `closeTestDatabases()` di `afterEach`.
 */
export function openTestDatabase(options: CreateDatabaseOptions = {}): NadiDatabase {
  const db = createDatabase({
    ...options,
    name: options.name ?? `NadiTest-${crypto.randomUUID()}`,
    dexie: { indexedDB, IDBKeyRange, ...options.dexie },
  })
  openedDatabases.push(db)
  return db
}

export async function closeTestDatabases(): Promise<void> {
  await Promise.all(openedDatabases.splice(0).map((db) => db.delete()))
}

export type FinanceTestContext = {
  db: NadiDatabase
  services: FinanceServices
  /** Mengatur waktu "sekarang" yang dipakai service. */
  setNow: (date: Date) => void
}

/** Database + service dengan jam yang dapat dikendalikan. */
export function createFinanceTestContext(
  startAt: Date = new Date(2026, 0, 15, 10, 0, 0),
): FinanceTestContext {
  let current = new Date(startAt)
  const db = openTestDatabase()
  const services = createFinanceServices(db, { now: () => new Date(current) })

  return {
    db,
    services,
    setNow: (date) => {
      current = new Date(date)
    },
  }
}

/**
 * Menulis profil keuangan langsung ke tabel (tanpa service, sehingga tanpa catatan audit).
 * Untuk menyiapkan prasyarat test, mis. transaksi yang membutuhkan profil.
 */
export async function seedFinancialProfile(
  db: NadiDatabase,
  overrides: Partial<FinancialProfile> = {},
): Promise<FinancialProfile> {
  const profile: FinancialProfile = {
    id: 'main',
    openingBalance: 0,
    openingBalanceDate: new Date(2026, 0, 1),
    timezone: getDeviceTimeZone(),
    currency: 'IDR',
    createdAt: new Date(2026, 0, 1),
    updatedAt: new Date(2026, 0, 1),
    ...overrides,
  }
  await db.financial_profile.put(profile)
  return profile
}

/** Mengambil kategori bawaan hasil seed berdasarkan nama dan tipe. */
export async function findCategory(
  db: NadiDatabase,
  name: string,
  type: TransactionType,
): Promise<Category> {
  const category = await db.categories
    .filter((row) => row.name === name && row.type === type)
    .first()
  if (!category) throw new Error(`Kategori uji tidak ditemukan: ${name} (${type})`)
  return category
}
