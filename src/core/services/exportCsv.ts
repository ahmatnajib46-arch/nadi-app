/** Satu baris CSV transaksi (PRD 10.1). Semua teks sudah siap tampil. */
export type CsvTransactionRow = {
  /** `DD/MM/YYYY HH:mm` pada zona waktu profil. */
  date: string
  name: string
  type: string
  category: string
  /** Integer rupiah, ditulis polos agar dapat dijumlahkan di spreadsheet. */
  amount: number
  notes: string
  source: string
}

const HEADER = ['Tanggal', 'Nama', 'Jenis', 'Kategori', 'Nominal', 'Catatan', 'Sumber']
const BOM = '﻿'

/**
 * Teks yang diawali `= + - @` (atau tab/CR) dibaca spreadsheet sebagai rumus. Diberi awalan
 * apostrof agar tidak dieksekusi (CSV injection); nama atau catatan pengguna tidak tepercaya.
 */
function safeText(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
}

/**
 * Pemisah kolom: titik koma. Aplikasi memakai format id-ID (desimal koma, PRD 9.3), dan di
 * wilayah seperti itu Excel memakai titik koma sebagai pemisah daftar sehingga CSV berkoma
 * terbuka sebagai satu kolom. Google Sheets dan LibreOffice mendeteksinya otomatis.
 * shortcut: tanpa baris `sep=;`, karena baris itu tampil sebagai data di aplikasi selain Excel;
 * Excel berlokal Inggris perlu Data > From Text/CSV bila kolom tidak terpisah.
 */
export const CSV_DELIMITER = ';'

function escapeCell(value: string): string {
  return value.includes(CSV_DELIMITER) || /["\r\n]/.test(value)
    ? `"${value.replace(/"/g, '""')}"`
    : value
}

/** CSV (RFC 4180, CRLF) berawalan BOM UTF-8 agar Excel membaca huruf Indonesia dengan benar. */
export function buildCsv(rows: readonly CsvTransactionRow[]): string {
  const lines = [HEADER.map(escapeCell).join(CSV_DELIMITER)]
  for (const row of rows) {
    lines.push(
      [
        row.date,
        safeText(row.name),
        row.type,
        safeText(row.category),
        String(row.amount),
        safeText(row.notes),
        row.source,
      ]
        .map(escapeCell)
        .join(CSV_DELIMITER),
    )
  }
  return `${BOM}${lines.join('\r\n')}\r\n`
}
