import { normalizeTimeZone } from '@/shared/utils/timezone'
import {
  TRANSACTION_SOURCES,
  TRANSACTION_TYPES,
  type TransactionSource,
  type TransactionType,
} from '@/types/finance'

import { ValidationError } from './errors'

/** Nominal transaksi: integer rupiah positif dan safe integer. */
export function assertPositiveAmount(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    throw new ValidationError(`${field} harus berupa bilangan bulat rupiah lebih dari nol.`, field)
  }
  return value
}

/** Saldo awal: integer rupiah >= 0 dan safe integer. */
export function assertNonNegativeAmount(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new ValidationError(
      `${field} harus berupa bilangan bulat rupiah tidak kurang dari nol.`,
      field,
    )
  }
  return value
}

/** Mengembalikan salinan Date yang valid agar tidak ter-alias dengan objek pemanggil. */
export function assertValidDate(value: unknown, field: string): Date {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw new ValidationError(`${field} harus berupa tanggal yang valid.`, field)
  }
  return new Date(value.getTime())
}

export function assertTransactionType(value: unknown): TransactionType {
  if (!TRANSACTION_TYPES.includes(value as TransactionType)) {
    throw new ValidationError('type harus "income" atau "expense".', 'type')
  }
  return value as TransactionType
}

export function assertTransactionSource(value: unknown): TransactionSource {
  if (!TRANSACTION_SOURCES.includes(value as TransactionSource)) {
    throw new ValidationError('source harus "manual" atau "receipt_scan".', 'source')
  }
  return value as TransactionSource
}

/** Teks wajib: string tidak kosong setelah di-trim. */
export function normalizeRequiredText(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new ValidationError(`${field} wajib diisi.`, field)
  }
  return value.trim()
}

/** Teks opsional: kosong/spasi saja dianggap tidak ada (undefined). */
export function normalizeOptionalText(value: unknown, field: string): string | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string') {
    throw new ValidationError(`${field} harus berupa teks.`, field)
  }
  const trimmed = value.trim()
  return trimmed === '' ? undefined : trimmed
}

/** Nama zona waktu IANA yang valid, dinormalkan (mis. `asia/jakarta` → `Asia/Jakarta`). */
export function assertTimeZone(value: unknown, field: string): string {
  try {
    return normalizeTimeZone(value)
  } catch {
    throw new ValidationError(`${field} harus berupa nama zona waktu IANA yang valid.`, field)
  }
}
