import type { AuditLogRepository } from '@/core/repositories/auditLogRepository'
import type { FinancialProfileRepository } from '@/core/repositories/financialProfileRepository'
import { generateId } from '@/shared/utils/id'
import { getDeviceTimeZone, startOfDayInTimeZone } from '@/shared/utils/timezone'
import { FINANCIAL_PROFILE_ID, type FinancialProfile } from '@/types/finance'

import { ConfirmationRequiredError } from './errors'
import type { ServiceOptions, TransactionRunner } from './types'
import { assertNonNegativeAmount, assertTimeZone, assertValidDate } from './validation'

export type SaveOpeningBalanceInput = {
  /** Integer rupiah >= 0. */
  amount: number
  /**
   * Tanggal mulai pencatatan. Yang dipakai adalah tanggal kalendernya menurut zona waktu
   * profil; batas disimpan sebagai awal hari pada zona waktu tersebut.
   */
  date: Date
  /**
   * Zona waktu IANA acuan batas tanggal. Default: zona waktu profil yang sudah tersimpan,
   * atau zona waktu perangkat saat setup pertama. Mengubahnya pada profil yang sudah ada
   * termasuk perubahan saldo awal dan wajib dikonfirmasi.
   */
  timezone?: string
  /** Wajib true saat mengubah saldo awal yang sudah ada (PRD aturan bisnis 14). */
  confirmChange?: boolean
}

type Dependencies = {
  profiles: FinancialProfileRepository
  auditLogs: AuditLogRepository
  runInTransaction: TransactionRunner
} & ServiceOptions

/** Pengaturan saldo awal. Saldo awal bukan transaksi pemasukan. */
export class FinancialProfileService {
  private readonly profiles: FinancialProfileRepository
  private readonly auditLogs: AuditLogRepository
  private readonly runInTransaction: TransactionRunner
  private readonly now: () => Date
  private readonly generateId: () => string

  constructor(deps: Dependencies) {
    this.profiles = deps.profiles
    this.auditLogs = deps.auditLogs
    this.runInTransaction = deps.runInTransaction
    this.now = deps.now ?? (() => new Date())
    this.generateId = deps.generateId ?? generateId
  }

  getProfile(): Promise<FinancialProfile | undefined> {
    return this.profiles.get()
  }

  /**
   * Menyimpan saldo awal. Profil dan catatan audit ditulis dalam satu transaksi atomik:
   * jika audit gagal ditulis, perubahan saldo awal dibatalkan.
   *
   * - Pertama kali: membuat profil (menyimpan zona waktu) dan mencatat `opening_balance_set`.
   * - Sudah ada dan nilainya sama: tidak ada perubahan dan tidak ada audit.
   * - Sudah ada dan berbeda: butuh `confirmChange: true`, lalu mencatat
   *   `opening_balance_changed` berisi nilai sebelum dan sesudah.
   *
   * Batas tanggal mulai selalu dihitung pada zona waktu yang DISIMPAN, sehingga tidak
   * bergeser ketika zona waktu perangkat berubah.
   */
  async saveOpeningBalance(input: SaveOpeningBalanceInput): Promise<FinancialProfile> {
    const amount = assertNonNegativeAmount(input.amount, 'amount')
    const inputDate = assertValidDate(input.date, 'date')
    const requestedTimeZone =
      input.timezone === undefined ? undefined : assertTimeZone(input.timezone, 'timezone')
    const now = this.now()

    return this.runInTransaction(async () => {
      const existing = await this.profiles.get()
      const timezone = requestedTimeZone ?? existing?.timezone ?? getDeviceTimeZone()
      const date = startOfDayInTimeZone(inputDate, timezone)

      if (!existing) {
        const created: FinancialProfile = {
          id: FINANCIAL_PROFILE_ID,
          openingBalance: amount,
          openingBalanceDate: date,
          timezone,
          currency: 'IDR',
          createdAt: now,
          updatedAt: now,
        }
        await this.profiles.save(created)
        await this.auditLogs.add({
          id: this.generateId(),
          entityType: 'financial_profile',
          entityId: FINANCIAL_PROFILE_ID,
          action: 'opening_balance_set',
          after: { openingBalance: amount, openingBalanceDate: date, timezone },
          createdAt: now,
        })
        return created
      }

      const unchanged =
        existing.openingBalance === amount &&
        existing.openingBalanceDate.getTime() === date.getTime() &&
        existing.timezone === timezone
      if (unchanged) return existing

      if (input.confirmChange !== true) {
        throw new ConfirmationRequiredError()
      }

      const updated: FinancialProfile = {
        ...existing,
        openingBalance: amount,
        openingBalanceDate: date,
        timezone,
        updatedAt: now,
      }
      await this.profiles.save(updated)
      await this.auditLogs.add({
        id: this.generateId(),
        entityType: 'financial_profile',
        entityId: FINANCIAL_PROFILE_ID,
        action: 'opening_balance_changed',
        before: {
          openingBalance: existing.openingBalance,
          openingBalanceDate: existing.openingBalanceDate,
          timezone: existing.timezone,
        },
        after: { openingBalance: amount, openingBalanceDate: date, timezone },
        createdAt: now,
      })
      return updated
    })
  }
}
