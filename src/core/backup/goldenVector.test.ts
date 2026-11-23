import { describe, expect, it, vi } from 'vitest'

import { bytesEqual } from '@/test/backupFixtures'
import {
  GOLDEN_BACKUP_ID,
  GOLDEN_CREATED_AT,
  GOLDEN_DEK,
  GOLDEN_HEADER_JSON,
  GOLDEN_KID,
  GOLDEN_PAYLOAD_IV,
  GOLDEN_PAYLOAD_JSON,
  GOLDEN_RECOVERY_KEY_TEXT,
  GOLDEN_SALT,
  GOLDEN_WRAP_IV,
  goldenBackupFile,
} from '@/test/goldenBackup'

import { decryptBackup, encryptBackup } from './backupCipher'
import { openBackupFile } from './backupFile'
import { createBackupKey, formatRecoveryKey, parseRecoveryKey } from './recoveryKey'

/**
 * Kompatibilitas format v1. Bagian pertama TIDAK memakai kode produksi sama sekali: hanya
 * `crypto.subtle` dan literal dari Tech Spec 9.3. Bagian kedua membuktikan implementasi produksi
 * membuka fixture itu dan menghasilkan byte yang sama persis (bukan sekadar round-trip).
 */
const enc = (text: string) => new TextEncoder().encode(text)
const b64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
/** Kunci uji = rumus literal, bukan `testKeyBytes()`. */
const recoveryKeyBytes = () => Uint8Array.from({ length: 32 }, (_, i) => (i * 37 + 11) % 256)

const header = JSON.parse(GOLDEN_HEADER_JSON) as {
  kdf: { salt: string; info: string }
  wrap: { iv: string; wrappedDek: string }
  payload: { iv: string }
}

async function independentKek(info = 'nadi-backup-kek-v1|0123456789abcdef', salt = GOLDEN_SALT) {
  const hkdf = await crypto.subtle.importKey('raw', recoveryKeyBytes(), 'HKDF', false, [
    'deriveKey',
  ])
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt, info: enc(info) },
    hkdf,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt'],
  )
}

describe('golden vector: verifikasi independen (literal spesifikasi, tanpa kode produksi)', () => {
  it('tata letak berkas: magic ASCII, panjang header u32 big-endian, header JSON, ciphertext + tag 16 byte', () => {
    const file = goldenBackupFile()
    const headerBytes = enc(GOLDEN_HEADER_JSON)
    const view = new DataView(file.buffer)

    expect(new TextDecoder().decode(file.subarray(0, 8))).toBe('NADIBKUP')
    expect(view.getUint32(8, false)).toBe(headerBytes.length)
    expect(bytesEqual(file.subarray(12, 12 + headerBytes.length), headerBytes)).toBe(true)
    expect(file.length).toBe(12 + headerBytes.length + enc(GOLDEN_PAYLOAD_JSON).length + 16)
  })

  it('header: urutan kunci, nama algoritma, dan parameter tepat seperti spesifikasi', () => {
    expect(Object.keys(JSON.parse(GOLDEN_HEADER_JSON))).toEqual([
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
    expect(GOLDEN_HEADER_JSON).toContain('"kdf":{"name":"HKDF-SHA-256"')
    expect(GOLDEN_HEADER_JSON).toContain('"wrap":{"alg":"AES-256-GCM"')
    expect(GOLDEN_HEADER_JSON).toContain('"payload":{"alg":"AES-256-GCM"')
    expect(header.kdf.info).toBe('nadi-backup-kek-v1|0123456789abcdef')
    expect(bytesEqual(b64(header.kdf.salt), GOLDEN_SALT)).toBe(true)
    expect(bytesEqual(b64(header.wrap.iv), GOLDEN_WRAP_IV)).toBe(true)
    expect(bytesEqual(b64(header.payload.iv), GOLDEN_PAYLOAD_IV)).toBe(true)
  })

  it('HKDF-SHA-256 (info "nadi-backup-kek-v1|kid") + AAD "NADI-wrap-v1|backupId|kid" membuka DEK', async () => {
    const kek = await independentKek()

    const dek = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: GOLDEN_WRAP_IV,
        additionalData: enc(`NADI-wrap-v1|${GOLDEN_BACKUP_ID}|${GOLDEN_KID}`),
        tagLength: 128,
      },
      kek,
      b64(header.wrap.wrappedDek),
    )

    expect(bytesEqual(new Uint8Array(dek), GOLDEN_DEK)).toBe(true)
  })

  it('byte header persis sebagai AAD membuka payload; AAD lain (spasi, kosong) gagal', async () => {
    const file = goldenBackupFile()
    const headerBytes = enc(GOLDEN_HEADER_JSON)
    const ciphertext = file.subarray(12 + headerBytes.length)
    const dek = await crypto.subtle.importKey('raw', GOLDEN_DEK, 'AES-GCM', false, ['decrypt'])
    const open = (aad: Uint8Array<ArrayBuffer>) =>
      crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: GOLDEN_PAYLOAD_IV, additionalData: aad, tagLength: 128 },
        dek,
        ciphertext,
      )

    expect(new TextDecoder().decode(await open(headerBytes))).toBe(GOLDEN_PAYLOAD_JSON)
    await expect(open(enc(`${GOLDEN_HEADER_JSON} `))).rejects.toThrow()
    await expect(open(enc(GOLDEN_HEADER_JSON.replace('"kid"', ' "kid"')))).rejects.toThrow()
    await expect(open(new Uint8Array(0))).rejects.toThrow()
  })

  it('parameter lain tidak membuka DEK: info, salt, dan AAD pembungkus terikat', async () => {
    const wrapped = b64(header.wrap.wrappedDek)
    const unwrap = (kek: CryptoKey, aad: string) =>
      crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: GOLDEN_WRAP_IV, additionalData: enc(aad), tagLength: 128 },
        kek,
        wrapped,
      )
    const good = `NADI-wrap-v1|${GOLDEN_BACKUP_ID}|${GOLDEN_KID}`

    await expect(
      unwrap(await independentKek('nadi-backup-kek-v2|0123456789abcdef'), good),
    ).rejects.toThrow()
    await expect(
      unwrap(await independentKek(undefined, new Uint8Array(16)), good),
    ).rejects.toThrow()
    await expect(
      unwrap(await independentKek(), good.replace('wrap-v1', 'wrap-v2')),
    ).rejects.toThrow()
    await expect(unwrap(await independentKek(), `${good}x`)).rejects.toThrow()
  })
})

describe('golden vector: implementasi produksi', () => {
  it('Recovery Key uji: bentuk tampilan dan pembacaannya cocok dengan literal', async () => {
    expect(await formatRecoveryKey(recoveryKeyBytes())).toBe(GOLDEN_RECOVERY_KEY_TEXT)
    const parsed = await parseRecoveryKey(GOLDEN_RECOVERY_KEY_TEXT)

    expect(parsed.ok && bytesEqual(parsed.key, recoveryKeyBytes())).toBe(true)
  })

  it('membuka fixture: decryptBackup dan openBackupFile', async () => {
    const parsed = await parseRecoveryKey(GOLDEN_RECOVERY_KEY_TEXT)
    if (!parsed.ok) throw new Error('Recovery Key uji tidak valid')
    const key = await createBackupKey(parsed.key, GOLDEN_KID)

    const raw = await decryptBackup(goldenBackupFile(), key)
    const opened = await openBackupFile(goldenBackupFile(), key)

    expect(new TextDecoder().decode(raw.plaintext)).toBe(GOLDEN_PAYLOAD_JSON)
    expect(raw.header).toEqual(JSON.parse(GOLDEN_HEADER_JSON))
    expect(opened.payload.createdAt.toISOString()).toBe(GOLDEN_CREATED_AT)
    expect(opened.payload.tables.transactions[0]).toMatchObject({
      name: 'Kopi susu ☕',
      amount: 25_000,
    })
    expect(opened.payload.tables.transactions[0].transactionDate).toBeInstanceOf(Date)
  })

  it('menghasilkan fixture byte demi byte bila acak dan DEK dikunci ke nilai uji', async () => {
    const queue = [GOLDEN_SALT, GOLDEN_WRAP_IV, GOLDEN_PAYLOAD_IV]
    vi.spyOn(crypto, 'getRandomValues').mockImplementation(((array: Uint8Array) => {
      const next = queue.shift()
      if (!next || next.length !== array.length) throw new Error('urutan acak berubah')
      array.set(next)
      return array
    }) as typeof crypto.getRandomValues)
    const realImport = crypto.subtle.importKey.bind(crypto.subtle)
    vi.spyOn(crypto.subtle, 'generateKey').mockImplementation((async () =>
      realImport('raw', GOLDEN_DEK, 'AES-GCM', true, ['encrypt'])) as never)
    const key = await createBackupKey(recoveryKeyBytes(), GOLDEN_KID)

    const file = await encryptBackup({
      ...key,
      plaintext: enc(GOLDEN_PAYLOAD_JSON),
      backupId: GOLDEN_BACKUP_ID,
      createdAt: new Date(GOLDEN_CREATED_AT),
      appVersion: '0.1.0',
      dbSchemaVersion: 3,
      compression: 'none',
    })

    expect(queue).toHaveLength(0)
    expect(bytesEqual(file, goldenBackupFile())).toBe(true)
  })
})
