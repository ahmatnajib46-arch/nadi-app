import type { SchemaMigration } from './types'

/**
 * Versi 3 — kredensial keamanan (PIN). Tabel baru dan terpisah; data Finance tidak diubah.
 */
export const migration003: SchemaMigration = {
  version: 3,
  description: 'Tabel security_credentials untuk hash PIN dan penghitung percobaan gagal',
  stores: {
    security_credentials: 'id',
  },
}
