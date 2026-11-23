/**
 * Penulis PDF laporan (PRD 10.2), murni dan tanpa dependensi: teks saja dengan font bawaan
 * PDF (Helvetica, WinAnsi), A4 potret, tabel bertingkat halaman.
 *
 * shortcut: hanya karakter Latin-1 dan beberapa tanda baca WinAnsi yang tampil. Huruf
 * berdiakritik di luar itu diubah ke huruf dasarnya (ā → a); aksara lain dan emoji menjadi
 * satu "?" per rangkaian, dan laporan memuat catatan kaki serta mengabarkannya ke pemanggil
 * (`hasUnsupportedCharacters`). Upgrade dengan menanam font TrueType bila nama transaksi
 * sering bukan Latin.
 */

export const PDF_UNSUPPORTED_NOTICE =
  'Sebagian karakter tidak didukung PDF dan diganti “?”. Gunakan CSV untuk teks lengkap.'

export type PdfRow = {
  /** Tanggal, nama, kategori, nominal. */
  cells: [string, string, string, string]
  /** Ditampilkan redup (mis. tidak dihitung ke saldo). */
  muted?: boolean
}

export type PdfReport = {
  title: string
  /** Pasangan label dan nilai untuk ringkasan di atas tabel. */
  summary: ReadonlyArray<readonly [label: string, value: string]>
  tableTitle: string
  header: readonly [string, string, string, string]
  rows: readonly PdfRow[]
  /** Catatan kaki di akhir daftar (mis. arti tanda bintang), satu baris per butir. */
  footnotes?: readonly string[]
  /** Teks kiri bawah setiap halaman. */
  footer: string
}

const PAGE_WIDTH = 595
const PAGE_HEIGHT = 842
const MARGIN = 40
const BOTTOM = 60
const ROW_HEIGHT = 15
const TABLE_SIZE = 9
/** Posisi kolom: tanggal, nama, kategori (kiri), nominal (rata kanan pada RIGHT_EDGE). */
const COLUMN_X = [MARGIN, 140, 345] as const
const COLUMN_WIDTH = [95, 200, 105] as const
const RIGHT_EDGE = PAGE_WIDTH - MARGIN

/** Lebar glyph Helvetica (per 1000 em) untuk ASCII 32..126. */
const HELVETICA_WIDTHS = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556,
  556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667,
  611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667,
  667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500,
  222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
]

const WIN_ANSI_EXTRA: Record<string, number> = {
  '€': 0x80,
  '…': 0x85,
  '‘': 0x91,
  '’': 0x92,
  '“': 0x93,
  '”': 0x94,
  '•': 0x95,
  '–': 0x96,
  '—': 0x97,
}

function isSupported(char: string): boolean {
  const code = char.codePointAt(0) ?? 0
  return (
    (code >= 32 && code <= 126) ||
    (code >= 160 && code <= 255) ||
    WIN_ANSI_EXTRA[char] !== undefined
  )
}

/**
 * Menyiapkan teks agar seluruhnya dapat ditampilkan font WinAnsi. Karakter kendali menjadi
 * spasi, tanda gabung tanpa huruf dasar dibuang, huruf berdiakritik diganti huruf dasarnya,
 * dan sisanya menjadi satu "?" per rangkaian (`state.replaced` menandainya).
 */
function sanitize(text: string, state: { replaced: boolean }): string {
  let out = ''
  let inRun = false
  for (const char of text.normalize('NFC')) {
    const code = char.codePointAt(0) ?? 0
    const base = Array.from(char.normalize('NFD'))[0]
    if (code < 32 || code === 127) {
      out += ' '
      inRun = false
    } else if (isSupported(char)) {
      out += char
      inRun = false
    } else if (/^\p{M}$/u.test(char)) {
      // Tanda gabung yang tersisa tidak punya glyph sendiri: dibuang.
    } else if (base !== char && isSupported(base)) {
      out += base
      inRun = false
    } else {
      if (!inRun) out += '?'
      inRun = true
      state.replaced = true
    }
  }
  return out
}

/** String yang sudah disanitasi menjadi string latin1 (satu karakter = satu byte WinAnsi). */
function toWinAnsi(text: string): string {
  let out = ''
  for (const char of text) {
    out += WIN_ANSI_EXTRA[char] !== undefined ? String.fromCharCode(WIN_ANSI_EXTRA[char]) : char
  }
  return out
}

/** Lebar ASCII dari tabel; huruf Latin-1 berdiakritik memakai lebar huruf dasarnya. */
function charWidth(char: string): number {
  const base = char.normalize('NFD')[0]
  const code = base.charCodeAt(0)
  return code >= 32 && code <= 126 ? HELVETICA_WIDTHS[code - 32] : 556
}

function textWidth(text: string, size: number): number {
  let total = 0
  for (const char of text) total += charWidth(char)
  return (total * size) / 1000
}

/** Memotong teks agar muat, diakhiri "..." bila terpotong. */
function fit(text: string, size: number, maxWidth: number): string {
  if (textWidth(text, size) <= maxWidth) return text
  let out = text
  while (out.length > 0 && textWidth(`${out}...`, size) > maxWidth) out = out.slice(0, -1)
  return `${out}...`
}

const escapePdf = (text: string) => text.replace(/[\\()]/g, '\\$&')
const num = (value: number) => String(Math.round(value * 100) / 100)

class Page {
  private readonly ops: string[] = []

  text(x: number, y: number, raw: string, size: number, bold = false, gray = 0) {
    const text = escapePdf(toWinAnsi(raw))
    this.ops.push(
      `${gray} g BT /${bold ? 'F2' : 'F1'} ${size} Tf ${num(x)} ${num(y)} Td (${text}) Tj ET`,
    )
  }

  rightText(rightX: number, y: number, raw: string, size: number, gray = 0) {
    this.text(rightX - textWidth(raw, size), y, raw, size, false, gray)
  }

  line(y: number) {
    this.ops.push(`0.75 G 0.5 w ${MARGIN} ${num(y)} m ${RIGHT_EDGE} ${num(y)} l S`)
  }

  content(): string {
    return this.ops.join('\n')
  }
}

/** Menyusun laporan menjadi berkas PDF (byte). */
export function renderReportPdf(input: PdfReport): {
  data: Uint8Array<ArrayBuffer>
  /** Ada karakter yang tidak dapat ditampilkan dan diganti "?" (sudah dicatat di PDF). */
  hasUnsupportedCharacters: boolean
} {
  const state = { replaced: false }
  const clean = (text: string) => sanitize(text, state)
  const report: PdfReport = {
    title: clean(input.title),
    summary: input.summary.map(([label, value]) => [clean(label), clean(value)] as const),
    tableTitle: clean(input.tableTitle),
    header: input.header.map(clean) as unknown as PdfReport['header'],
    rows: input.rows.map((row) => ({
      ...row,
      cells: row.cells.map(clean) as PdfRow['cells'],
    })),
    footnotes: (input.footnotes ?? []).map(clean),
    footer: clean(input.footer),
  }
  if (state.replaced) report.footnotes = [...(report.footnotes ?? []), PDF_UNSUPPORTED_NOTICE]

  const pages: Page[] = []
  let page = new Page()
  let y = PAGE_HEIGHT - MARGIN

  const drawTableHeader = () => {
    const [date, name, category, amount] = report.header
    page.text(COLUMN_X[0], y, date, TABLE_SIZE, true)
    page.text(COLUMN_X[1], y, name, TABLE_SIZE, true)
    page.text(COLUMN_X[2], y, category, TABLE_SIZE, true)
    page.text(RIGHT_EDGE - textWidth(amount, TABLE_SIZE), y, amount, TABLE_SIZE, true)
    y -= 5
    page.line(y)
    y -= ROW_HEIGHT - 3
  }

  const ensureRoom = (needed: number, repeatHeader: boolean) => {
    if (y - needed >= BOTTOM) return
    pages.push(page)
    page = new Page()
    y = PAGE_HEIGHT - MARGIN
    if (repeatHeader) drawTableHeader()
  }

  page.text(MARGIN, y - 14, report.title, 18, true)
  y -= 42

  for (const [label, value] of report.summary) {
    page.text(MARGIN, y, label, 11, false, 0.35)
    page.text(190, y, value, 11, true)
    y -= 18
  }

  y -= 14
  page.text(MARGIN, y, report.tableTitle, 12, true)
  y -= 20
  drawTableHeader()

  for (const row of report.rows) {
    ensureRoom(ROW_HEIGHT, true)
    const gray = row.muted ? 0.45 : 0
    const [date, name, category, amount] = row.cells
    page.text(COLUMN_X[0], y, fit(date, TABLE_SIZE, COLUMN_WIDTH[0]), TABLE_SIZE, false, gray)
    page.text(COLUMN_X[1], y, fit(name, TABLE_SIZE, COLUMN_WIDTH[1]), TABLE_SIZE, false, gray)
    page.text(COLUMN_X[2], y, fit(category, TABLE_SIZE, COLUMN_WIDTH[2]), TABLE_SIZE, false, gray)
    page.rightText(RIGHT_EDGE, y, amount, TABLE_SIZE, gray)
    y -= ROW_HEIGHT
  }

  report.footnotes?.forEach((footnote, index) => {
    ensureRoom(ROW_HEIGHT + 6, false)
    y -= index === 0 ? 6 : 0
    page.text(MARGIN, y, footnote, 8, false, 0.35)
    y -= 12
  })
  pages.push(page)

  pages.forEach((current, index) => {
    current.text(MARGIN, 28, fit(report.footer, 8, 380), 8, false, 0.35)
    current.rightText(RIGHT_EDGE, 28, `Halaman ${index + 1} dari ${pages.length}`, 8, 0.35)
  })

  return {
    data: assemble(
      pages.map((current) => current.content()),
      report.title,
    ),
    hasUnsupportedCharacters: state.replaced,
  }
}

/** Objek PDF: 1 katalog, 2 daftar halaman, 3-4 font, 5 info, lalu pasangan halaman/isi. */
function assemble(contents: string[], title: string): Uint8Array<ArrayBuffer> {
  const pageObject = (index: number) => 6 + index * 2
  const objects: string[] = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${contents.map((_, i) => `${pageObject(i)} 0 R`).join(' ')}] /Count ${contents.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    `<< /Title (${escapePdf(toWinAnsi(title))}) /Producer (NADI) >>`,
  ]
  contents.forEach((content, index) => {
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${pageObject(index) + 1} 0 R >>`,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    )
  })

  let out = '%PDF-1.4\n%âãÏÓ\n'
  const offsets: number[] = []
  objects.forEach((body, index) => {
    offsets.push(out.length)
    out += `${index + 1} 0 obj\n${body}\nendobj\n`
  })

  const xrefOffset = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const offset of offsets) out += `${String(offset).padStart(10, '0')} 00000 n \n`
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`

  const bytes = new Uint8Array(out.length)
  for (let i = 0; i < out.length; i += 1) bytes[i] = out.charCodeAt(i) & 0xff
  return bytes
}
