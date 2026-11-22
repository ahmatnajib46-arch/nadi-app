import type { NadiDatabase } from '@/core/database/db'
import type { Transaction } from '@/types/finance'

export type ListTransactionsOptions = {
  /** Default false: transaksi di Trash (deletedAt terisi) tidak ikut. */
  includeDeleted?: boolean
}

/** Akses data tabel `transactions`. Tanpa business logic. */
export class TransactionRepository {
  private readonly db: NadiDatabase

  constructor(db: NadiDatabase) {
    this.db = db
  }

  getById(id: string): Promise<Transaction | undefined> {
    return this.db.transactions.get(id)
  }

  /** Menambah record baru; gagal jika id sudah ada. */
  async add(transaction: Transaction): Promise<void> {
    await this.db.transactions.add(transaction)
  }

  /** Mengganti seluruh record dengan id yang sama (update atas record yang sama). */
  async save(transaction: Transaction): Promise<void> {
    await this.db.transactions.put(transaction)
  }

  /** Terbaru di atas: tanggal transaksi menurun, lalu waktu dibuat menurun. */
  async list(options: ListTransactionsOptions = {}): Promise<Transaction[]> {
    const rows = await this.db.transactions.toArray()
    const visible = options.includeDeleted ? rows : rows.filter((row) => !row.deletedAt)

    return visible.sort(
      (a, b) =>
        b.transactionDate.getTime() - a.transactionDate.getTime() ||
        b.createdAt.getTime() - a.createdAt.getTime(),
    )
  }
}
