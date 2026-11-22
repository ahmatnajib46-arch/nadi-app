import type { CategoryRepository } from '@/core/repositories/categoryRepository'
import type { Category, TransactionType } from '@/types/finance'

export type ListCategoriesOptions = {
  /** Hanya kategori bertipe ini (pemasukan atau pengeluaran). */
  type?: TransactionType
  /** Default false: hanya kategori aktif. Riwayat memerlukan semua kategori. */
  includeInactive?: boolean
}

type Dependencies = {
  categories: CategoryRepository
}

/** Pembacaan kategori untuk UI (pengelolaan kategori dikerjakan pada sprint berikutnya). */
export class CategoryService {
  private readonly categories: CategoryRepository

  constructor(deps: Dependencies) {
    this.categories = deps.categories
  }

  async listCategories(options: ListCategoriesOptions = {}): Promise<Category[]> {
    const rows = await this.categories.list(options.type)
    return options.includeInactive ? rows : rows.filter((category) => category.isActive)
  }
}
