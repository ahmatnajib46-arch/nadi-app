import { describe, expect, it } from 'vitest'

import { buildCsv, CSV_DELIMITER, type CsvTransactionRow } from './exportCsv'

const row = (overrides: Partial<CsvTransactionRow> = {}): CsvTransactionRow => ({
  date: '12/01/2026 09:00',
  name: 'Kopi',
  type: 'Pengeluaran',
  category: 'Makanan',
  amount: 25_000,
  notes: '',
  source: 'Manual',
  ...overrides,
})

const withoutBom = (csv: string) => (csv.startsWith('﻿') ? csv.slice(1) : csv)
const lines = (csv: string) => withoutBom(csv).split('\r\n')

/**
 * Pembaca CSV RFC 4180 minimal dengan pemisah yang dapat dipilih. Meniru cara spreadsheet
 * memisahkan kolom, sehingga jumlah kolom per baris dapat diperiksa tanpa Excel.
 */
function parseCsv(csv: string, delimiter: string): string[][] {
  const rows: string[][] = []
  let field = ''
  let current: string[] = []
  let quoted = false
  const text = withoutBom(csv)

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"'
        i += 1
      } else if (char === '"') quoted = false
      else field += char
    } else if (char === '"') quoted = true
    else if (char === delimiter) {
      current.push(field)
      field = ''
    } else if (char === '\r' && text[i + 1] === '\n') {
      current.push(field)
      rows.push(current)
      field = ''
      current = []
      i += 1
    } else field += char
  }
  return rows
}

describe('buildCsv', () => {
  it('berawalan BOM UTF-8, memakai CRLF, dan memiliki kolom sesuai PRD 10.1', () => {
    const csv = buildCsv([row()])

    expect(csv.charCodeAt(0)).toBe(0xfeff)
    expect(lines(csv)).toEqual([
      'Tanggal;Nama;Jenis;Kategori;Nominal;Catatan;Sumber',
      '12/01/2026 09:00;Kopi;Pengeluaran;Makanan;25000;;Manual',
      '',
    ])
  })

  it('tanpa data hanya berisi baris judul', () => {
    expect(lines(buildCsv([]))).toEqual(['Tanggal;Nama;Jenis;Kategori;Nominal;Catatan;Sumber', ''])
  })

  it('mengutip sel berisi pemisah, tanda kutip, dan baris baru; koma biasa tidak perlu dikutip', () => {
    const csv = buildCsv([row({ name: 'Nasi; ayam', notes: 'kata "enak"\nlagi' })])

    expect(csv).toContain('"Nasi; ayam"')
    expect(csv).toContain('"kata ""enak""\nlagi"')
    expect(buildCsv([row({ name: 'Nasi, ayam' })])).toContain(';Nasi, ayam;')
  })

  it('menetralkan teks yang dibaca spreadsheet sebagai rumus', () => {
    const csv = buildCsv([
      row({ name: '=SUM(1,2)', category: '+cmd', notes: '@x' }),
      row({ name: '-5 refund' }),
    ])

    expect(csv).toContain(";'=SUM(1,2);")
    expect(csv).toContain(";'+cmd;")
    expect(csv).toContain(";'@x;")
    expect(csv).toContain(";'-5 refund;")
  })

  it('nominal ditulis sebagai bilangan bulat polos tanpa pemisah ribuan atau Rp', () => {
    expect(lines(buildCsv([row({ amount: 1_234_567 })]))[1]).toContain(';1234567;')
  })
})

describe('pemisahan kolom (kompatibilitas spreadsheet)', () => {
  const awkward = [
    row(),
    row({ name: 'a;b', category: 'c,d', notes: 'x;y "z"' }),
    row({ name: 'baris\nbaru', notes: ';;;' }),
    row({ name: '=1+1', notes: ',,,' }),
  ]

  it('pemisah titik koma: setiap baris terbaca tepat 7 kolom dengan isi utuh', () => {
    expect(CSV_DELIMITER).toBe(';')

    const parsed = parseCsv(buildCsv(awkward), CSV_DELIMITER)

    expect(parsed).toHaveLength(awkward.length + 1)
    for (const fields of parsed) expect(fields).toHaveLength(7)
    expect(parsed[2].slice(1, 6)).toEqual(['a;b', 'Pengeluaran', 'c,d', '25000', 'x;y "z"'])
    expect(parsed[3][1]).toBe('baris\nbaru')
    expect(parsed[3][5]).toBe(';;;')
    expect(parsed[4][1]).toBe("'=1+1")
    expect(parsed[4][5]).toBe(',,,')
  })

  it('pembaca berpemisah koma melihat baris sebagai satu kolom: alasan pemisah dipilih sesuai lokal id-ID', () => {
    const parsed = parseCsv(buildCsv([row()]), ',')

    expect(parsed[1]).toHaveLength(1)
  })
})
