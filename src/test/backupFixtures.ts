import { createRecoveryKeyHandle, generateRecoveryKeyBytes } from '@/core/backup/recoveryKey'
import type { BackupPayload } from '@/core/backup/payload'
import { generateKid } from '@/core/backup/envelope'

/** Kunci uji deterministik. BUKAN rahasia: hanya untuk vektor uji dan perbandingan. */
export const testKeyBytes = (): Uint8Array<ArrayBuffer> =>
  Uint8Array.from({ length: 32 }, (_, i) => (i * 37 + 11) % 256)

/** Handle dari Recovery Key acak baru (dibuat saat tes berjalan, tidak ada di source). */
export async function makeHandle(): Promise<{ handle: CryptoKey; kid: string }> {
  const key = generateRecoveryKeyBytes()
  const handle = await createRecoveryKeyHandle(key)
  key.fill(0)
  return { handle, kid: generateKid() }
}

export const newBackupId = (): string => crypto.randomUUID()

const at = (iso: string) => new Date(iso)

/** Payload kecil yang memuat `Date` bersarang dan `null` pada log audit. */
export function samplePayload(overrides: Partial<BackupPayload> = {}): BackupPayload {
  const created = at('2026-01-15T03:30:00.000Z')
  return {
    format: 'nadi-backup',
    formatVersion: 1,
    createdAt: created,
    appVersion: '0.1.0',
    dbSchemaVersion: 3,
    tables: {
      transactions: [
        {
          id: 't1',
          name: 'Kopi',
          amount: 25_000,
          type: 'expense',
          categoryId: 'c1',
          transactionDate: at('2026-01-12T02:00:00.000Z'),
          notes: 'tanpa gula',
          source: 'manual',
          createdAt: created,
          updatedAt: created,
        },
        {
          id: 't2',
          name: 'Dihapus',
          amount: 1_000,
          type: 'expense',
          categoryId: 'c1',
          transactionDate: at('2026-01-13T02:00:00.000Z'),
          source: 'manual',
          createdAt: created,
          updatedAt: created,
          deletedAt: at('2026-01-14T02:00:00.000Z'),
        },
      ],
      categories: [
        {
          id: 'c1',
          name: 'Makanan',
          type: 'expense',
          icon: 'utensils',
          isDefault: true,
          isActive: true,
          createdAt: created,
          updatedAt: created,
        },
      ],
      financial_profile: [
        {
          id: 'main',
          openingBalance: 1_000_000,
          openingBalanceDate: at('2025-12-31T17:00:00.000Z'),
          timezone: 'Asia/Jakarta',
          currency: 'IDR',
          createdAt: created,
          updatedAt: created,
        },
      ],
      audit_logs: [
        {
          id: 'a1',
          entityType: 'transaction',
          entityId: 't1',
          action: 'transaction_updated',
          before: { transactionDate: at('2026-01-11T02:00:00.000Z'), notes: null },
          after: { transactionDate: at('2026-01-12T02:00:00.000Z'), notes: 'tanpa gula' },
          createdAt: created,
        },
        {
          id: 'a2',
          entityType: 'transaction',
          entityId: 't2',
          action: 'transaction_restored',
          before: { deletedAt: at('2026-01-14T02:00:00.000Z') },
          after: { deletedAt: null },
          createdAt: created,
        },
      ],
    },
    manifest: {
      counts: { transactions: 2, categories: 1, financial_profile: 1, audit_logs: 2 },
      openingBalance: 1_000_000,
      currentBalance: 975_000,
    },
    ...overrides,
  }
}

/** Byte acak tidak terkompresi, melewati batas 65.536 byte per panggilan `getRandomValues`. */
export function randomPlaintext(length: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(length)
  for (let offset = 0; offset < length; offset += 65_536) {
    crypto.getRandomValues(out.subarray(offset, Math.min(offset + 65_536, length)))
  }
  return out
}

export const bytesEqual = (a: Uint8Array, b: Uint8Array): boolean =>
  a.length === b.length && a.every((byte, i) => byte === b[i])
