import type { SchemaMigration } from './types'
import { migration001 } from './v001-initial'
import { migration002 } from './v002-timezone-and-default-category-ids'

export type { SchemaMigration } from './types'

/** Daftar migrasi resmi, urut naik. Tambahkan versi baru di akhir. */
export const migrations: readonly SchemaMigration[] = [migration001, migration002]

/** Memastikan daftar migrasi valid sebelum didaftarkan ke Dexie. */
export function assertValidMigrations(list: readonly SchemaMigration[]): void {
  if (list.length === 0) {
    throw new Error('Daftar migrasi database tidak boleh kosong.')
  }

  let previous = 0
  for (const migration of list) {
    if (!Number.isInteger(migration.version) || migration.version <= 0) {
      throw new Error(`Versi migrasi tidak valid: ${migration.version}.`)
    }
    if (migration.version <= previous) {
      throw new Error(
        `Versi migrasi harus naik secara ketat (ditemukan ${migration.version} setelah ${previous}).`,
      )
    }
    previous = migration.version
  }
}
