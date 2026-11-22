import type { AuditLogRepository } from '@/core/repositories/auditLogRepository'
import type { CategoryRepository } from '@/core/repositories/categoryRepository'
import type { FinancialProfileRepository } from '@/core/repositories/financialProfileRepository'
import type {
  ListTransactionsOptions,
  TransactionRepository,
} from '@/core/repositories/transactionRepository'
import { generateId } from '@/shared/utils/id'
import { findPossibleDuplicates, type DuplicateCandidate } from './duplicateDetection'
import type { AuditAction, Transaction, TransactionSource, TransactionType } from '@/types/finance'

import {
  FinancialProfileNotSetError,
  RecordNotFoundError,
  TransactionBeforeOpeningDateError,
  ValidationError,
} from './errors'
import type { ServiceOptions, TransactionRunner } from './types'
import {
  assertPositiveAmount,
  assertTransactionSource,
  assertTransactionType,
  assertValidDate,
  normalizeOptionalText,
  normalizeRequiredText,
} from './validation'

export type CreateTransactionInput = {
  name: string
  /** Integer rupiah > 0. */
  amount: number
  type: TransactionType
  categoryId: string
  transactionDate: Date
  notes?: string
  /** Default `manual`. */
  source?: TransactionSource
  receiptId?: string
}

/** Field yang boleh diubah. `notes` kosong menghapus catatan. */
export type UpdateTransactionInput = Partial<
  Pick<
    CreateTransactionInput,
    'name' | 'amount' | 'type' | 'categoryId' | 'transactionDate' | 'notes'
  >
>

type Dependencies = {
  transactions: TransactionRepository
  categories: CategoryRepository
  profiles: FinancialProfileRepository
  auditLogs: AuditLogRepository
  runInTransaction: TransactionRunner
} & ServiceOptions

/** Operasi transaksi. Semua penulisan dilakukan atomik bersama audit yang diperlukan. */
export class TransactionService {
  private readonly transactions: TransactionRepository
  private readonly categories: CategoryRepository
  private readonly profiles: FinancialProfileRepository
  private readonly auditLogs: AuditLogRepository
  private readonly runInTransaction: TransactionRunner
  private readonly now: () => Date
  private readonly generateId: () => string

  constructor(deps: Dependencies) {
    this.transactions = deps.transactions
    this.categories = deps.categories
    this.profiles = deps.profiles
    this.auditLogs = deps.auditLogs
    this.runInTransaction = deps.runInTransaction
    this.now = deps.now ?? (() => new Date())
    this.generateId = deps.generateId ?? generateId
  }

  /**
   * Membuat transaksi baru.
   *
   * @throws FinancialProfileNotSetError jika saldo awal belum diatur. Pemeriksaan dilakukan
   *   di service (bukan hanya di UI) dan dalam transaksi database yang sama dengan
   *   penulisan, sehingga tidak ada transaksi yang tercatat tanpa tanggal mulai pencatatan.
   */
  async createTransaction(input: CreateTransactionInput): Promise<Transaction> {
    const name = normalizeRequiredText(input.name, 'name')
    const amount = assertPositiveAmount(input.amount, 'amount')
    const type = assertTransactionType(input.type)
    const categoryId = normalizeRequiredText(input.categoryId, 'categoryId')
    const transactionDate = assertValidDate(input.transactionDate, 'transactionDate')
    const source = input.source === undefined ? 'manual' : assertTransactionSource(input.source)
    const notes = normalizeOptionalText(input.notes, 'notes')
    const receiptId = normalizeOptionalText(input.receiptId, 'receiptId')
    const now = this.now()

    return this.runInTransaction(async () => {
      const profile = await this.profiles.get()
      if (profile === undefined) {
        throw new FinancialProfileNotSetError()
      }
      if (transactionDate.getTime() < profile.openingBalanceDate.getTime()) {
        throw new TransactionBeforeOpeningDateError()
      }
      await this.assertCategoryUsable(categoryId, type)

      const transaction: Transaction = {
        id: this.generateId(),
        name,
        amount,
        type,
        categoryId,
        transactionDate,
        ...(notes !== undefined ? { notes } : {}),
        source,
        ...(receiptId !== undefined ? { receiptId } : {}),
        createdAt: now,
        updatedAt: now,
      }
      await this.transactions.add(transaction)
      return transaction
    })
  }

  /** Mengembalikan record apa adanya (termasuk yang sudah dihapus), atau undefined. */
  getTransaction(id: string): Promise<Transaction | undefined> {
    return this.transactions.getById(id)
  }

  /** Terbaru di atas. Default hanya transaksi aktif. */
  listTransactions(options: ListTransactionsOptions = {}): Promise<Transaction[]> {
    return this.transactions.list(options)
  }

  /**
   * Transaksi aktif yang mirip dengan `candidate` (nominal dan jenis sama, waktu berdekatan
   * atau nama mirip). Hanya untuk PERINGATAN: tidak pernah menolak penyimpanan.
   */
  async findPossibleDuplicates(candidate: DuplicateCandidate): Promise<Transaction[]> {
    const active = await this.transactions.list({ includeDeleted: false })
    return findPossibleDuplicates(candidate, active)
  }

  /**
   * Memperbarui transaksi aktif (record yang sama, bukan transaksi baru). Tidak ada tulisan
   * dan tidak ada audit jika tidak ada nilai yang berubah.
   */
  async updateTransaction(id: string, changes: UpdateTransactionInput): Promise<Transaction> {
    const patch: Partial<Transaction> = {}
    if (changes.name !== undefined) patch.name = normalizeRequiredText(changes.name, 'name')
    if (changes.amount !== undefined) patch.amount = assertPositiveAmount(changes.amount, 'amount')
    if (changes.type !== undefined) patch.type = assertTransactionType(changes.type)
    if (changes.categoryId !== undefined) {
      patch.categoryId = normalizeRequiredText(changes.categoryId, 'categoryId')
    }
    if (changes.transactionDate !== undefined) {
      patch.transactionDate = assertValidDate(changes.transactionDate, 'transactionDate')
    }
    const notes = normalizeOptionalText(changes.notes, 'notes')
    const clearNotes = changes.notes !== undefined && notes === undefined
    const now = this.now()

    return this.runInTransaction(async () => {
      const existing = await this.requireActive(id)

      const before: Record<string, unknown> = {}
      const after: Record<string, unknown> = {}
      const next: Transaction = { ...existing }

      const apply = <K extends 'name' | 'amount' | 'type' | 'categoryId' | 'transactionDate'>(
        key: K,
      ) => {
        const value = patch[key]
        if (value === undefined) return
        if (sameValue(existing[key], value)) return
        before[key] = existing[key]
        after[key] = value
        next[key] = value as Transaction[K]
      }
      apply('name')
      apply('amount')
      apply('type')
      apply('categoryId')
      apply('transactionDate')

      if (notes !== undefined && notes !== existing.notes) {
        before.notes = existing.notes
        after.notes = notes
        next.notes = notes
      } else if (clearNotes && existing.notes !== undefined) {
        before.notes = existing.notes
        after.notes = null
        delete next.notes
      }

      if (Object.keys(after).length === 0) return existing

      // Aturan yang sama dengan pembuatan, hanya jika tanggal diubah: transaksi lama yang
      // kebetulan berada sebelum tanggal mulai tetap dapat diedit bagian lainnya.
      if ('transactionDate' in after) {
        const profile = await this.profiles.get()
        if (profile && next.transactionDate.getTime() < profile.openingBalanceDate.getTime()) {
          throw new TransactionBeforeOpeningDateError()
        }
      }

      if ('categoryId' in after || 'type' in after) {
        await this.assertCategoryUsable(next.categoryId, next.type)
      }

      next.updatedAt = now
      await this.transactions.save(next)
      await this.writeAudit('transaction_updated', id, now, before, after)
      return next
    })
  }

  /**
   * Soft delete: mengisi `deletedAt` sehingga transaksi keluar dari perhitungan saldo.
   * Data tidak dihapus permanen (retensi Trash 30 hari dikerjakan di sprint berikutnya).
   */
  async softDeleteTransaction(id: string): Promise<Transaction> {
    const now = this.now()

    return this.runInTransaction(async () => {
      const existing = await this.requireActive(id)
      const deleted: Transaction = { ...existing, deletedAt: now, updatedAt: now }

      await this.transactions.save(deleted)
      await this.writeAudit('transaction_deleted', id, now, undefined, { deletedAt: now })
      return deleted
    })
  }

  private async requireActive(id: string): Promise<Transaction> {
    const existing = await this.transactions.getById(id)
    if (!existing) throw new RecordNotFoundError('Transaksi', id)
    if (existing.deletedAt) {
      throw new RecordNotFoundError(
        'Transaksi',
        id,
        `Transaksi "${id}" sudah dihapus (berada di Trash).`,
      )
    }
    return existing
  }

  /** Kategori harus ada, aktif, dan bertipe sama dengan transaksi. */
  private async assertCategoryUsable(categoryId: string, type: TransactionType): Promise<void> {
    const category = await this.categories.getById(categoryId)
    if (!category) {
      throw new ValidationError(`Kategori "${categoryId}" tidak ditemukan.`, 'categoryId')
    }
    if (category.type !== type) {
      throw new ValidationError(
        `Kategori "${category.name}" bertipe ${category.type} dan tidak sesuai dengan transaksi ${type}.`,
        'categoryId',
      )
    }
    if (!category.isActive) {
      throw new ValidationError(`Kategori "${category.name}" tidak aktif.`, 'categoryId')
    }
  }

  private writeAudit(
    action: AuditAction,
    entityId: string,
    createdAt: Date,
    before: Record<string, unknown> | undefined,
    after: Record<string, unknown>,
  ): Promise<void> {
    return this.auditLogs.add({
      id: this.generateId(),
      entityType: 'transaction',
      entityId,
      action,
      ...(before !== undefined ? { before } : {}),
      after,
      createdAt,
    })
  }
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime()
  return a === b
}
