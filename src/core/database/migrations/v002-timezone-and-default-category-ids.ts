import { getDeviceTimeZone } from '@/shared/utils/timezone'

import { DEFAULT_CATEGORY_SEEDS } from '../defaultCategories'
import type { SchemaMigration } from './types'

type AuditChanges = { categoryId?: unknown } | undefined

/**
 * Versi 2 — dua penyesuaian data pada database versi 1 yang sudah ada. Skema (indeks)
 * tidak berubah; tidak ada tabel atau data yang dihapus.
 *
 * 1. `financial_profile.timezone` ditambahkan. Profil lama tidak menyimpan zona waktu;
 *    nilai awalnya diisi zona waktu perangkat saat upgrade (satu-satunya petunjuk yang
 *    tersedia, karena tanggal mulai lama dinormalkan memakai zona waktu perangkat).
 *    `openingBalanceDate` TIDAK diubah.
 * 2. Kategori bawaan yang dulu ber-ID acak diubah ke ID tetap. Semua rujukan (transaksi dan
 *    riwayat audit) diarahkan ke ID baru SEBELUM kategori lama dihapus, sehingga tidak ada
 *    rujukan yang menggantung.
 *
 * Seluruh `upgrade` berjalan dalam satu transaksi versionchange IndexedDB: jika melempar
 * error, semua perubahan dibatalkan dan database tetap pada versi 1.
 */
export const migration002: SchemaMigration = {
  version: 2,
  description: 'Menambah timezone pada financial_profile dan menetapkan ID kategori bawaan',
  // Skema tidak berubah; dideklarasikan ulang agar versi ini eksplisit.
  stores: { financial_profile: 'id' },
  async upgrade(transaction) {
    const profiles = transaction.table('financial_profile')
    const categories = transaction.table('categories')
    const transactions = transaction.table('transactions')
    const auditLogs = transaction.table('audit_logs')

    // 1. Zona waktu pada profil yang sudah ada.
    const deviceTimeZone = getDeviceTimeZone()
    await profiles.toCollection().modify((profile: { timezone?: string }) => {
      if (!profile.timezone) profile.timezone = deviceTimeZone
    })

    // 2. ID kategori bawaan yang tetap.
    const remapped = new Map<string, string>()
    for (const seed of DEFAULT_CATEGORY_SEEDS) {
      const legacyRows = await categories
        .filter(
          (row: { id: string; isDefault: boolean; name: string; type: string }) =>
            row.isDefault && row.name === seed.name && row.type === seed.type && row.id !== seed.id,
        )
        .toArray()

      for (const legacy of legacyRows) {
        const alreadyHasTarget = (await categories.get(seed.id)) !== undefined
        if (!alreadyHasTarget) {
          await categories.add({ ...legacy, id: seed.id })
        }
        remapped.set(legacy.id, seed.id)
      }
    }

    if (remapped.size === 0) return

    for (const [legacyId, newId] of remapped) {
      await transactions.where('categoryId').equals(legacyId).modify({ categoryId: newId })
    }

    await auditLogs
      .filter((log: { before?: AuditChanges; after?: AuditChanges }) =>
        [log.before?.categoryId, log.after?.categoryId].some(
          (id) => typeof id === 'string' && remapped.has(id),
        ),
      )
      .modify((log: { before?: AuditChanges; after?: AuditChanges }) => {
        for (const changes of [log.before, log.after]) {
          const id = changes?.categoryId
          if (changes && typeof id === 'string' && remapped.has(id)) {
            changes.categoryId = remapped.get(id)
          }
        }
      })

    // Kategori lama dihapus terakhir, setelah tidak ada lagi yang merujuknya.
    for (const legacyId of remapped.keys()) {
      await categories.delete(legacyId)
    }
  },
}
