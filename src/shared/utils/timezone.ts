/**
 * Utilitas zona waktu IANA tanpa dependency (memakai `Intl`).
 *
 * Konsep: "tanggal" adalah tanggal kalender pada zona waktu tertentu. Awal hari pada zona
 * itu adalah INSTAN pertama yang tanggal kalendernya sudah mencapai tanggal tersebut.
 * Definisi ini benar pula untuk hari dengan transisi DST, termasuk zona yang
 * melewatkan tengah malam saat DST dimulai.
 */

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

/**
 * Instan pertama pada hari kalender yang memuat `instant` menurut `timeZone`.
 *
 * Dicari dengan pencarian biner atas fungsi "tanggal kalender" yang tidak menurun terhadap
 * waktu, sehingga tidak bergantung pada asumsi offset tetap (aman untuk DST).
 */
export function startOfDayInTimeZone(instant: Date, timeZone: string): Date {
  const dateKeyAt = createDateKey(timeZone)
  const end = instant.getTime()
  const target = dateKeyAt(end)

  // Invarian: dateKeyAt(low) < target <= dateKeyAt(high)
  let low = end - 48 * HOUR_MS
  let high = end
  if (dateKeyAt(low) >= target) {
    throw new RangeError(`Tidak dapat menentukan awal hari pada zona waktu "${timeZone}".`)
  }

  while (high - low > 1) {
    const middle = low + Math.floor((high - low) / 2)
    if (dateKeyAt(middle) >= target) high = middle
    else low = middle
  }

  return new Date(high)
}
