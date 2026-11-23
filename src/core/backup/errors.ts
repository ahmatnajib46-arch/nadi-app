/**
 * Galat backup. Pesan sengaja generik: tidak pernah memuat Recovery Key, kunci, byte berkas,
 * atau data keuangan, dan tidak membedakan "kunci salah" dari "berkas dimodifikasi".
 */

export type BackupFormatErrorCode =
  | 'too-small'
  | 'too-large'
  | 'bad-magic'
  | 'header-length'
  | 'header-invalid'
  | 'ciphertext-too-short'

/** Berkas bukan backup NADI yang utuh. Dilempar SEBELUM operasi kripto apa pun. */
export class BackupFormatError extends Error {
  readonly code: BackupFormatErrorCode

  constructor(code: BackupFormatErrorCode) {
    super(`Berkas backup tidak valid (${code}).`)
    this.name = 'BackupFormatError'
    this.code = code
  }
}

/** Versi format, enkripsi, atau payload lebih baru atau tidak dikenal: pengguna perlu memperbarui NADI. */
export class UnsupportedBackupVersionError extends Error {
  readonly kind: 'format' | 'encryption' | 'payload'

  constructor(kind: 'format' | 'encryption' | 'payload') {
    super('Versi backup tidak didukung. Perbarui aplikasi NADI.')
    this.name = 'UnsupportedBackupVersionError'
    this.kind = kind
  }
}

/** Dekripsi gagal: Recovery Key salah, atau berkas dimodifikasi. Keduanya tidak dibedakan. */
export class BackupDecryptError extends Error {
  constructor() {
    super('Backup tidak dapat dibuka: Recovery Key salah atau berkas rusak.')
    this.name = 'BackupDecryptError'
  }
}

export type PayloadErrorCode =
  | 'invalid-json'
  | 'invalid-structure'
  | 'invalid-date'
  | 'non-finite-number'
  | 'reserved-key'
  | 'forbidden-table'
  | 'unknown-table'
  | 'manifest-mismatch'
  | 'header-mismatch'
  | 'too-large'
  | 'decompress-failed'
  | 'compression-unavailable'

/** Isi backup tidak valid secara struktur, atau tidak cocok dengan header. */
export class PayloadError extends Error {
  readonly code: PayloadErrorCode

  constructor(code: PayloadErrorCode) {
    super(`Isi backup tidak valid (${code}).`)
    this.name = 'PayloadError'
    this.code = code
  }
}
