import type { AuditLog, Category, FinancialProfile, Transaction } from '@/types/finance'

import { PayloadError, UnsupportedBackupVersionError } from './errors'
import { FORMAT_VERSION, isAppVersion, isIsoUtc, isSchemaVersion } from './envelope'
import type { BackupHeader, Compression } from './envelope'
import { gunzipBytes, gzipBytes, isGzipAvailable } from './gzip'

/**
 * Payload backup (Tech Spec 9.4): hanya empat tabel. `security_credentials`, `backup_metadata`,
 * `backup_keys`, dan `restore_snapshots` tidak pernah ikut dan payload yang memuatnya ditolak.
 */
export const BACKUP_FORMAT_NAME = 'nadi-backup'
export const BACKUP_TABLES = [
  'transactions',
  'categories',
  'financial_profile',
  'audit_logs',
] as const
export type BackupTableName = (typeof BACKUP_TABLES)[number]

/** Batas keluaran setelah dekompresi (perlindungan bom kompresi). Pilihan implementasi, bukan spesifikasi. */
export const MAX_UNCOMPRESSED_BYTES = 32 * 1024 * 1024

const FORBIDDEN_TABLES = [
  'security_credentials',
  'backup_metadata',
  'backup_keys',
  'restore_snapshots',
] as const

export type BackupManifest = {
  counts: Record<BackupTableName, number>
  openingBalance: number
  currentBalance: number
}

export type BackupPayload = {
  format: typeof BACKUP_FORMAT_NAME
  formatVersion: number
  createdAt: Date
  appVersion: string
  dbSchemaVersion: number
  tables: {
    transactions: Transaction[]
    categories: Category[]
    financial_profile: FinancialProfile[]
    audit_logs: AuditLog[]
  }
  manifest: BackupManifest
}

const TAG = '$d'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isDate = (value: unknown): value is Date =>
  Object.prototype.toString.call(value) === '[object Date]'
const hasExactKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const actual = Object.keys(value).sort()
  return actual.length === keys.length && [...keys].sort().every((key, i) => key === actual[i])
}

function validDateFromIso(text: unknown): Date {
  // Kanonik: tanggal mustahil (30 Februari) tidak lolos.
  if (!isIsoUtc(text)) throw new PayloadError('invalid-date')
  return new Date(text)
}

/**
 * Memeriksa struktur payload (bukan isi baris). Dipakai pada objek yang akan diserialisasi
 * maupun hasil parse.
 *
 * shortcut: isi setiap baris (tipe field, nominal, relasi kategori, profil tunggal, log audit
 * orphan) TIDAK divalidasi di sini; aturannya dan pilihan Zod/validator manual masih OPEN
 * (Tech Spec 9.11 butir 7) dan dikerjakan pada validasi restore (T3).
 */
export function validatePayloadStructure(value: unknown): asserts value is BackupPayload {
  const bad = () => new PayloadError('invalid-structure')
  if (!isRecord(value)) throw bad()
  // Versi diperiksa SEBELUM struktur: versi baru boleh membawa field yang tidak kita kenal.
  if (typeof value.formatVersion !== 'number') throw bad()
  if (value.formatVersion !== FORMAT_VERSION) throw new UnsupportedBackupVersionError('payload')
  if (
    !hasExactKeys(value, [
      'format',
      'formatVersion',
      'createdAt',
      'appVersion',
      'dbSchemaVersion',
      'tables',
      'manifest',
    ])
  )
    throw bad()

  if (value.format !== BACKUP_FORMAT_NAME) throw bad()
  if (!isDate(value.createdAt) || Number.isNaN(value.createdAt.getTime())) throw bad()
  if (!isAppVersion(value.appVersion) || !isSchemaVersion(value.dbSchemaVersion)) throw bad()

  const { tables, manifest } = value
  if (!isRecord(tables)) throw bad()
  for (const key of Object.keys(tables)) {
    if ((FORBIDDEN_TABLES as readonly string[]).includes(key))
      throw new PayloadError('forbidden-table')
    if (!(BACKUP_TABLES as readonly string[]).includes(key)) throw new PayloadError('unknown-table')
  }
  if (!hasExactKeys(tables, BACKUP_TABLES)) throw bad()
  if (!BACKUP_TABLES.every((name) => Array.isArray(tables[name]))) throw bad()

  if (
    !isRecord(manifest) ||
    !hasExactKeys(manifest, ['counts', 'openingBalance', 'currentBalance'])
  )
    throw bad()
  if (
    !Number.isSafeInteger(manifest.openingBalance) ||
    !Number.isSafeInteger(manifest.currentBalance)
  )
    throw bad()
  const { counts } = manifest
  if (!isRecord(counts) || !hasExactKeys(counts, BACKUP_TABLES)) throw bad()
  for (const name of BACKUP_TABLES) {
    if (counts[name] !== (tables[name] as unknown[]).length)
      throw new PayloadError('manifest-mismatch')
  }
}

/**
 * JSON dengan penanda tipe untuk `Date` (`{"$d":"ISO"}`): riwayat audit memuat `Date` bersarang
 * pada `before`/`after`, dan JSON biasa mengubahnya menjadi string. Penggantinya memakai
 * `this[key]` karena `Date.toJSON` sudah berjalan sebelum nilai sampai ke argumen `value`.
 * Objek data yang memakai kunci `$d` ditolak agar tidak pernah terbaca sebagai `Date`.
 */
export function serializePayload(payload: BackupPayload): Uint8Array<ArrayBuffer> {
  validatePayloadStructure(payload)
  const json = JSON.stringify(
    payload,
    function (this: Record<string, unknown>, key, value: unknown) {
      const raw = this[key]
      if (isDate(raw)) {
        const iso = Number.isNaN(raw.getTime()) ? '' : raw.toISOString()
        if (!isIsoUtc(iso)) throw new PayloadError('invalid-date')
        return { [TAG]: iso }
      }
      // JSON.stringify mengubah NaN/Infinity menjadi null tanpa suara: tolak.
      if (typeof value === 'number' && !Number.isFinite(value)) {
        throw new PayloadError('non-finite-number')
      }
      if (isRecord(value) && Object.hasOwn(value, TAG)) throw new PayloadError('reserved-key')
      return value
    },
  )
  return new TextEncoder().encode(json)
}

/** Kebalikan `serializePayload` dengan validasi struktur. Byte tidak valid UTF-8 ditolak. */
export function parsePayload(bytes: Uint8Array): BackupPayload {
  let parsed: unknown
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    parsed = JSON.parse(text, (_key, value: unknown) =>
      isRecord(value) && hasExactKeys(value, [TAG]) ? validDateFromIso(value[TAG]) : value,
    )
  } catch (error) {
    if (error instanceof PayloadError) throw error
    throw new PayloadError('invalid-json')
  }
  validatePayloadStructure(parsed)
  return parsed
}

/** Payload dan header (terautentikasi lewat AAD) harus menyatakan hal yang sama. */
export function assertPayloadMatchesHeader(header: BackupHeader, payload: BackupPayload): void {
  const same =
    header.formatVersion === payload.formatVersion &&
    header.dbSchemaVersion === payload.dbSchemaVersion &&
    header.appVersion === payload.appVersion &&
    isIsoUtc(header.createdAt) &&
    header.createdAt === payload.createdAt.toISOString()
  if (!same) throw new PayloadError('header-mismatch')
}

/** Serialisasi lalu gzip bila tersedia (`CompressionStream`); jika tidak, byte apa adanya. */
export async function packPayload(
  payload: BackupPayload,
): Promise<{ bytes: Uint8Array<ArrayBuffer>; compression: Compression }> {
  const raw = serializePayload(payload)
  if (raw.length > MAX_UNCOMPRESSED_BYTES) throw new PayloadError('too-large')
  if (!isGzipAvailable()) return { bytes: raw, compression: 'none' }
  return { bytes: await gzipBytes(raw, MAX_UNCOMPRESSED_BYTES), compression: 'gzip' }
}

export async function unpackPayload(
  bytes: Uint8Array,
  compression: Compression,
): Promise<BackupPayload> {
  if (compression === 'none') {
    if (bytes.length > MAX_UNCOMPRESSED_BYTES) throw new PayloadError('too-large')
    return parsePayload(bytes)
  }
  return parsePayload(await gunzipBytes(bytes, MAX_UNCOMPRESSED_BYTES))
}
