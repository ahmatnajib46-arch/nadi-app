import { describe, expect, it } from 'vitest'

/**
 * Menjaga pemisahan layer (Blueprint 2.3): UI dan service tidak boleh mengakses database
 * atau Dexie secara langsung. Pengecekan dilakukan pada teks sumber (import statis).
 *
 * Catatan:
 * - Argumen `import.meta.glob` harus literal (analisis statis Vite).
 * - Berkas test dikecualikan lewat penyaringan di kode (`withoutTests`), karena pola negasi
 *   glob terbukti tidak andal untuk berkas test; test boleh mengimpor apa saja.
 */
type Sources = Record<string, string>

const TEST_FILE = /\.test\.tsx?$/

function withoutTests(files: Sources): Sources {
  return Object.fromEntries(Object.entries(files).filter(([path]) => !TEST_FILE.test(path)))
}

const features: Sources = withoutTests(
  import.meta.glob<string>('/src/features/**/*.{ts,tsx}', {
    query: '?raw',
    import: 'default',
    eager: true,
  }),
)
const shell: Sources = withoutTests(
  import.meta.glob<string>('/src/shell/**/*.{ts,tsx}', {
    query: '?raw',
    import: 'default',
    eager: true,
  }),
)
const shared: Sources = withoutTests(
  import.meta.glob<string>('/src/shared/**/*.{ts,tsx}', {
    query: '?raw',
    import: 'default',
    eager: true,
  }),
)
const app: Sources = withoutTests(
  import.meta.glob<string>('/src/app/**/*.{ts,tsx}', {
    query: '?raw',
    import: 'default',
    eager: true,
  }),
)
const stores: Sources = withoutTests(
  import.meta.glob<string>('/src/stores/**/*.{ts,tsx}', {
    query: '?raw',
    import: 'default',
    eager: true,
  }),
)
const types: Sources = withoutTests(
  import.meta.glob<string>('/src/types/**/*.ts', {
    query: '?raw',
    import: 'default',
    eager: true,
  }),
)
/** Seluruh service kecuali titik rakit `index.ts`. */
const services: Sources = Object.fromEntries(
  Object.entries(
    withoutTests(
      import.meta.glob<string>('/src/core/services/*.ts', {
        query: '?raw',
        import: 'default',
        eager: true,
      }),
    ),
  ).filter(([path]) => !path.endsWith('/services/index.ts')),
)

function importsOf(source: string): string[] {
  return [...source.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((match) => match[1])
}

function violations(files: Sources, forbidden: RegExp): string[] {
  return Object.entries(files)
    .filter(([, source]) => importsOf(source).some((specifier) => forbidden.test(specifier)))
    .map(([path]) => path)
}

const UI_FORBIDDEN = /^(dexie|@\/core\/database|@\/core\/repositories)(\/|$)/
const SERVICE_FORBIDDEN = /^(dexie|@\/core\/database)(\/|$)/

describe('Pemisahan layer', () => {
  it('penyaring berkas test bekerja (tidak ada berkas test di daftar yang diperiksa)', () => {
    const all = [...Object.keys(features), ...Object.keys(services), ...Object.keys(shared)]

    expect(all.some((path) => TEST_FILE.test(path))).toBe(false)
  })

  it.each([
    ['features', features],
    ['shell', shell],
    ['shared', shared],
    ['app', app],
    ['stores', stores],
  ])('UI (%s) tidak mengimpor Dexie, database, atau repository', (_name, files) => {
    expect(Object.keys(files).length).toBeGreaterThan(0)
    expect(violations(files, UI_FORBIDDEN)).toEqual([])
  })

  it('service tidak mengimpor Dexie atau modul database (kecuali titik rakit index.ts)', () => {
    expect(Object.keys(services).length).toBeGreaterThan(0)
    expect(violations(services, SERVICE_FORBIDDEN)).toEqual([])
  })

  it('parser dan deteksi duplikat bersifat murni (tanpa akses data)', () => {
    const pure = Object.entries(services).filter(([path]) =>
      /\/(transactionParser|duplicateDetection)\.ts$/.test(path),
    )

    expect(pure).toHaveLength(2)
    for (const [, source] of pure) {
      expect(
        importsOf(source).some((specifier) => /repositories|database|dexie/.test(specifier)),
      ).toBe(false)
    }
  })

  it('model domain (types) tidak bergantung pada Dexie', () => {
    expect(Object.keys(types).length).toBeGreaterThan(0)
    expect(violations(types, /^dexie$/)).toEqual([])
  })
})
