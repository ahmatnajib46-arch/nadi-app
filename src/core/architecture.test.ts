import { describe, expect, it } from 'vitest'

/**
 * Menjaga pemisahan layer (Blueprint 2.3): UI dan service tidak boleh mengakses database
 * atau Dexie secara langsung. Pengecekan dilakukan pada teks sumber (import statis).
 *
 * Catatan: argumen `import.meta.glob` harus literal (analisis statis Vite).
 */
type Sources = Record<string, string>

const features: Sources = import.meta.glob<string>(
  ['/src/features/**/*.{ts,tsx}', '!/src/**/*.test.{ts,tsx}'],
  { query: '?raw', import: 'default', eager: true },
)
const shell: Sources = import.meta.glob<string>(
  ['/src/shell/**/*.{ts,tsx}', '!/src/**/*.test.{ts,tsx}'],
  { query: '?raw', import: 'default', eager: true },
)
const shared: Sources = import.meta.glob<string>(
  ['/src/shared/**/*.{ts,tsx}', '!/src/**/*.test.{ts,tsx}'],
  { query: '?raw', import: 'default', eager: true },
)
const app: Sources = import.meta.glob<string>(
  ['/src/app/**/*.{ts,tsx}', '!/src/**/*.test.{ts,tsx}'],
  { query: '?raw', import: 'default', eager: true },
)
const stores: Sources = import.meta.glob<string>(
  ['/src/stores/**/*.{ts,tsx}', '!/src/**/*.test.{ts,tsx}'],
  { query: '?raw', import: 'default', eager: true },
)
const types: Sources = import.meta.glob<string>(
  ['/src/types/**/*.ts', '!/src/**/*.test.{ts,tsx}'],
  { query: '?raw', import: 'default', eager: true },
)
/** Seluruh service kecuali titik rakit `index.ts`. */
const services: Sources = import.meta.glob<string>(
  ['/src/core/services/*.ts', '!/src/core/services/index.ts', '!/src/**/*.test.{ts,tsx}'],
  { query: '?raw', import: 'default', eager: true },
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

  it('model domain (types) tidak bergantung pada Dexie', () => {
    expect(Object.keys(types).length).toBeGreaterThan(0)
    expect(violations(types, /^dexie$/)).toEqual([])
  })
})
