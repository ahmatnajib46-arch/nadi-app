import {
  decryptPayload,
  deriveKek,
  encryptPayload,
  generateDek,
  randomBytes,
  unwrapDek,
  wrapDek,
} from '@/core/platform/crypto/backupCrypto'

import { BackupDecryptError, BackupFormatError } from './errors'
import {
  AEAD_NAME,
  encodeEnvelope,
  encodeHeader,
  ENCRYPTION_VERSION,
  envelopeSize,
  FORMAT_VERSION,
  GCM_TAG_BYTES,
  IV_BYTES,
  isAppVersion,
  isBackupId,
  isBytes,
  isIsoUtc,
  isKid,
  isSchemaVersion,
  kekInfo,
  KDF_NAME,
  MAX_FILE_BYTES,
  parseEnvelope,
  SALT_BYTES,
  toBase64,
  wrapAad,
  type BackupHeader,
  type Compression,
} from './envelope'
import type { BackupKey } from './recoveryKey'

export type EncryptBackupInput = {
  /** Byte payload (sudah dikompresi bila `compression` bernilai gzip). */
  plaintext: Uint8Array
  /** Handle HKDF non-extractable dari Recovery Key. Dengan `BackupKey`: `{ ...key, ... }`. */
  handle: CryptoKey
  kid: string
  backupId: string
  createdAt: Date
  appVersion: string
  dbSchemaVersion: number
  compression: Compression
}

function assertHandle(handle: CryptoKey): void {
  const usable =
    handle?.type === 'secret' &&
    handle.algorithm?.name === 'HKDF' &&
    handle.extractable === false &&
    handle.usages.includes('deriveKey')
  if (!usable) throw new TypeError('Handle Recovery Key tidak valid.')
}

/**
 * Hanya kegagalan autentikasi AES-GCM (`OperationError`) berarti "kunci salah atau berkas
 * diubah". `NotSupportedError`, `TypeError`, dan galat lingkungan Web Crypto diteruskan apa
 * adanya agar pemanggil tidak menyalahkan Recovery Key atas masalah peramban.
 */
const isAuthenticationFailure = (error: unknown): boolean =>
  (error as { name?: unknown } | null)?.name === 'OperationError'

/**
 * Membuat berkas backup terenkripsi (envelope encryption, Tech Spec 9.3).
 *
 * KEK dan DEK hanya variabel lokal fungsi ini dan dipakai tepat satu kali. API ini tidak
 * menerima kunci atau IV dari pemanggil: salt dan kedua IV dibuat acak di sini, sehingga nonce
 * tidak dapat terpakai ulang. Melepas referensi (keluar dari cakupan) tidak menjamin material
 * kunci terhapus dari memori; Web Crypto tidak menyediakan penghapusan CryptoKey.
 */
export async function encryptBackup(input: EncryptBackupInput): Promise<Uint8Array<ArrayBuffer>> {
  const { plaintext, handle, kid, backupId, createdAt, appVersion, dbSchemaVersion, compression } =
    input
  assertHandle(handle)
  if (!isBytes(plaintext)) throw new TypeError('Payload harus berupa byte.')
  if (!isKid(kid) || !isBackupId(backupId) || !isAppVersion(appVersion)) {
    throw new TypeError('Metadata backup tidak valid.')
  }
  if (!isSchemaVersion(dbSchemaVersion) || (compression !== 'gzip' && compression !== 'none')) {
    throw new TypeError('Metadata backup tidak valid.')
  }
  // `toISOString()` melempar RangeError untuk Date tidak valid: dicek dulu agar galatnya jelas.
  const createdAtIso =
    createdAt instanceof Date && !Number.isNaN(createdAt.getTime()) ? createdAt.toISOString() : ''
  if (!isIsoUtc(createdAtIso)) throw new TypeError('Waktu backup tidak valid.')

  const salt = randomBytes(SALT_BYTES)
  const wrapIv = randomBytes(IV_BYTES)
  const payloadIv = randomBytes(IV_BYTES)

  const kek = await deriveKek(handle, salt, new TextEncoder().encode(kekInfo(kid)))
  const dek = await generateDek()
  const wrappedDek = await wrapDek(dek, kek, wrapIv, wrapAad(backupId, kid))

  const header: BackupHeader = {
    formatVersion: FORMAT_VERSION,
    encVersion: ENCRYPTION_VERSION,
    backupId,
    createdAt: createdAtIso,
    kid,
    appVersion,
    dbSchemaVersion,
    compression,
    kdf: { name: KDF_NAME, salt: toBase64(salt), info: kekInfo(kid) },
    wrap: { alg: AEAD_NAME, iv: toBase64(wrapIv), wrappedDek: toBase64(wrappedDek) },
    payload: { alg: AEAD_NAME, iv: toBase64(payloadIv) },
  }
  // Byte header yang sama dipakai sebagai AAD payload dan ditulis ke berkas.
  const headerBytes = encodeHeader(header)
  // Ukuran pasti (header sudah diketahui) dicek sebelum enkripsi payload yang mahal; rumus yang
  // sama dengan `encodeEnvelope`, jadi payload yang lolos di sini tidak gagal di sana.
  if (envelopeSize(headerBytes.length, plaintext.length + GCM_TAG_BYTES) > MAX_FILE_BYTES) {
    throw new BackupFormatError('too-large')
  }
  const ciphertext = await encryptPayload(dek, payloadIv, headerBytes, plaintext)
  return encodeEnvelope(headerBytes, ciphertext)
}

/**
 * Membuka berkas backup. Struktur, versi, dan ukuran divalidasi SEBELUM kripto. DEK hasil
 * `unwrapKey` non-extractable dengan usage decrypt saja, dipakai sekali lalu dilepas.
 * `key` boleh berupa `BackupKey`; `kid`-nya harus sama dengan `kid` di header.
 *
 * @throws BackupFormatError berkas rusak atau terpotong.
 * @throws UnsupportedBackupVersionError versi tidak dikenal.
 * @throws BackupDecryptError Recovery Key salah atau berkas dimodifikasi (tidak dibedakan).
 * @throws galat Web Crypto asli (`NotSupportedError`, `TypeError`, `WebCryptoUnavailableError`)
 *   bila masalahnya peramban/lingkungan, bukan kunci.
 */
export async function decryptBackup(
  file: Uint8Array,
  key: CryptoKey | BackupKey,
): Promise<{ header: BackupHeader; plaintext: Uint8Array<ArrayBuffer> }> {
  const bound = typeof key === 'object' && key !== null && 'handle' in key ? key : undefined
  const handle = bound ? bound.handle : (key as CryptoKey)
  assertHandle(handle)
  const envelope = parseEnvelope(file)
  const { header } = envelope
  // Kunci lain (kid publik di header berbeda): pasti bukan kunci backup ini.
  if (bound && bound.kid !== header.kid) throw new BackupDecryptError()

  const kek = await deriveKek(handle, envelope.salt, new TextEncoder().encode(header.kdf.info))
  try {
    const dek = await unwrapDek(
      envelope.wrappedDek,
      kek,
      envelope.wrapIv,
      wrapAad(header.backupId, header.kid),
    )
    const plaintext = await decryptPayload(
      dek,
      envelope.payloadIv,
      envelope.headerBytes,
      envelope.ciphertext,
    )
    return { header, plaintext }
  } catch (error) {
    // Sengaja tidak meneruskan galat asli: tidak ada oracle antara "kunci salah" dan "diubah".
    if (isAuthenticationFailure(error)) throw new BackupDecryptError()
    throw error
  }
}
