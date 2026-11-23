import { describe, expect, it, vi } from 'vitest'

import { importHkdfHandle } from '@/core/platform/crypto/backupCrypto'
import { makeHandle, newBackupId, samplePayload, testKeyBytes } from '@/test/backupFixtures'

import { encryptBackup } from './backupCipher'
import { createBackupFile, openBackupFile } from './backupFile'
import { BackupDecryptError, PayloadError } from './errors'
import { parseEnvelope } from './envelope'

describe('createBackupFile dan openBackupFile', () => {
  it('round-trip penuh: payload (termasuk Date bersarang) identik dan header cocok', async () => {
    const { handle, kid } = await makeHandle()
    const payload = samplePayload()
    const backupId = newBackupId()

    const file = await createBackupFile({ payload, handle, kid, backupId })
    const opened = await openBackupFile(file, handle)

    expect(opened.payload).toEqual(payload)
    expect(opened.header).toMatchObject({
      backupId,
      kid,
      createdAt: '2026-01-15T03:30:00.000Z',
      appVersion: '0.1.0',
      dbSchemaVersion: 3,
      compression: 'gzip',
    })
  })

  it('berkas tidak memuat nama transaksi atau nominal sebagai plaintext', async () => {
    const { handle, kid } = await makeHandle()
    const file = await createBackupFile({
      payload: samplePayload(),
      handle,
      kid,
      backupId: newBackupId(),
    })
    const asText = new TextDecoder('latin1').decode(file)

    for (const secret of ['Kopi', 'Makanan', '25000', 'tanpa gula', 'Asia/Jakarta']) {
      expect(asText).not.toContain(secret)
    }
  })

  it('Recovery Key salah: BackupDecryptError', async () => {
    const { handle, kid } = await makeHandle()
    const file = await createBackupFile({
      payload: samplePayload(),
      handle,
      kid,
      backupId: newBackupId(),
    })

    await expect(
      openBackupFile(file, await importHkdfHandle(testKeyBytes())),
    ).rejects.toBeInstanceOf(BackupDecryptError)
  })

  it('header tidak cocok dengan payload di dalam enkripsi: ditolak', async () => {
    const { handle, kid } = await makeHandle()
    const payload = samplePayload()
    const { bytes } = await (await import('./payload')).packPayload(payload)
    const file = await encryptBackup({
      plaintext: bytes,
      handle,
      kid,
      backupId: newBackupId(),
      createdAt: payload.createdAt,
      appVersion: payload.appVersion,
      dbSchemaVersion: 4,
      compression: 'gzip',
    })

    await expect(openBackupFile(file, handle)).rejects.toMatchObject({ code: 'header-mismatch' })
  })

  it('isi terenkripsi yang memuat tabel terlarang ditolak setelah dekripsi', async () => {
    const { handle, kid } = await makeHandle()
    const payload = samplePayload()
    const json = JSON.parse(
      new TextDecoder().decode((await import('./payload')).serializePayload(payload)),
    )
    json.tables.security_credentials = []
    const file = await encryptBackup({
      plaintext: new TextEncoder().encode(JSON.stringify(json)),
      handle,
      kid,
      backupId: newBackupId(),
      createdAt: payload.createdAt,
      appVersion: payload.appVersion,
      dbSchemaVersion: payload.dbSchemaVersion,
      compression: 'none',
    })

    await expect(openBackupFile(file, handle)).rejects.toMatchObject({ code: 'forbidden-table' })
  })

  it('payload terenkripsi yang bukan JSON ditolak sebagai PayloadError', async () => {
    const { handle, kid } = await makeHandle()
    const payload = samplePayload()
    const file = await encryptBackup({
      plaintext: new TextEncoder().encode('bukan json'),
      handle,
      kid,
      backupId: newBackupId(),
      createdAt: payload.createdAt,
      appVersion: payload.appVersion,
      dbSchemaVersion: payload.dbSchemaVersion,
      compression: 'none',
    })

    await expect(openBackupFile(file, handle)).rejects.toBeInstanceOf(PayloadError)
  })

  it('tanpa dukungan gzip, backup dibuat tidak terkompresi dan tetap dapat dibuka', async () => {
    const { handle, kid } = await makeHandle()
    vi.stubGlobal('CompressionStream', undefined)
    const file = await createBackupFile({
      payload: samplePayload(),
      handle,
      kid,
      backupId: newBackupId(),
    })
    vi.unstubAllGlobals()

    expect(parseEnvelope(file).header.compression).toBe('none')
    expect((await openBackupFile(file, handle)).payload).toEqual(samplePayload())
  })

  it('tidak mencatat apa pun ke console', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => undefined),
    )
    const { handle, kid } = await makeHandle()

    const file = await createBackupFile({
      payload: samplePayload(),
      handle,
      kid,
      backupId: newBackupId(),
    })
    await openBackupFile(file, handle)

    for (const spy of spies) expect(spy).not.toHaveBeenCalled()
  })
})
