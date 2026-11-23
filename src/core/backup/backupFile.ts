import { decryptBackup, encryptBackup } from './backupCipher'
import type { BackupHeader } from './envelope'
import {
  assertPayloadMatchesHeader,
  packPayload,
  unpackPayload,
  type BackupPayload,
} from './payload'
import type { BackupKey } from './recoveryKey'

/**
 * Kontrak T1 tingkat atas: payload ↔ berkas backup terenkripsi. Tidak menyentuh database,
 * storage, jaringan, atau UI; pemanggil (T3/T5) menyediakan `handle`, `kid`, dan `backupId`
 * (atau `...backupKey` dari `createBackupKey`, sehingga handle dan kid tidak tertukar).
 */
export async function createBackupFile(input: {
  payload: BackupPayload
  /** Handle HKDF non-extractable dari Recovery Key. */
  handle: CryptoKey
  kid: string
  backupId: string
}): Promise<Uint8Array<ArrayBuffer>> {
  const { payload, handle, kid, backupId } = input
  const { bytes, compression } = await packPayload(payload)
  return encryptBackup({
    plaintext: bytes,
    handle,
    kid,
    backupId,
    createdAt: payload.createdAt,
    appVersion: payload.appVersion,
    dbSchemaVersion: payload.dbSchemaVersion,
    compression,
  })
}

/** Membuka berkas, mendekompresi, memvalidasi struktur, dan mencocokkan payload dengan header. */
export async function openBackupFile(
  file: Uint8Array,
  key: CryptoKey | BackupKey,
): Promise<{ header: BackupHeader; payload: BackupPayload }> {
  const { header, plaintext } = await decryptBackup(file, key)
  const payload = await unpackPayload(plaintext, header.compression)
  assertPayloadMatchesHeader(header, payload)
  return { header, payload }
}
