import type { NadiDatabase } from '@/core/database/db'
import type { AuditEntityType, AuditLog } from '@/types/finance'

/**
 * Akses data tabel `audit_logs`. Log hanya ditambah, tidak pernah diubah. Satu-satunya
 * penghapusan adalah `deleteByEntity`, yang dipakai ketika entitasnya dihapus permanen.
 */
export class AuditLogRepository {
  private readonly db: NadiDatabase

  constructor(db: NadiDatabase) {
    this.db = db
  }

  async add(entry: AuditLog): Promise<void> {
    await this.db.audit_logs.add(entry)
  }

  /** Menghapus seluruh log satu entitas; mengembalikan jumlah log yang dihapus. */
  deleteByEntity(entityType: AuditEntityType, entityId: string): Promise<number> {
    return this.db.audit_logs.where('[entityType+entityId]').equals([entityType, entityId]).delete()
  }

  /** Riwayat satu entitas, terlama di atas. */
  async listByEntity(entityType: AuditEntityType, entityId: string): Promise<AuditLog[]> {
    const rows = await this.db.audit_logs
      .where('[entityType+entityId]')
      .equals([entityType, entityId])
      .toArray()

    return rows.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
  }
}
