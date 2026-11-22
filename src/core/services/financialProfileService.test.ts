import { afterEach, describe, expect, it, vi } from 'vitest'

import { AuditLogRepository } from '@/core/repositories/auditLogRepository'
import { FinancialProfileRepository } from '@/core/repositories/financialProfileRepository'
import { closeTestDatabases, createFinanceTestContext, openTestDatabase } from '@/test/testDatabase'

import { getDeviceTimeZone } from '@/shared/utils/timezone'

import { ConfirmationRequiredError, ValidationError } from './errors'
import { FinancialProfileService } from './financialProfileService'

afterEach(async () => {
  await closeTestDatabases()
})

const openingDate = new Date(2026, 0, 10, 15, 30)

describe('Saldo awal (financial_profile)', () => {
  it('belum ada profil sebelum saldo awal diatur', async () => {
    const { services } = createFinanceTestContext()

    expect(await services.profile.getProfile()).toBeUndefined()
  })

  it('membuat profil, menormalkan tanggal ke awal hari, dan mencatat audit', async () => {
    const { db, services } = createFinanceTestContext(new Date(2026, 0, 15, 10))

    const profile = await services.profile.saveOpeningBalance({
      amount: 1_500_000,
      date: openingDate,
    })

    expect(profile).toMatchObject({ id: 'main', openingBalance: 1_500_000, currency: 'IDR' })
    expect(profile.openingBalanceDate).toEqual(new Date(2026, 0, 10))
    expect(await services.profile.getProfile()).toEqual(profile)

    const logs = await db.audit_logs.toArray()
    expect(logs).toHaveLength(1)
    expect(logs[0]).toMatchObject({
      entityType: 'financial_profile',
      entityId: 'main',
      action: 'opening_balance_set',
      after: { openingBalance: 1_500_000, openingBalanceDate: new Date(2026, 0, 10) },
    })
  })

  it('saldo awal bukan transaksi pemasukan', async () => {
    const { db, services } = createFinanceTestContext()

    await services.profile.saveOpeningBalance({ amount: 2_000_000, date: openingDate })

    expect(await db.transactions.count()).toBe(0)
  })

  it('mengizinkan saldo awal nol', async () => {
    const { services } = createFinanceTestContext()

    const profile = await services.profile.saveOpeningBalance({ amount: 0, date: openingDate })

    expect(profile.openingBalance).toBe(0)
  })

  it.each([
    ['negatif', -1],
    ['desimal', 1.5],
    ['NaN', Number.NaN],
    ['tak hingga', Number.POSITIVE_INFINITY],
    ['melebihi safe integer', Number.MAX_SAFE_INTEGER + 1],
    ['bukan angka', '1000' as unknown as number],
  ])('menolak nominal saldo awal %s', async (_label, amount) => {
    const { services } = createFinanceTestContext()

    await expect(
      services.profile.saveOpeningBalance({ amount, date: openingDate }),
    ).rejects.toBeInstanceOf(ValidationError)
    expect(await services.profile.getProfile()).toBeUndefined()
  })

  it('menolak tanggal mulai yang tidak valid', async () => {
    const { services } = createFinanceTestContext()

    await expect(
      services.profile.saveOpeningBalance({ amount: 1000, date: new Date('bukan tanggal') }),
    ).rejects.toBeInstanceOf(ValidationError)
  })

  it('perubahan saldo awal yang sudah ada wajib dikonfirmasi', async () => {
    const { db, services } = createFinanceTestContext()
    await services.profile.saveOpeningBalance({ amount: 1_000_000, date: openingDate })

    await expect(
      services.profile.saveOpeningBalance({ amount: 2_000_000, date: openingDate }),
    ).rejects.toBeInstanceOf(ConfirmationRequiredError)

    expect((await services.profile.getProfile())?.openingBalance).toBe(1_000_000)
    expect(await db.audit_logs.count()).toBe(1)
  })

  it('perubahan terkonfirmasi memperbarui profil dan mencatat nilai sebelum dan sesudah', async () => {
    const { db, services, setNow } = createFinanceTestContext(new Date(2026, 0, 15, 10))
    const created = await services.profile.saveOpeningBalance({
      amount: 1_000_000,
      date: openingDate,
    })

    setNow(new Date(2026, 0, 16, 9))
    const updated = await services.profile.saveOpeningBalance({
      amount: 2_500_000,
      date: new Date(2026, 0, 12),
      confirmChange: true,
    })

    expect(updated.openingBalance).toBe(2_500_000)
    expect(updated.openingBalanceDate).toEqual(new Date(2026, 0, 12))
    expect(updated.createdAt).toEqual(created.createdAt)
    expect(updated.updatedAt).toEqual(new Date(2026, 0, 16, 9))
    expect(await db.financial_profile.count()).toBe(1)

    const logs = await db.audit_logs.orderBy('createdAt').toArray()
    expect(logs.map((log) => log.action)).toEqual([
      'opening_balance_set',
      'opening_balance_changed',
    ])
    expect(logs[1]).toMatchObject({
      before: { openingBalance: 1_000_000, openingBalanceDate: new Date(2026, 0, 10) },
      after: { openingBalance: 2_500_000, openingBalanceDate: new Date(2026, 0, 12) },
    })
  })

  it('tidak mengubah apa pun dan tidak mencatat audit jika nilainya sama', async () => {
    const { db, services } = createFinanceTestContext()
    const first = await services.profile.saveOpeningBalance({
      amount: 1_000_000,
      date: openingDate,
    })

    const again = await services.profile.saveOpeningBalance({
      amount: 1_000_000,
      date: new Date(2026, 0, 10, 23),
    })

    expect(again).toEqual(first)
    expect(await db.audit_logs.count()).toBe(1)
  })
})

describe('Atomisitas saldo awal', () => {
  function createServiceWithFailingAudit() {
    const db = openTestDatabase()
    const profiles = new FinancialProfileRepository(db)
    const auditLogs = new AuditLogRepository(db)
    const service = new FinancialProfileService({
      profiles,
      auditLogs,
      runInTransaction: (work) => db.runInTransaction(work),
      now: () => new Date(2026, 0, 15, 10),
    })
    return { db, auditLogs, service }
  }

  it('membatalkan pembuatan profil jika audit gagal ditulis', async () => {
    const { db, auditLogs, service } = createServiceWithFailingAudit()
    vi.spyOn(auditLogs, 'add').mockRejectedValue(new Error('audit gagal'))

    await expect(
      service.saveOpeningBalance({ amount: 1_000_000, date: openingDate }),
    ).rejects.toThrow('audit gagal')

    expect(await db.financial_profile.count()).toBe(0)
    expect(await db.audit_logs.count()).toBe(0)
  })

  it('mempertahankan saldo awal lama jika audit perubahan gagal ditulis', async () => {
    const { db, auditLogs, service } = createServiceWithFailingAudit()
    await service.saveOpeningBalance({ amount: 1_000_000, date: openingDate })

    vi.spyOn(auditLogs, 'add').mockRejectedValue(new Error('audit gagal'))
    await expect(
      service.saveOpeningBalance({ amount: 9_000_000, date: openingDate, confirmChange: true }),
    ).rejects.toThrow('audit gagal')

    expect((await db.financial_profile.get('main'))?.openingBalance).toBe(1_000_000)
    expect(await db.audit_logs.count()).toBe(1)
  })
})

describe('Timezone saldo awal', () => {
  it('menyimpan zona waktu perangkat sebagai default saat setup pertama', async () => {
    const { services } = createFinanceTestContext()

    const profile = await services.profile.saveOpeningBalance({ amount: 1000, date: openingDate })

    expect(profile.timezone).toBe(getDeviceTimeZone())
  })

  it('menyimpan zona waktu IANA yang diberikan (dinormalkan) dan mencatatnya di audit', async () => {
    const { db, services } = createFinanceTestContext()

    const profile = await services.profile.saveOpeningBalance({
      amount: 1000,
      date: new Date('2026-01-10T20:00:00Z'),
      timezone: 'asia/jakarta',
    })

    expect(profile.timezone).toBe('Asia/Jakarta')
    // 2026-01-10 20:00Z adalah 11 Jan 03:00 WIB → batas 11 Jan 00:00 WIB.
    expect(profile.openingBalanceDate).toEqual(new Date('2026-01-10T17:00:00Z'))
    expect((await db.audit_logs.toArray())[0].after).toMatchObject({ timezone: 'Asia/Jakarta' })
  })

  it.each([
    ['nama tidak dikenal', 'Bukan/Zona'],
    ['kosong', ''],
    ['format offset', '+07:00'],
    ['bukan string', 7 as unknown as string],
  ])('menolak zona waktu %s', async (_label, timezone) => {
    const { services } = createFinanceTestContext()

    await expect(
      services.profile.saveOpeningBalance({ amount: 1000, date: openingDate, timezone }),
    ).rejects.toMatchObject({ name: 'ValidationError', field: 'timezone' })
    expect(await services.profile.getProfile()).toBeUndefined()
  })

  it('tanpa timezone eksplisit, profil yang ada tetap memakai zona waktu tersimpan', async () => {
    const { services } = createFinanceTestContext()
    const first = await services.profile.saveOpeningBalance({
      amount: 1000,
      date: new Date('2026-01-10T20:00:00Z'),
      timezone: 'Pacific/Auckland',
    })

    // Memanggil ulang dengan nilai yang sama tanpa timezone tidak dianggap perubahan.
    const again = await services.profile.saveOpeningBalance({
      amount: 1000,
      date: new Date('2026-01-10T20:00:00Z'),
    })

    expect(again).toEqual(first)
    expect(again.timezone).toBe('Pacific/Auckland')
  })

  it('perubahan jumlah memakai zona waktu tersimpan, bukan zona waktu perangkat', async () => {
    const { services } = createFinanceTestContext()
    await services.profile.saveOpeningBalance({
      amount: 1000,
      date: new Date('2026-01-10T20:00:00Z'),
      timezone: 'Pacific/Kiritimati',
    })

    const updated = await services.profile.saveOpeningBalance({
      amount: 2000,
      date: new Date('2026-01-10T20:00:00Z'),
      confirmChange: true,
    })

    expect(updated.timezone).toBe('Pacific/Kiritimati')
    // 10 Jan 20:00Z = 11 Jan 10:00 (UTC+14) → batas 11 Jan 00:00 = 10 Jan 10:00Z
    expect(updated.openingBalanceDate).toEqual(new Date('2026-01-10T10:00:00Z'))
  })

  it('batas tidak bergeser ketika zona waktu perangkat berubah', async () => {
    const { services } = createFinanceTestContext()
    try {
      vi.stubEnv('TZ', 'Asia/Jakarta')
      const created = await services.profile.saveOpeningBalance({
        amount: 1000,
        date: new Date('2026-01-10T20:00:00Z'),
      })
      expect(created.timezone).toBe('Asia/Jakarta')

      vi.stubEnv('TZ', 'America/Los_Angeles')
      const again = await services.profile.saveOpeningBalance({
        amount: 1000,
        date: new Date('2026-01-10T20:00:00Z'),
      })

      expect(again).toEqual(created)
      expect(again.openingBalanceDate).toEqual(new Date('2026-01-10T17:00:00Z'))
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('mengubah timezone pada profil yang ada wajib dikonfirmasi dan diaudit', async () => {
    const { db, services } = createFinanceTestContext()
    await services.profile.saveOpeningBalance({
      amount: 1000,
      date: new Date('2026-01-10T20:00:00Z'),
      timezone: 'Asia/Jakarta',
    })
    const change = {
      amount: 1000,
      date: new Date('2026-01-10T20:00:00Z'),
      timezone: 'America/New_York',
    }

    await expect(services.profile.saveOpeningBalance(change)).rejects.toBeInstanceOf(
      ConfirmationRequiredError,
    )
    expect((await services.profile.getProfile())?.timezone).toBe('Asia/Jakarta')

    const updated = await services.profile.saveOpeningBalance({ ...change, confirmChange: true })

    expect(updated.timezone).toBe('America/New_York')
    const logs = await db.audit_logs.toArray()
    expect(logs.find((log) => log.action === 'opening_balance_changed')).toMatchObject({
      before: { timezone: 'Asia/Jakarta' },
      after: { timezone: 'America/New_York' },
    })
  })
})
