import type { Transaction as DexieTransaction } from 'dexie'

/**
 * Satu langkah migrasi skema Dexie.
 *
 * Aturan:
 * - `version` harus bilangan bulat positif dan naik secara ketat.
 * - `stores` hanya memuat tabel yang berubah (Dexie menggabungkan dengan versi sebelumnya).
 * - JANGAN menghapus tabel (nilai `null`) atau data lama. Jika perlu mengubah bentuk data,
 *   lakukan di `upgrade` tanpa menghilangkan informasi, dan siapkan export sebelum
 *   perubahan berisiko (Blueprint 4.5).
 * - Migrasi yang sudah dirilis tidak boleh diubah; tambahkan versi baru.
 */
export type SchemaMigration = {
  version: number
  description: string
  stores: Record<string, string>
  upgrade?: (transaction: DexieTransaction) => Promise<void> | void
}
