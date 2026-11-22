import type { NadiDatabase } from '@/core/database/db'
import { FINANCIAL_PROFILE_ID, type FinancialProfile } from '@/types/finance'

/** Akses data tabel `financial_profile` (satu baris). Tanpa business logic. */
export class FinancialProfileRepository {
  private readonly db: NadiDatabase

  constructor(db: NadiDatabase) {
    this.db = db
  }

  get(): Promise<FinancialProfile | undefined> {
    return this.db.financial_profile.get(FINANCIAL_PROFILE_ID)
  }

  /** Membuat atau mengganti profil (id selalu `main`). */
  async save(profile: FinancialProfile): Promise<void> {
    await this.db.financial_profile.put(profile)
  }
}
