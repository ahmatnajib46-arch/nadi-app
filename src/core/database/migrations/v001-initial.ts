import type { SchemaMigration } from './types'

/**
 * Versi 1 — fondasi Finance.
 *
 * Hanya field yang di-query yang diindeks; field lain tersimpan tanpa indeks.
 * - transactions.deletedAt diindeks untuk pembersihan Trash (retensi 30 hari) kelak.
 * - audit_logs memakai indeks gabungan agar riwayat per entitas mudah dibaca.
 */
export const migration001: SchemaMigration = {
  version: 1,
  description: 'Skema awal Finance: transactions, categories, financial_profile, audit_logs',
  stores: {
    transactions: 'id, transactionDate, categoryId, deletedAt, createdAt',
    categories: 'id, type, isActive',
    financial_profile: 'id',
    audit_logs: 'id, [entityType+entityId], createdAt',
  },
}
