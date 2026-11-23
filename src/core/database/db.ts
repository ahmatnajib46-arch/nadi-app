import Dexie, { type DexieOptions, type EntityTable } from 'dexie'

import type { AuditLog, Category, FinancialProfile, Transaction } from '@/types/finance'
import type { PinCredential } from '@/types/security'

import { createDefaultCategories } from './defaultCategories'
import { assertValidMigrations, migrations, type SchemaMigration } from './migrations'
import { DATABASE_NAME } from './schema'

/**
 * Database lokal NADI (IndexedDB via Dexie) — sumber data utama (local-first).
 *
 * Hanya lapisan repository (`@/core/repositories`) yang boleh memakai tabel ini secara
 * langsung. UI dan service tidak boleh mengakses Dexie.
 */
export class NadiDatabase extends Dexie {
  // `declare` mencegah class field menimpa properti tabel yang dibuat Dexie.
  declare transactions: EntityTable<Transaction, 'id'>
  declare categories: EntityTable<Category, 'id'>
  declare financial_profile: EntityTable<FinancialProfile, 'id'>
  declare audit_logs: EntityTable<AuditLog, 'id'>
  declare security_credentials: EntityTable<PinCredential, 'id'>

  constructor(
    name: string = DATABASE_NAME,
    schemaMigrations: readonly SchemaMigration[] = migrations,
    options?: DexieOptions,
  ) {
    super(name, options)
    assertValidMigrations(schemaMigrations)

    for (const migration of schemaMigrations) {
      const version = this.version(migration.version).stores(migration.stores)
      if (migration.upgrade) version.upgrade(migration.upgrade)
    }

    // Hanya berjalan saat database pertama kali dibuat.
    this.on('populate', (transaction) => {
      return transaction.table('categories').bulkAdd(createDefaultCategories())
    })
  }

  /**
   * Menjalankan `work` dalam satu transaksi database atomik (semua berhasil atau
   * seluruhnya dibatalkan). Operasi repository yang dipanggil di dalam `work` otomatis
   * bergabung ke transaksi ini.
   */
  runInTransaction<T>(work: () => Promise<T>): Promise<T> {
    return this.transaction(
      'rw',
      [
        this.transactions,
        this.categories,
        this.financial_profile,
        this.audit_logs,
        this.security_credentials,
      ],
      work,
    )
  }
}

export type CreateDatabaseOptions = {
  name?: string
  migrations?: readonly SchemaMigration[]
  /** Untuk pengujian (mis. fake-indexeddb). */
  dexie?: DexieOptions
}

export function createDatabase(options: CreateDatabaseOptions = {}): NadiDatabase {
  return new NadiDatabase(options.name, options.migrations, options.dexie)
}

let sharedDatabase: NadiDatabase | undefined

/** Instance bersama untuk aplikasi (dibuat saat pertama kali dibutuhkan). */
export function getDatabase(): NadiDatabase {
  sharedDatabase ??= createDatabase()
  return sharedDatabase
}
