/**
 * Menjalankan `work` secara atomik di lapisan data. Diimplementasikan oleh database
 * (`NadiDatabase.runInTransaction`) sehingga service tidak perlu mengenal Dexie.
 */
export type TransactionRunner = <T>(work: () => Promise<T>) => Promise<T>

/** Dependensi yang dapat diganti (terutama untuk pengujian). */
export type ServiceOptions = {
  now?: () => Date
  generateId?: () => string
}
