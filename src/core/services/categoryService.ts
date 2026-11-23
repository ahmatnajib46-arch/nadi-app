import type { CategoryRepository } from '@/core/repositories/categoryRepository'
import { generateId } from '@/shared/utils/id'
import type { Category, TransactionType } from '@/types/finance'

import { RecordNotFoundError, ValidationError } from './errors'
import type { ServiceOptions, TransactionRunner } from './types'
import { assertTransactionType } from './validation'

export type ListCategoriesOptions = {
  /** Hanya kategori bertipe ini (pemasukan atau pengeluaran). */
  type?: TransactionType
  /** Default false: hanya kategori aktif. Riwayat memerlukan semua kategori. */
  includeInactive?: boolean
}

export type CreateCategoryInput = {
  name: string
  type: TransactionType
  /** Kunci ikon. Default: ikon umum yang sama dengan kategori "Lainnya". */
  icon?: string
}

/** Jenis kategori tidak dapat diubah: transaksi lama terikat pada jenisnya. */
export type UpdateCategoryInput = { name?: string; icon?: string }

export const CATEGORY_NAME_MAX_LENGTH = 30
const DEFAULT_CATEGORY_ICON = 'circle-ellipsis'

type Dependencies = {
  categories: CategoryRepository
  runInTransaction: TransactionRunner
} & ServiceOptions

function normalizeName(value: unknown): string {
  const name = typeof value === 'string' ? value.trim() : ''
  if (name === '') throw new ValidationError('Isi nama kategori.', 'categoryName')
  if (name.length > CATEGORY_NAME_MAX_LENGTH) {
    throw new ValidationError(
      `Nama kategori maksimal ${CATEGORY_NAME_MAX_LENGTH} karakter.`,
      'categoryName',
    )
  }
  return name
}

function normalizeIcon(value: unknown): string {
  const icon = typeof value === 'string' ? value.trim() : ''
  if (icon === '') throw new ValidationError('Pilih ikon kategori.', 'icon')
  return icon
}

/** Nama unik per jenis, tanpa membedakan huruf besar/kecil; kategori nonaktif ikut dihitung. */
function assertNameAvailable(rows: readonly Category[], name: string, exceptId?: string): void {
  const taken = rows.some(
    (row) =>
      row.id !== exceptId && row.name.localeCompare(name, 'id', { sensitivity: 'base' }) === 0,
  )
  if (taken) {
    throw new ValidationError(`Kategori "${name}" sudah ada pada jenis ini.`, 'categoryName')
  }
}

/**
 * Pembacaan dan pengelolaan kategori (PRD 9.2). Kategori tidak pernah dihapus, hanya
 * dinonaktifkan, sehingga transaksi lama tetap menampilkan namanya.
 */
export class CategoryService {
  private readonly categories: CategoryRepository
  private readonly runInTransaction: TransactionRunner
  private readonly now: () => Date
  private readonly generateId: () => string

  constructor(deps: Dependencies) {
    this.categories = deps.categories
    this.runInTransaction = deps.runInTransaction
    this.now = deps.now ?? (() => new Date())
    this.generateId = deps.generateId ?? generateId
  }

  async listCategories(options: ListCategoriesOptions = {}): Promise<Category[]> {
    const rows = await this.categories.list(options.type)
    return options.includeInactive ? rows : rows.filter((category) => category.isActive)
  }

  async createCategory(input: CreateCategoryInput): Promise<Category> {
    const name = normalizeName(input.name)
    const type = assertTransactionType(input.type)
    const icon = input.icon === undefined ? DEFAULT_CATEGORY_ICON : normalizeIcon(input.icon)
    const now = this.now()

    return this.runInTransaction(async () => {
      assertNameAvailable(await this.categories.list(type), name)

      const category: Category = {
        id: this.generateId(),
        name,
        type,
        icon,
        isDefault: false,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      }
      await this.categories.save(category)
      return category
    })
  }

  /** Mengubah nama dan/atau ikon. Tanpa perubahan nyata, tidak ada penulisan. */
  async updateCategory(id: string, changes: UpdateCategoryInput): Promise<Category> {
    const name = changes.name === undefined ? undefined : normalizeName(changes.name)
    const icon = changes.icon === undefined ? undefined : normalizeIcon(changes.icon)
    const now = this.now()

    return this.runInTransaction(async () => {
      const existing = await this.requireCategory(id)
      const nameChanged = name !== undefined && name !== existing.name
      const iconChanged = icon !== undefined && icon !== existing.icon
      if (!nameChanged && !iconChanged) return existing

      if (nameChanged) {
        assertNameAvailable(await this.categories.list(existing.type), name, id)
      }

      const updated: Category = {
        ...existing,
        name: nameChanged ? name : existing.name,
        icon: iconChanged ? icon : existing.icon,
        updatedAt: now,
      }
      await this.categories.save(updated)
      return updated
    })
  }

  /** Menonaktifkan tidak menghapus apa pun. Setiap jenis wajib menyisakan satu kategori aktif. */
  async setCategoryActive(id: string, isActive: boolean): Promise<Category> {
    if (typeof isActive !== 'boolean') {
      throw new ValidationError('isActive harus berupa true atau false.', 'isActive')
    }
    const now = this.now()

    return this.runInTransaction(async () => {
      const existing = await this.requireCategory(id)
      if (existing.isActive === isActive) return existing

      if (!isActive) {
        const rows = await this.categories.list(existing.type)
        const otherActive = rows.some((row) => row.id !== id && row.isActive)
        if (!otherActive) {
          throw new ValidationError(
            'Kategori terakhir yang aktif tidak dapat dinonaktifkan.',
            'isActive',
          )
        }
      }

      const updated: Category = { ...existing, isActive, updatedAt: now }
      await this.categories.save(updated)
      return updated
    })
  }

  private async requireCategory(id: string): Promise<Category> {
    const category = await this.categories.getById(id)
    if (!category) throw new RecordNotFoundError('Kategori', id)
    return category
  }
}
