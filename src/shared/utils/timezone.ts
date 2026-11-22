/**
 * Utilitas zona waktu IANA tanpa dependency (memakai `Intl`).
 *
 * Konsep: "tanggal" adalah tanggal kalender pada zona waktu tertentu. Awal hari pada zona
 * itu adalah INSTAN pertama yang tanggal kalendernya sudah mencapai tanggal tersebut.
 * Definisi ini benar pula untuk hari dengan transisi DST, termasuk zona yang
 * melewatkan tengah malam saat DST dimulai.
 */

export type CalendarDate = { year: number; month: number; day: number }

export function getDeviceTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone
}

/**
 * Memvalidasi dan menormalkan nama zona waktu IANA (mis. `asia/jakarta` → `Asia/Jakarta`).
 * Format offset seperti `+07:00` ditolak walau diterima `Intl`, karena bukan nama IANA.
 *
 * @throws RangeError jika tidak valid.
 */
export function normalizeTimeZone(value: unknown): string {
  const name = typeof value === 'string' ? value.trim() : ''
  if (name === '' || /^[+-]/.test(name)) {
    throw new RangeError(`Zona waktu IANA tidak valid: "${String(value)}".`)
  }

  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: name }).resolvedOptions().timeZone
  } catch {
    throw new RangeError(`Zona waktu IANA tidak valid: "${name}".`)
  }
}

/** Kunci tanggal kalender (yyyymmdd) dari sebuah instan pada zona waktu tertentu. */
function createDateKey(timeZone: string): (instant: number) => number {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  })

  return (instant) => {
    let year = 0
    let month = 0
    let day = 0
    for (const part of formatter.formatToParts(new Date(instant))) {
      if (part.type === 'year') year = Number(part.value)
      else if (part.type === 'month') month = Number(part.value)
      else if (part.type === 'day') day = Number(part.value)
    }
    return year * 10_000 + month * 100 + day
  }
}

const HOUR_MS = 3_600_000
const DAY_MS = 24 * HOUR_MS

/**
 * Instan pertama yang kunci tanggalnya >= `target`, dicari dengan pencarian biner atas
 * fungsi "tanggal kalender" yang tidak menurun terhadap waktu (tidak bergantung pada
 * asumsi offset tetap, sehingga aman untuk DST).
 *
 * Prasyarat: dateKeyAt(low) < target <= dateKeyAt(high).
 */
function firstInstantReaching(
  dateKeyAt: (instant: number) => number,
  target: number,
  low: number,
  high: number,
  timeZone: string,
): Date {
  if (dateKeyAt(low) >= target || dateKeyAt(high) < target) {
    throw new RangeError(`Tidak dapat menentukan batas tanggal pada zona waktu "${timeZone}".`)
  }

  while (high - low > 1) {
    const middle = low + Math.floor((high - low) / 2)
    if (dateKeyAt(middle) >= target) high = middle
    else low = middle
  }

  return new Date(high)
}

/** Instan pertama pada hari kalender yang memuat `instant` menurut `timeZone`. */
export function startOfDayInTimeZone(instant: Date, timeZone: string): Date {
  const dateKeyAt = createDateKey(timeZone)
  const end = instant.getTime()

  return firstInstantReaching(dateKeyAt, dateKeyAt(end), end - 2 * DAY_MS, end, timeZone)
}

/**
 * Rentang bulan kalender yang memuat `instant` menurut `timeZone`: `start` adalah instan
 * pertama bulan itu, `end` adalah instan pertama bulan berikutnya (eksklusif).
 */
export function getMonthRangeInTimeZone(
  instant: Date,
  timeZone: string,
): { start: Date; end: Date } {
  const dateKeyAt = createDateKey(timeZone)
  const at = instant.getTime()
  const key = dateKeyAt(at)
  const year = Math.floor(key / 10_000)
  const month = Math.floor((key % 10_000) / 100)

  const startKey = year * 10_000 + month * 100 + 1
  const nextYear = month === 12 ? year + 1 : year
  const nextMonth = month === 12 ? 1 : month + 1
  const endKey = nextYear * 10_000 + nextMonth * 100 + 1

  return {
    start: firstInstantReaching(dateKeyAt, startKey, at - 32 * DAY_MS, at, timeZone),
    end: firstInstantReaching(dateKeyAt, endKey, at, at + 32 * DAY_MS, timeZone),
  }
}

/** Tanggal kalender dari sebuah instan pada zona waktu tertentu. */
export function getCalendarDate(instant: Date, timeZone: string): CalendarDate {
  const key = createDateKey(timeZone)(instant.getTime())
  return {
    year: Math.floor(key / 10_000),
    month: Math.floor((key % 10_000) / 100),
    day: key % 100,
  }
}

const pad = (value: number, length = 2) => String(value).padStart(length, '0')

/** Nilai untuk `<input type="date">` (yyyy-mm-dd) dari sebuah instan pada zona waktu. */
export function toDateInputValue(instant: Date, timeZone: string): string {
  const { year, month, day } = getCalendarDate(instant, timeZone)
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`
}

/** Mengurai nilai `<input type="date">`; null jika bukan tanggal kalender yang valid. */
export function parseDateInputValue(value: string): CalendarDate | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return null

  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const check = new Date(Date.UTC(year, month - 1, day))
  const valid =
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  return valid ? { year, month, day } : null
}

/** Mengurai nilai `<input type="time">` (HH:mm); null jika tidak valid. */
export function parseTimeInputValue(value: string): { hour: number; minute: number } | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value)
  if (!match) return null

  const [hour, minute] = [Number(match[1]), Number(match[2])]
  return hour <= 23 && minute <= 59 ? { hour, minute } : null
}

/** Nilai `<input type="time">` (HH:mm) dari sebuah instan pada zona waktu. */
export function toTimeInputValue(instant: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant)
  const hour = parts.find((part) => part.type === 'hour')?.value ?? '00'
  const minute = parts.find((part) => part.type === 'minute')?.value ?? '00'
  return `${hour}:${minute}`
}

/**
 * Instan untuk waktu dinding (tanggal + jam + menit) pada zona waktu tertentu.
 * Pada jam yang tidak ada (celah DST) hasilnya bergeser ke jam valid terdekat.
 */
export function zonedTimeToInstant(
  date: CalendarDate,
  hour: number,
  minute: number,
  timeZone: string,
): Date {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    hourCycle: 'h23',
  })

  const offsetAt = (instant: number): number => {
    const values: Record<string, number> = {}
    for (const part of formatter.formatToParts(new Date(instant))) {
      if (part.type !== 'literal') values[part.type] = Number(part.value)
    }
    const wallAsUtc = Date.UTC(
      values.year,
      values.month - 1,
      values.day,
      values.hour,
      values.minute,
      values.second,
    )
    return wallAsUtc - Math.floor(instant / 1000) * 1000
  }

  const wallAsUtc = Date.UTC(date.year, date.month - 1, date.day, hour, minute)
  const firstGuess = wallAsUtc - offsetAt(wallAsUtc)
  return new Date(wallAsUtc - offsetAt(firstGuess))
}
