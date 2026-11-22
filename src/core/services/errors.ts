/**
 * Error domain Finance. Pesan ditujukan untuk developer/log; lapisan UI yang memetakan
 * ke teks yang ramah pengguna.
 */
export class ValidationError extends Error {
  readonly field: string

  constructor(message: string, field: string) {
    super(message)
    this.name = 'ValidationError'
    this.field = field
  }
}

/**
 * Tanggal transaksi lebih awal dari tanggal mulai pencatatan (PRD 5.2: transaksi sebelum
 * tanggal mulai tidak masuk perhitungan saldo, sehingga tidak boleh dicatat).
 * Turunan `ValidationError` dengan field `transactionDate`.
 */
export class TransactionBeforeOpeningDateError extends ValidationError {
  constructor() {
    super('Tanggal transaksi tidak boleh sebelum tanggal mulai pencatatan.', 'transactionDate')
    this.name = 'TransactionBeforeOpeningDateError'
  }
}

/**
 * Catatan: sengaja TIDAK bernama `NotFoundError`. Dexie memetakan error ber-`name`
 * seperti itu (nama DOMException IndexedDB) menjadi `DexieError`, sehingga error domain
 * yang dilempar di dalam transaksi akan terbungkus dan tidak bisa dikenali pemanggil.
 */
export class RecordNotFoundError extends Error {
  readonly entity: string
  readonly id: string

  constructor(entity: string, id: string, detail?: string) {
    super(detail ?? `${entity} dengan id "${id}" tidak ditemukan.`)
    this.name = 'RecordNotFoundError'
    this.entity = entity
    this.id = id
  }
}

/** Saldo awal belum diatur (first-time setup belum selesai). */
export class FinancialProfileNotSetError extends Error {
  constructor() {
    super('Saldo awal belum diatur. Selesaikan pengaturan saldo awal terlebih dahulu.')
    this.name = 'FinancialProfileNotSetError'
  }
}

/** Perubahan saldo awal yang sudah ada wajib dikonfirmasi (PRD aturan bisnis 14). */
export class ConfirmationRequiredError extends Error {
  constructor(message = 'Perubahan saldo awal memerlukan konfirmasi.') {
    super(message)
    this.name = 'ConfirmationRequiredError'
  }
}
