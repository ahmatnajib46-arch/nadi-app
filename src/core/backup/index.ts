export { createBackupFile, openBackupFile } from './backupFile'
export { decryptBackup, encryptBackup, type EncryptBackupInput } from './backupCipher'
export { WebCryptoUnavailableError } from '@/core/platform/crypto/backupCrypto'
export {
  BackupDecryptError,
  BackupFormatError,
  PayloadError,
  UnsupportedBackupVersionError,
} from './errors'
export {
  generateKid,
  MAX_FILE_BYTES,
  MAX_HEADER_BYTES,
  parseEnvelope,
  type BackupHeader,
  type Compression,
} from './envelope'
export {
  assertPayloadMatchesHeader,
  BACKUP_FORMAT_NAME,
  BACKUP_TABLES,
  packPayload,
  parsePayload,
  serializePayload,
  unpackPayload,
  validatePayloadStructure,
  type BackupManifest,
  type BackupPayload,
  type BackupTableName,
} from './payload'
export {
  createBackupKey,
  createRecoveryKeyHandle,
  formatRecoveryKey,
  generateRecoveryKeyBytes,
  normalizeRecoveryKeyInput,
  parseRecoveryKey,
  RECOVERY_KEY_BYTES,
  type BackupKey,
  type ParsedRecoveryKey,
  type RecoveryKeyParseError,
} from './recoveryKey'
