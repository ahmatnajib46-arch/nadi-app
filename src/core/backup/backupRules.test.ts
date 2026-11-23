import { describe, expect, it } from 'vitest'

/**
 * Aturan statis T1 (CLAUDE.md dan Tech Spec 9.3): kode kripto backup tidak memakai
 * `Math.random`, tidak mencatat ke log, tidak menyentuh storage atau database, dan tidak
 * bergantung pada API khusus Node.js. Pengecekan pada teks sumber (import statis).
 * Argumen `import.meta.glob` harus literal.
 */
type Sources = Record<string, string>

const TEST_FILE = /\.test\.tsx?$/

const backup: Sources = import.meta.glob<string>('/src/core/backup/*.ts', {
  query: '?raw',
  import: 'default',
  eager: true,
})
const adapter: Sources = import.meta.glob<string>('/src/core/platform/crypto/backupCrypto.ts', {
  query: '?raw',
  import: 'default',
  eager: true,
})

const production: Sources = Object.fromEntries(
  Object.entries({ ...backup, ...adapter }).filter(([path]) => !TEST_FILE.test(path)),
)

/** Menghapus komentar agar kata dalam penjelasan tidak dihitung sebagai pemakaian. */
const code = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

const find = (pattern: RegExp) =>
  Object.entries(production)
    .filter(([, source]) => pattern.test(code(source)))
    .map(([path]) => path)

describe('aturan statis kode backup T1', () => {
  it('memeriksa berkas yang dimaksud', () => {
    expect(Object.keys(production).length).toBeGreaterThanOrEqual(9)
    expect(Object.keys(production).some((path) => path.endsWith('backupCrypto.ts'))).toBe(true)
  })

  it('tidak memakai Math.random', () => {
    expect(find(/Math\.random/)).toEqual([])
  })

  it('tidak memanggil console (tidak ada log kunci, DEK, KEK, atau data keuangan)', () => {
    expect(find(/\bconsole\s*\./)).toEqual([])
  })

  it('tidak menyentuh localStorage, sessionStorage, IndexedDB, cookie, atau Dexie', () => {
    expect(
      find(/localStorage|sessionStorage|indexedDB|document\.cookie|from\s+['"]dexie['"]/),
    ).toEqual([])
  })

  it('tidak mengimpor database, repository, atau service (inti kripto murni)', () => {
    expect(find(/from\s+['"]@\/core\/(database|repositories|services)/)).toEqual([])
  })

  it('tidak bergantung pada Node.js (node:*, Buffer, require)', () => {
    expect(find(/from\s+['"]node:|\bBuffer\b|\brequire\s*\(/)).toEqual([])
  })

  it('tidak memanggil exportKey (DEK dan KEK tidak pernah diekspor oleh aplikasi)', () => {
    expect(find(/\.exportKey\s*\(/)).toEqual([])
  })
})
