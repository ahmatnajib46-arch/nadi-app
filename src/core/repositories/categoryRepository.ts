import type { NadiDatabase } from '@/core/database/db'
import type { Category, TransactionType } from '@/types/finance'

/** Akses data tabel `categories`. Tanpa business logic. */
export class CategoryRepository {
  private readonly db: NadiDatabase

  constructor(db: NadiDatabase) {
    this.db = db
  }

  getById(id: string): Promise<Category | undefined> {
    return this.db.categories.get(id)
  }

  async list(type?: TransactionType): Promise<Category[]> {
    const rows = type
      ? await this.db.categories.where('type').equals(type).toArray()
      : await this.db.categories.toArray()

    return rows.sort((a, b) => a.name.localeCompare(b.name, 'id'))
  }

  async save(category: Category): Promise<void> {
    await this.db.categories.put(category)
  }
}
