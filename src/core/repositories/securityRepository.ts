import type { NadiDatabase } from '@/core/database/db'
import { PIN_CREDENTIAL_ID, type PinCredential } from '@/types/security'

/** Akses data tabel `security_credentials`. Tanpa business logic. */
export class SecurityRepository {
  private readonly db: NadiDatabase

  constructor(db: NadiDatabase) {
    this.db = db
  }

  getPin(): Promise<PinCredential | undefined> {
    return this.db.security_credentials.get(PIN_CREDENTIAL_ID)
  }

  async savePin(credential: PinCredential): Promise<void> {
    await this.db.security_credentials.put(credential)
  }

  async deletePin(): Promise<void> {
    await this.db.security_credentials.delete(PIN_CREDENTIAL_ID)
  }
}
