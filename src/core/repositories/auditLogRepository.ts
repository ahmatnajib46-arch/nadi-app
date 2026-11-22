import type { NadiDatabase } from '@/core/database/db'
import type { AuditEntityType, AuditLog } from '@/types/finance'

/** Akses data tabel `audit_logs`. Log hanya ditambah, tidak diubah. */
export class AuditLogRepository {
  private readonly db: NadiDatabase

  constructor(db: NadiDatabase) {
    this.db = db
  }

  async add(entry: AuditLog): Promise<void> {
    await this.db.audit_logs.add(entry)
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
