/**
 * Golden vector backup T1 (format v1). SEMUA nilai di sini adalah nilai PENGUJIAN yang sengaja
 * dipublikasikan, bukan secret produksi: Recovery Key, salt, IV, dan DEK dibuat dari pola
 * sederhana agar hasilnya deterministik.
 *
 * Berkas dibangun oleh skrip independen (hanya Web Crypto dan literal Tech Spec 9.3, tanpa kode
 * produksi). Mengubah format, urutan field header, parameter HKDF, AAD, atau ukuran apa pun akan
 * membuat tes goldenVector gagal; jangan membangun ulang fixture ini kecuali format memang
 * berganti versi (formatVersion baru), dan jangan menimpanya agar tes lama tetap berarti.
 */

/** Recovery Key uji: 32 byte (i*37+11) mod 256, dengan bentuk tampilannya. */
export const GOLDEN_RECOVERY_KEY_TEXT =
  '045K-0NBT-KZ2E-J3HK-B1YT-5HZC-24V5-Q055-SBQH-8EAY-GEMC-VWGQ-7HGR-DKRK'
export const GOLDEN_KID = '0123456789abcdef'
export const GOLDEN_BACKUP_ID = '00000000-0000-4000-8000-000000000001'
export const GOLDEN_CREATED_AT = '2026-01-15T03:30:00.000Z'

/** Salt (0x10..), IV pembungkus (0x20..), IV payload (0x30..), dan DEK (0x40..): nilai uji. */
export const GOLDEN_SALT = Uint8Array.from({ length: 16 }, (_, i) => 0x10 + i)
export const GOLDEN_WRAP_IV = Uint8Array.from({ length: 12 }, (_, i) => 0x20 + i)
export const GOLDEN_PAYLOAD_IV = Uint8Array.from({ length: 12 }, (_, i) => 0x30 + i)
export const GOLDEN_DEK = Uint8Array.from({ length: 32 }, (_, i) => 0x40 + i)

/** Header persis seperti tersimpan di berkas (juga AAD payload). */
export const GOLDEN_HEADER_JSON =
  '{"formatVersion":1,"encVersion":1,"backupId":"00000000-0000-4000-8000-000000000001","createdAt":"2026-01-15T03:30:00.000Z","kid":"0123456789abcdef","appVersion":"0.1.0","dbSchemaVersion":3,"compression":"none","kdf":{"name":"HKDF-SHA-256","salt":"EBESExQVFhcYGRobHB0eHw==","info":"nadi-backup-kek-v1|0123456789abcdef"},"wrap":{"alg":"AES-256-GCM","iv":"ICEiIyQlJicoKSor","wrappedDek":"47P77JU0hqBQtgsYNClsKRZfi7PDxO1KgYyxfd+AhH1m7GpdCHh4a52gRVNBu70k"},"payload":{"alg":"AES-256-GCM","iv":"MDEyMzQ1Njc4OTo7"}}'

/** Payload (JSON, tidak terkompresi) yang dienkripsi di berkas. */
export const GOLDEN_PAYLOAD_JSON =
  '{"format":"nadi-backup","formatVersion":1,"createdAt":{"$d":"2026-01-15T03:30:00.000Z"},"appVersion":"0.1.0","dbSchemaVersion":3,"tables":{"transactions":[{"id":"t1","name":"Kopi susu ☕","amount":25000,"type":"expense","categoryId":"c1","transactionDate":{"$d":"2026-01-12T02:00:00.000Z"},"source":"manual","createdAt":{"$d":"2026-01-15T03:30:00.000Z"},"updatedAt":{"$d":"2026-01-15T03:30:00.000Z"}}],"categories":[],"financial_profile":[],"audit_logs":[]},"manifest":{"counts":{"transactions":1,"categories":0,"financial_profile":0,"audit_logs":0},"openingBalance":1000000,"currentBalance":975000}}'

const BASE64 = [
  'TkFESUJLVVAAAAH8eyJmb3JtYXRWZXJzaW9uIjoxLCJlbmNWZXJzaW9uIjoxLCJiYWNrdXBJZCI6',
  'IjAwMDAwMDAwLTAwMDAtNDAwMC04MDAwLTAwMDAwMDAwMDAwMSIsImNyZWF0ZWRBdCI6IjIwMjYt',
  'MDEtMTVUMDM6MzA6MDAuMDAwWiIsImtpZCI6IjAxMjM0NTY3ODlhYmNkZWYiLCJhcHBWZXJzaW9u',
  'IjoiMC4xLjAiLCJkYlNjaGVtYVZlcnNpb24iOjMsImNvbXByZXNzaW9uIjoibm9uZSIsImtkZiI6',
  'eyJuYW1lIjoiSEtERi1TSEEtMjU2Iiwic2FsdCI6IkVCRVNFeFFWRmhjWUdSb2JIQjBlSHc9PSIs',
  'ImluZm8iOiJuYWRpLWJhY2t1cC1rZWstdjF8MDEyMzQ1Njc4OWFiY2RlZiJ9LCJ3cmFwIjp7ImFs',
  'ZyI6IkFFUy0yNTYtR0NNIiwiaXYiOiJJQ0VpSXlRbEppY29LU29yIiwid3JhcHBlZERlayI6IjQ3',
  'UDc3SlUwaHFCUXRnc1lOQ2xzS1JaZmk3UER4TzFLZ1l5eGZkK0FoSDFtN0dwZENIaDRhNTJnUlZO',
  'QnU3MGsifSwicGF5bG9hZCI6eyJhbGciOiJBRVMtMjU2LUdDTSIsIml2IjoiTURFeU16UTFOamM0',
  'T1RvNyJ9ffr1hFAK1aqX1yP2ZYsxhNT6WCcOkerzSeDYW3q0c6agquYNlRT3M2SEiZuhM0ngUVWE',
  'k2gqU3ECJNS+Oz+dBFM+0buYRIcFa0mSLHmTIKjRw9T76NfLsl04BY0ZQdD7RQ8DTnQH7BduzNDz',
  'FqvZ60l6ffnCXAoPjXN3d35GdY1vEj52Wv+BfksCykCWy3e4FGaeV4lP0PySqs01pnQzh/MHS1i7',
  'A8jYonOnusf8Esw3P7zixmsN+5c3ykEACDJA/NAesS8K458RSFlbdphMm5IoKv7XU00OsUFq3NWE',
  '8K2y8HJCV+g5DTvAqQPJ89sCqMorPqCLF9lOzF4rLIjudMZUJNdwQfFM8Ai9fypOIKnMdNL0WZ5i',
  'pjlMu2OJr2/DmiC5ym+DN2mGo/HtHjOZ2M5/pMKPb1/4WuveOn5RfSyoD/s/OPhjLXmxpXCuJWld',
  '8JhYI+OWgLmPU7og3+PzFSYyil4aISeQsFs9wKo1FIRnVLD+oHEhbTNwc894tk+tBo9LG86CELme',
  '4hyxRVSTTETeo5pbT4BkYu5wSoFcznwQ6SD5AWQ4vL4OtTbgMWv9abUxfQXk9L0rVVj+YkBci06f',
  'qVMhs7dI7ScGu9x18Ywimk1ds/lja5BqEWq1Z+UOZSP+HtSVcHXbYJKvr3V9E7MRFGtYbLZhiuIB',
  'boF2Izmxe75puZ/L3ZmILkb6ZfRx3Wfme9KSNS0xT4TwUC3gaEXMEzkn92d/lt0BxnQxctN1oKbh',
  'K6EGniPIeu3wc0zPAGnuGKZ5T7DOcjjcALODJZy9O3wX2wZRnssqemhQneg0jeFeI3iBCSg1',
].join('')

/** Berkas backup lengkap (1137 byte). */
export const goldenBackupFile = (): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(BASE64), (char) => char.charCodeAt(0))
