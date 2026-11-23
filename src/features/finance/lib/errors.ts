import {
  ConfirmationRequiredError,
  FinancialProfileNotSetError,
  NothingToExportError,
  RecordNotFoundError,
  TransactionBeforeOpeningDateError,
  TransactionNotDeletedError,
  TrashExpiredError,
  ValidationError,
} from '@/core/services'

export type FormError = {
  message: string
  /** Nama field form yang bermasalah, jika error terkait satu field. */
  field?: 'name' | 'amount' | 'category' | 'date' | 'time' | 'timezone' | 'notes'
}

const FIELD_MESSAGES: Record<string, FormError> = {
  name: { field: 'name', message: 'Isi nama transaksi.' },
  amount: { field: 'amount', message: 'Nominal harus berupa bilangan bulat rupiah.' },
  categoryId: { field: 'category', message: 'Pilih kategori yang sesuai dengan jenis transaksi.' },
  type: { message: 'Jenis transaksi tidak valid.' },
  transactionDate: { field: 'date', message: 'Tanggal transaksi tidak valid.' },
  date: { field: 'date', message: 'Tanggal tidak valid.' },
  period: { message: 'Periode tidak valid. Periksa tanggal mulai dan akhir.' },
  timezone: { field: 'timezone', message: 'Zona waktu tidak valid.' },
  notes: { field: 'notes', message: 'Catatan tidak valid.' },
}

/** Pesan umum saat penyimpanan gagal tanpa penyebab yang dapat dijelaskan ke pengguna. */
export const GENERIC_SAVE_ERROR =
  'Data belum tersimpan karena terjadi kesalahan. Periksa penyimpanan peramban lalu coba lagi.'

/** Pesan umum saat berkas ekspor gagal dibuat atau disimpan. */
export const GENERIC_EXPORT_ERROR =
  'Berkas belum dapat dibuat atau disimpan karena terjadi kesalahan. Coba lagi.'

/** Pesan umum saat data gagal dimuat. */
export const GENERIC_LOAD_ERROR =
  'Data keuangan tidak dapat dimuat. Pastikan penyimpanan peramban tidak diblokir, lalu coba lagi.'

/**
 * Menerjemahkan error service menjadi pesan yang mudah dipahami pengguna.
 * Error yang tidak dikenali dicatat ke console dan dijawab dengan pesan umum.
 */
export function describeServiceError(error: unknown, fallback = GENERIC_SAVE_ERROR): FormError {
  if (error instanceof TransactionBeforeOpeningDateError) {
    return { field: 'date', message: error.message }
  }
  if (error instanceof ValidationError) {
    return FIELD_MESSAGES[error.field] ?? { message: error.message }
  }
  if (error instanceof FinancialProfileNotSetError) {
    return { message: 'Atur saldo awal terlebih dahulu sebelum mencatat transaksi.' }
  }
  if (
    error instanceof ConfirmationRequiredError ||
    error instanceof NothingToExportError ||
    error instanceof RecordNotFoundError ||
    error instanceof TrashExpiredError ||
    error instanceof TransactionNotDeletedError
  ) {
    return { message: error.message }
  }

  console.error('[Finance] Kesalahan tak terduga:', error)
  return { message: fallback }
}
