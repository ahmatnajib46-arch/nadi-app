import { describe, expect, it } from 'vitest'

import { PDF_UNSUPPORTED_NOTICE, renderReportPdf, type PdfReport, type PdfRow } from './exportPdf'

const decode = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes)
/** Teks pada operator Tj, apa adanya (tanda lolos `\` masih ada). */
const rawTextsOf = (pdf: string) =>
  [...pdf.matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map((match) => match[1])
const textsOf = (pdf: string) => rawTextsOf(pdf).map((text) => text.replace(/\\(.)/g, '$1'))

const report = (rows: PdfRow[], overrides: Partial<PdfReport> = {}): PdfReport => ({
  title: 'Laporan Keuangan NADI',
  summary: [
    ['Periode', 'Januari 2026'],
    ['Total pemasukan', 'Rp5.000.000'],
  ],
  tableTitle: `Daftar transaksi (${rows.length})`,
  header: ['Tanggal', 'Nama', 'Kategori', 'Nominal'],
  rows,
  footer: 'Dibuat 20/02/2026 10:00 (Asia/Jakarta)',
  ...overrides,
})

/** Merender laporan lalu mengembalikan isi PDF (teks latin1) dan penanda karakter diganti. */
function render(rows: PdfRow[], overrides: Partial<PdfReport> = {}) {
  const { data, hasUnsupportedCharacters } = renderReportPdf(report(rows, overrides))
  return { pdf: decode(data), hasUnsupportedCharacters }
}

const named = (name: string): PdfRow => ({
  cells: ['12/01/2026 09:00', name, 'Makanan', '-Rp1'],
})

const sampleRow = (index: number): PdfRow => ({
  cells: [
    `12/01/2026 09:${String(index % 60).padStart(2, '0')}`,
    `Kopi ${index}`,
    'Makanan',
    '-Rp25.000',
  ],
})

/** Memastikan setiap entri xref menunjuk tepat ke "n 0 obj" dan startxref menunjuk ke "xref". */
function expectConsistentXref(pdf: string) {
  const startxref = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(pdf)?.[1])
  expect(pdf.slice(startxref, startxref + 4)).toBe('xref')

  const entries = [...pdf.slice(startxref).matchAll(/^(\d{10}) 00000 n $/gm)]
  expect(entries.length).toBeGreaterThan(5)
  entries.forEach((entry, index) => {
    expect(pdf.slice(Number(entry[1])).startsWith(`${index + 1} 0 obj\n`)).toBe(true)
  })
  expect(pdf).toContain(`/Size ${entries.length + 1}`)
}

describe('renderReportPdf', () => {
  it('menghasilkan PDF yang valid: header, struktur xref konsisten, dan penutup', () => {
    const { pdf } = render([sampleRow(1)])

    expect(pdf.startsWith('%PDF-1.4\n')).toBe(true)
    expect(pdf.endsWith('%%EOF\n')).toBe(true)
    expect(pdf).toContain('/BaseFont /Helvetica ')
    expect(pdf).toContain('/Count 1')
    expectConsistentXref(pdf)
  })

  it('memuat judul, ringkasan, judul tabel, baris, dan footer', () => {
    const texts = textsOf(render([sampleRow(1)]).pdf)

    expect(texts).toEqual(
      expect.arrayContaining([
        'Laporan Keuangan NADI',
        'Periode',
        'Januari 2026',
        'Total pemasukan',
        'Rp5.000.000',
        'Daftar transaksi (1)',
        'Kopi 1',
        '-Rp25.000',
        'Halaman 1 dari 1',
      ]),
    )
  })

  it('membagi daftar panjang ke beberapa halaman dengan judul tabel berulang dan nomor halaman benar', () => {
    const { pdf } = render(Array.from({ length: 120 }, (_, index) => sampleRow(index)))

    const pageCount = Number(/\/Count (\d+)/.exec(pdf)?.[1])
    expect(pageCount).toBeGreaterThan(2)
    expect(pdf.match(/\/Type \/Page /g)).toHaveLength(pageCount)
    expect(pdf).toContain(`Halaman ${pageCount} dari ${pageCount}`)
    expect(textsOf(pdf).filter((text) => text === 'Kategori')).toHaveLength(pageCount)
    expect(textsOf(pdf)).toContain('Kopi 119')
    expectConsistentXref(pdf)
  })

  it('meloloskan tanda kurung dan garis miring terbalik pada teks', () => {
    const { pdf } = render([named('Beli (kopi) \\ teh')])

    expect(rawTextsOf(pdf)).toContain('Beli \\(kopi\\) \\\\ teh')
    expect(textsOf(pdf)).toContain('Beli (kopi) \\ teh')
  })

  it('memotong nama yang terlalu panjang dengan "..." agar tidak menimpa kolom lain', () => {
    const long = 'Nama sangat panjang '.repeat(20)

    const shown = textsOf(render([named(long)]).pdf).find((text) => text.startsWith('Nama sangat'))

    expect(shown?.endsWith('...')).toBe(true)
    expect(shown!.length).toBeLessThan(long.length)
  })

  it('menampilkan catatan kaki dan baris redup bila ada', () => {
    const { pdf } = render([{ ...sampleRow(1), muted: true }], { footnotes: ['* tidak dihitung'] })

    expect(textsOf(pdf)).toContain('* tidak dihitung')
    expect(pdf).toContain('0.45 g')
  })
})

describe('karakter yang tidak didukung Helvetica', () => {
  it('huruf Latin-1 dan tanda baca WinAnsi tampil apa adanya, tanpa penanda', () => {
    const { pdf, hasUnsupportedCharacters } = render([named('Café – “enak” €5')])

    expect(textsOf(pdf)).toContain('Café – “enak” €5')
    expect(hasUnsupportedCharacters).toBe(false)
    expect(textsOf(pdf).some((text) => text.includes('tidak didukung'))).toBe(false)
  })

  it('huruf berdiakritik di luar WinAnsi disederhanakan ke huruf dasar tanpa penanda', () => {
    const { pdf, hasUnsupportedCharacters } = render([named('Māori Čech Żaba Ångström Ñandú')])

    expect(textsOf(pdf)).toContain('Maori Cech Zaba Ångström Ñandú')
    expect(hasUnsupportedCharacters).toBe(false)
  })

  it('aksara lain dan emoji menjadi satu "?" per rangkaian dan laporan memuat catatannya', () => {
    const { pdf, hasUnsupportedCharacters } = render([named('Kopi 日本語 😀 👨‍👩‍👧 selesai')])
    const texts = textsOf(pdf)

    expect(texts).toContain('Kopi ? ? ? selesai')
    expect(hasUnsupportedCharacters).toBe(true)
    expect(texts).toContain(PDF_UNSUPPORTED_NOTICE)
  })

  it('karakter kendali menjadi spasi dan tanda gabung yatim dibuang tanpa penanda', () => {
    const { pdf, hasUnsupportedCharacters } = render([named('baris\nbaru\tx ́')])

    expect(textsOf(pdf)).toContain('baris baru x ')
    expect(hasUnsupportedCharacters).toBe(false)
  })

  it('tata letak tetap: nama panjang beraksara asing dipotong dan tidak merusak kolom lain', () => {
    const { pdf } = render([named(`${'日本語 abc '.repeat(40)}`)])
    const shown = textsOf(pdf).find((text) => text.startsWith('? abc'))

    expect(shown?.endsWith('...')).toBe(true)
    // Nama pada x=140; kolom berikutnya (kategori) mulai di x=345: teks harus muat di 200 pt.
    expect(/\/F1 9 Tf 140 \d+ Td/.test(pdf)).toBe(true)
    expect(shown!.length).toBeLessThan(60)
    expectConsistentXref(pdf)
  })

  it('judul dan ringkasan ikut disanitasi sehingga penanda tetap konsisten', () => {
    const { pdf, hasUnsupportedCharacters } = render([sampleRow(1)], {
      summary: [['Periode', 'Januari 日本 2026']],
    })

    expect(textsOf(pdf)).toContain('Januari ? 2026')
    expect(hasUnsupportedCharacters).toBe(true)
  })
})
