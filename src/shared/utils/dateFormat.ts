/** Pemformat tanggal/waktu untuk tampilan (bahasa Indonesia), selalu pada zona waktu eksplisit. */

/** Contoh: `Senin, 12 Januari 2026` */
export function formatLongDate(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('id-ID', {
    timeZone,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(instant)
}

/** Contoh: `12 Jan 2026` */
export function formatShortDate(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('id-ID', {
    timeZone,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(instant)
}

/** Format tanggal PRD 9.3. Contoh: `12/01/2026` */
export function formatNumericDate(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(instant)
}

/** Contoh: `Januari 2026` */
export function formatMonthYear(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('id-ID', { timeZone, month: 'long', year: 'numeric' }).format(
    instant,
  )
}

/** Contoh: `09:30` (24 jam) */
export function formatTime(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(instant)
}
