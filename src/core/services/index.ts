import { getDatabase, type NadiDatabase } from '@/core/database/db'
import { AuditLogRepository } from '@/core/repositories/auditLogRepository'
import { CategoryRepository } from '@/core/repositories/categoryRepository'
import { FinancialProfileRepository } from '@/core/repositories/financialProfileRepository'
import { TransactionRepository } from '@/core/repositories/transactionRepository'

import { saveFileInBrowser, type FileSaver } from '@/core/platform/file/fileSaver'

import { BalanceService } from './balanceService'
import { CategoryService } from './categoryService'
import { ExportService } from './exportService'
import { FinancialProfileService } from './financialProfileService'
import { TransactionService } from './transactionService'
import type { ServiceOptions } from './types'

export {
  BalanceService,
  computeBalance,
  computePeriodSummary,
  type BalanceSummary,
  type PeriodRange,
  type PeriodSummary,
} from './balanceService'
export {
  CATEGORY_NAME_MAX_LENGTH,
  CategoryService,
  type CreateCategoryInput,
  type ListCategoriesOptions,
  type UpdateCategoryInput,
} from './categoryService'
export {
  areNamesSimilar,
  findPossibleDuplicates,
  type DuplicateCandidate,
} from './duplicateDetection'
export {
  filterTransactions,
  resolvePeriodBounds,
  shiftMonth,
  shouldShowOpeningBalance,
  summarizeHistoryPeriod,
  switchPeriodKind,
  type HistoryFilter,
  type HistoryPeriod,
} from './historyFilter'
export {
  parseTransactionText,
  suggestCategory,
  type CategorySource,
  type ParseContext,
  type ParsedTransaction,
  type ParseIssue,
} from './transactionParser'
export * from './errors'
export { ExportService, type ExportScope } from './exportService'
export { FinancialProfileService, type SaveOpeningBalanceInput } from './financialProfileService'
export {
  TRASH_RETENTION_DAYS,
  TRASH_RETENTION_MS,
  TransactionService,
  type CreateTransactionInput,
  type TrashItem,
  type UpdateTransactionInput,
} from './transactionService'

export type FinanceServices = {
  profile: FinancialProfileService
  transactions: TransactionService
  balance: BalanceService
  categories: CategoryService
  exports: ExportService
}

/** Opsi rakit: `saveFile` mengganti adapter penyimpanan berkas (default: unduhan peramban). */
export type FinanceServiceOptions = ServiceOptions & { saveFile?: FileSaver }

/**
 * Titik rakit (composition root) layanan Finance: satu-satunya tempat repository dan
 * database dihubungkan ke service. UI memakai hasil fungsi ini, bukan tabel Dexie.
 */
export function createFinanceServices(
  db: NadiDatabase = getDatabase(),
  { saveFile = saveFileInBrowser, ...options }: FinanceServiceOptions = {},
): FinanceServices {
  const profiles = new FinancialProfileRepository(db)
  const transactions = new TransactionRepository(db)
  const categories = new CategoryRepository(db)
  const auditLogs = new AuditLogRepository(db)
  const runInTransaction = <T>(work: () => Promise<T>) => db.runInTransaction(work)

  const profile = new FinancialProfileService({ profiles, auditLogs, runInTransaction, ...options })
  const transactionService = new TransactionService({
    transactions,
    categories,
    profiles,
    auditLogs,
    runInTransaction,
    ...options,
  })
  const categoryService = new CategoryService({ categories, runInTransaction, ...options })

  return {
    profile,
    transactions: transactionService,
    balance: new BalanceService({ profiles, transactions }),
    categories: categoryService,
    exports: new ExportService({
      profile,
      transactions: transactionService,
      categories: categoryService,
      saveFile,
      ...options,
    }),
  }
}
