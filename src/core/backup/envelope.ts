import { randomBytes } from '@/core/platform/crypto/backupCrypto'

import { BackupFormatError, UnsupportedBackupVersionError } from './errors'

/**
 * Format berkas backup (Tech Spec 9.3):
 *   magic(8) | panjangHeader(u32) | header(JSON UTF-8) | ciphertext
 *
 * Header disimpan sebagai byte UTF-8 dan byte YANG SAMA dipakai sebagai AAD payload; parser
 * tidak pernah membangun ulang header dari objek hasil parse.
 *
 * Nilai yang tidak ditetapkan spesifikasi dan dipilih di sini (menunggu konfirmasi PO):
 * isi `magic`, urutan byte u32 (big-endian), batas ukuran, dan bentuk `kid`.
 */
export const FILE_MAGIC = new TextEncoder().encode('NADIBKUP')
export const FORMAT_VERSION = 1
export const ENCRYPTION_VERSION = 1
export const KDF_NAME = 'HKDF-SHA-256'
export const AEAD_NAME = 'AES-256-GCM'

export const SALT_BYTES = 16
export const IV_BYTES = 12
export const GCM_TAG_BYTES = 16
export const WRAPPED_DEK_BYTES = 32 + GCM_TAG_BYTES

export const MAX_HEADER_BYTES = 8 * 1024
/** Seluruh berkas (magic + panjang header + header + ciphertext); di bawah batas 50 MB Supabase Free. */
export const MAX_FILE_BYTES = 48_000_000
const LENGTH_FIELD_BYTES = 4
const PREFIX_BYTES = FILE_MAGIC.length + LENGTH_FIELD_BYTES

export type Compression = 'gzip' | 'none'

export type BackupHeader = {
  formatVersion: number
  encVersion: number
  backupId: string
  /** ISO 8601 UTC dengan milidetik, mis. `2026-01-15T03:30:00.000Z`. */
  createdAt: string
  kid: string
  appVersion: string
  dbSchemaVersion: number
  compression: Compression
  kdf: { name: string; salt: string; info: string }
  wrap: { alg: string; iv: string; wrappedDek: string }
  payload: { alg: string; iv: string }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const KID = /^[0-9a-f]{16}$/
const APP_VERSION = /^[0-9A-Za-z.+-]{1,32}$/
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/

/** Deretan byte lintas-realm (`instanceof Uint8Array` gagal untuk data dari realm lain). */
export const isBytes = (value: unknown): value is Uint8Array =>
  ArrayBuffer.isView(value) && Object.prototype.toString.call(value) === '[object Uint8Array]'

export const isBackupId = (value: unknown): value is string =>
  typeof value === 'string' && UUID.test(value)
export const isKid = (value: unknown): value is string =>
  typeof value === 'string' && KID.test(value)
export const isAppVersion = (value: unknown): value is string =>
  typeof value === 'string' && APP_VERSION.test(value)
/** Kanonik: tanggal mustahil (30 Februari, jam 24:00) berubah saat dibulatkan-balik, jadi ditolak. */
export const isIsoUtc = (value: unknown): value is string => {
  if (typeof value !== 'string' || !ISO_UTC.test(value)) return false
  const time = Date.parse(value)
  return Number.isFinite(time) && new Date(time).toISOString() === value
}
export const isSchemaVersion = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 10_000

/** Identitas Recovery Key (publik, ada di header): 8 byte acak dalam heksadesimal. */
export const generateKid = (): string =>
  [...randomBytes(8)].map((byte) => byte.toString(16).padStart(2, '0')).join('')

export const kekInfo = (kid: string): string => `nadi-backup-kek-v1|${kid}`
export const wrapAad = (backupId: string, kid: string): Uint8Array =>
  new TextEncoder().encode(`NADI-wrap-v1|${backupId}|${kid}`)

export function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}

/** Base64 kanonik dengan panjang byte hasil yang tepat, atau null. */
function fromBase64(text: unknown, expectedBytes: number): Uint8Array<ArrayBuffer> | null {
  if (typeof text !== 'string' || !BASE64.test(text)) return null
  const binary = atob(text)
  if (binary.length !== expectedBytes) return null
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return toBase64(bytes) === text ? bytes : null
}

export type ParsedEnvelope = {
  header: BackupHeader
  /** Byte header persis seperti tersimpan: AAD payload. */
  headerBytes: Uint8Array<ArrayBuffer>
  ciphertext: Uint8Array<ArrayBuffer>
  salt: Uint8Array<ArrayBuffer>
  wrapIv: Uint8Array<ArrayBuffer>
  wrappedDek: Uint8Array<ArrayBuffer>
  payloadIv: Uint8Array<ArrayBuffer>
}

/** Header dalam urutan kunci tetap, lalu byte UTF-8. */
export function encodeHeader(header: BackupHeader): Uint8Array<ArrayBuffer> {
  const ordered: BackupHeader = {
    formatVersion: header.formatVersion,
    encVersion: header.encVersion,
    backupId: header.backupId,
    createdAt: header.createdAt,
    kid: header.kid,
    appVersion: header.appVersion,
    dbSchemaVersion: header.dbSchemaVersion,
    compression: header.compression,
    kdf: { name: header.kdf.name, salt: header.kdf.salt, info: header.kdf.info },
    wrap: { alg: header.wrap.alg, iv: header.wrap.iv, wrappedDek: header.wrap.wrappedDek },
    payload: { alg: header.payload.alg, iv: header.payload.iv },
  }
  return new TextEncoder().encode(JSON.stringify(ordered))
}

/** Ukuran berkas akhir; satu rumus untuk pre-check enkripsi dan `encodeEnvelope`. */
export const envelopeSize = (headerLength: number, ciphertextLength: number): number =>
  PREFIX_BYTES + headerLength + ciphertextLength

/** Menyusun berkas dari byte header dan ciphertext. */
export function encodeEnvelope(
  headerBytes: Uint8Array,
  ciphertext: Uint8Array,
): Uint8Array<ArrayBuffer> {
  const total = envelopeSize(headerBytes.length, ciphertext.length)
  if (headerBytes.length < 1 || headerBytes.length > MAX_HEADER_BYTES) {
    throw new BackupFormatError('header-length')
  }
  if (total > MAX_FILE_BYTES) throw new BackupFormatError('too-large')

  const file = new Uint8Array(total)
  file.set(FILE_MAGIC, 0)
  new DataView(file.buffer).setUint32(FILE_MAGIC.length, headerBytes.length, false)
  file.set(headerBytes, PREFIX_BYTES)
  file.set(ciphertext, PREFIX_BYTES + headerBytes.length)
  return file
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const hasExactKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const actual = Object.keys(value).sort()
  return actual.length === keys.length && [...keys].sort().every((key, i) => key === actual[i])
}

/**
 * Memvalidasi seluruh struktur, versi, ukuran, dan parameter berkas TANPA kripto apa pun.
 * @throws BackupFormatError berkas rusak, terpotong, atau parameter di luar batas.
 * @throws UnsupportedBackupVersionError versi format atau enkripsi tidak dikenal.
 */
export function parseEnvelope(file: unknown): ParsedEnvelope {
  if (!isBytes(file)) throw new BackupFormatError('too-small')
  if (file.length > MAX_FILE_BYTES) throw new BackupFormatError('too-large')
  if (file.length < PREFIX_BYTES + 1 + GCM_TAG_BYTES) throw new BackupFormatError('too-small')
  if (FILE_MAGIC.some((byte, i) => file[i] !== byte)) throw new BackupFormatError('bad-magic')

  const headerLength = new DataView(file.buffer, file.byteOffset, file.byteLength).getUint32(
    FILE_MAGIC.length,
    false,
  )
  if (headerLength < 1 || headerLength > MAX_HEADER_BYTES)
    throw new BackupFormatError('header-length')
  const ciphertextStart = PREFIX_BYTES + headerLength
  if (ciphertextStart > file.length) throw new BackupFormatError('header-length')
  if (file.length - ciphertextStart < GCM_TAG_BYTES) {
    throw new BackupFormatError('ciphertext-too-short')
  }

  const headerBytes = file.slice(PREFIX_BYTES, ciphertextStart)
  let raw: unknown
  try {
    raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(headerBytes))
  } catch {
    throw new BackupFormatError('header-invalid')
  }

  const invalid = () => new BackupFormatError('header-invalid')
  if (!isRecord(raw)) throw invalid()
  // Versi diperiksa SEBELUM struktur: versi baru boleh membawa field yang tidak kita kenal.
  if (typeof raw.formatVersion !== 'number') throw invalid()
  if (raw.formatVersion !== FORMAT_VERSION) throw new UnsupportedBackupVersionError('format')
  if (typeof raw.encVersion !== 'number') throw invalid()
  if (raw.encVersion !== ENCRYPTION_VERSION) throw new UnsupportedBackupVersionError('encryption')
  if (
    !hasExactKeys(raw, [
      'formatVersion',
      'encVersion',
      'backupId',
      'createdAt',
      'kid',
      'appVersion',
      'dbSchemaVersion',
      'compression',
      'kdf',
      'wrap',
      'payload',
    ])
  )
    throw invalid()

  const { kdf, wrap, payload } = raw
  if (!isBackupId(raw.backupId) || !isKid(raw.kid)) throw invalid()
  if (!isIsoUtc(raw.createdAt) || !isAppVersion(raw.appVersion)) throw invalid()
  if (!isSchemaVersion(raw.dbSchemaVersion)) throw invalid()
  if (raw.compression !== 'gzip' && raw.compression !== 'none') throw invalid()
  if (!isRecord(kdf) || !hasExactKeys(kdf, ['name', 'salt', 'info'])) throw invalid()
  if (!isRecord(wrap) || !hasExactKeys(wrap, ['alg', 'iv', 'wrappedDek'])) throw invalid()
  if (!isRecord(payload) || !hasExactKeys(payload, ['alg', 'iv'])) throw invalid()
  if (kdf.name !== KDF_NAME || wrap.alg !== AEAD_NAME || payload.alg !== AEAD_NAME) throw invalid()
  // Konteks KEK terikat ke `kid` di header: tidak boleh ada info lain.
  if (kdf.info !== kekInfo(raw.kid)) throw invalid()

  const salt = fromBase64(kdf.salt, SALT_BYTES)
  const wrapIv = fromBase64(wrap.iv, IV_BYTES)
  const wrappedDek = fromBase64(wrap.wrappedDek, WRAPPED_DEK_BYTES)
  const payloadIv = fromBase64(payload.iv, IV_BYTES)
  if (!salt || !wrapIv || !wrappedDek || !payloadIv) throw invalid()

  return {
    header: raw as unknown as BackupHeader,
    headerBytes,
    ciphertext: file.slice(ciphertextStart),
    salt,
    wrapIv,
    wrappedDek,
    payloadIv,
  }
}
