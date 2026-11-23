import {
  getCalendarDate,
  toTimeInputValue,
  zonedTimeToInstant,
  type CalendarDate,
} from '@/shared/utils/timezone'
import { FALLBACK_CATEGORY_IDS, type Category, type TransactionType } from '@/types/finance'

/**
 * Parser transaksi bahasa sehari-hari (PRD 4.4 dan 5.3): rule-based, lokal, offline, tanpa
 * AI generatif. Parser hanya MENGEMBALIKAN data sementara; tidak pernah menyimpan apa pun.
 *
 * Kategori selalu berasal dari daftar kategori yang diberikan (database lewat
 * CategoryService). Kamus kata kunci di bawah hanya memetakan kata → NAMA kategori yang
 * kemudian dicocokkan dengan kategori yang benar-benar ada; kata kunci untuk kategori yang
 * tidak ada/nonaktif diabaikan, dan nama kategori buatan pengguna dikenali langsung.
 */

// ---------- Tipe ----------

export type ParseContext = {
  /** Waktu saat ini (default tanggal dan jam bila tidak disebutkan). */
  now: Date
  /** Zona waktu IANA profil: menentukan "hari ini", "kemarin", dan jam default. */
  timeZone: string
  /** Kategori yang tersedia; hanya yang aktif yang dipakai. */
  categories: readonly Category[]
}

export type ParseIssue =
  | { code: 'empty-input' }
  /** Nominal tidak ditemukan atau tidak yakin (mis. hanya angka kecil tanpa satuan). */
  | { code: 'amount-missing'; weakNumbers: string[] }
  /** Beberapa nominal berbeda ditemukan; pengguna harus memilih. */
  | { code: 'amount-multiple'; candidates: number[] }
  | { code: 'type-ambiguous' }
  | { code: 'name-missing' }
  /** Jenis diketahui tetapi tidak ada kategori yang cocok maupun kategori cadangan aktif. */
  | { code: 'category-missing' }

export type CategorySource = 'name' | 'keyword' | 'fallback' | 'none'

export type ParsedTransaction = {
  name: string
  /** Integer rupiah > 0, atau null bila belum jelas. */
  amount: number | null
  /** Semua nominal kuat yang ditemukan (untuk dipilih pengguna bila lebih dari satu). */
  amountCandidates: number[]
  /** null = ambigu/belum jelas. */
  type: TransactionType | null
  category: Category | null
  categorySource: CategorySource
  transactionDate: Date
  /** 'explicit' bila pengguna menyebut tanggal dan/atau jam. */
  dateSource: 'default' | 'explicit'
  issues: ParseIssue[]
  /**
   * Semua informasi wajib (nama, nominal, jenis, kategori) terisi. Hasil yang lengkap pun
   * tetap harus dikonfirmasi pengguna sebelum disimpan.
   */
  isComplete: boolean
}

// ---------- Kamus ----------

/** Kata kerja/penanda eksplisit jenis transaksi (lebih kuat daripada kata kunci kategori). */
const INCOME_WORDS = [
  'dapat',
  'dapet',
  'terima',
  'diterima',
  'menerima',
  'nerima',
  'dikasih',
  'gajian',
  'jual',
  'jualan',
  'menjual',
  'terjual',
  'uang masuk',
  'dana masuk',
  'transfer masuk',
  'saldo masuk',
  'pemasukan',
  'pendapatan',
  'income',
  'cashback',
  'refund',
]

const EXPENSE_WORDS = [
  'beli',
  'membeli',
  'bayar',
  'membayar',
  'bayarin',
  'belanja',
  'makan',
  'minum',
  'isi',
  'topup',
  'top up',
  'traktir',
  'donasi',
  'sedekah',
  'jajan',
  'cicil',
  'sewa',
  'langganan',
  'pengeluaran',
  'uang keluar',
  'dana keluar',
]

/** Kata kunci → nama kategori bawaan (PRD 9.2) beserta jenisnya. */
const CATEGORY_HINTS: ReadonlyArray<{
  category: string
  type: TransactionType
  keywords: readonly string[]
}> = [
  {
    category: 'Gaji',
    type: 'income',
    keywords: ['gaji', 'gajian', 'salary', 'upah', 'thr', 'bonus'],
  },
  {
    category: 'Freelance',
    type: 'income',
    keywords: ['freelance', 'freelancer', 'proyek', 'project', 'honor', 'fee'],
  },
  {
    category: 'Bisnis',
    type: 'income',
    keywords: ['jualan', 'dagang', 'usaha', 'bisnis', 'omzet', 'laba', 'untung', 'penjualan'],
  },
  {
    category: 'Investasi',
    type: 'income',
    keywords: [
      'dividen',
      'saham',
      'reksadana',
      'bunga',
      'deposito',
      'kripto',
      'crypto',
      'investasi',
    ],
  },
  {
    category: 'Hadiah',
    type: 'income',
    keywords: ['hadiah', 'kado', 'angpao', 'angpau', 'hibah'],
  },
  {
    category: 'Makanan',
    type: 'expense',
    keywords: [
      'makan',
      'makanan',
      'minum',
      'minuman',
      'kopi',
      'teh',
      'sarapan',
      'bakso',
      'nasi',
      'ayam',
      'mie',
      'mi ayam',
      'snack',
      'camilan',
      'jajan',
      'kafe',
      'cafe',
      'resto',
      'restoran',
      'warteg',
      'boba',
      'jus',
      'roti',
      'gofood',
      'grabfood',
      'shopeefood',
    ],
  },
  {
    category: 'Transportasi',
    type: 'expense',
    keywords: [
      'bensin',
      'bbm',
      'pertamax',
      'pertalite',
      'solar',
      'parkir',
      'tol',
      'ojek',
      'ojol',
      'gojek',
      'grab',
      'taksi',
      'taxi',
      'angkot',
      'bus',
      'busway',
      'transjakarta',
      'kereta',
      'krl',
      'mrt',
      'lrt',
      'tiket kereta',
      'servis motor',
      'servis mobil',
    ],
  },
  {
    category: 'Belanja',
    type: 'expense',
    keywords: [
      'belanja',
      'baju',
      'sepatu',
      'tas',
      'kosmetik',
      'skincare',
      'shopee',
      'tokopedia',
      'lazada',
      'indomaret',
      'alfamart',
      'supermarket',
      'minimarket',
      'elektronik',
      'perabot',
    ],
  },
  {
    category: 'Tagihan',
    type: 'expense',
    keywords: [
      'listrik',
      'pln',
      'token',
      'pdam',
      'internet',
      'wifi',
      'indihome',
      'pulsa',
      'paket data',
      'cicilan',
      'kos',
      'kontrakan',
      'pajak',
      'asuransi',
      'bpjs',
      'tagihan',
    ],
  },
  {
    category: 'Hiburan',
    type: 'expense',
    keywords: [
      'nonton',
      'bioskop',
      'film',
      'netflix',
      'spotify',
      'game',
      'konser',
      'karaoke',
      'liburan',
      'wisata',
      'rekreasi',
    ],
  },
  {
    category: 'Kesehatan',
    type: 'expense',
    keywords: [
      'obat',
      'dokter',
      'apotek',
      'rumah sakit',
      'klinik',
      'vitamin',
      'periksa',
      'dokter gigi',
    ],
  },
  {
    category: 'Pendidikan',
    type: 'expense',
    keywords: [
      'buku',
      'kursus',
      'les',
      'sekolah',
      'kuliah',
      'spp',
      'ukt',
      'seminar',
      'pelatihan',
      'bimbel',
      'kampus',
    ],
  },
]

const MONTHS: Record<string, number> = {
  januari: 1,
  jan: 1,
  februari: 2,
  feb: 2,
  maret: 3,
  mar: 3,
  april: 4,
  apr: 4,
  mei: 5,
  juni: 6,
  jun: 6,
  juli: 7,
  jul: 7,
  agustus: 8,
  agu: 8,
  agt: 8,
  ags: 8,
  september: 9,
  sep: 9,
  sept: 9,
  oktober: 10,
  okt: 10,
  november: 11,
  nopember: 11,
  nov: 11,
  desember: 12,
  des: 12,
}

const UNIT_MULTIPLIER: Record<string, number> = {
  rb: 1_000,
  ribu: 1_000,
  k: 1_000,
  jt: 1_000_000,
  juta: 1_000_000,
  miliar: 1_000_000_000,
  milyar: 1_000_000_000,
}

// ---------- Utilitas regex ----------

const NOT_BEFORE = '(?<![\\p{L}\\p{N}])'
const NOT_AFTER = '(?![\\p{L}\\p{N}])'

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Kata/frasa utuh (tidak menempel pada huruf/angka lain), spasi fleksibel. */
function phraseRegex(phrase: string, flags = 'iu'): RegExp {
  const body = phrase.trim().split(/\s+/).map(escapeRegex).join('\\s+')
  return new RegExp(`${NOT_BEFORE}${body}${NOT_AFTER}`, flags)
}

const INCOME_REGEXES = INCOME_WORDS.map((word) => phraseRegex(word))
const EXPENSE_REGEXES = EXPENSE_WORDS.map((word) => phraseRegex(word))
const HINT_REGEXES = CATEGORY_HINTS.flatMap((hint) =>
  hint.keywords.map((keyword) => ({ hint, regex: phraseRegex(keyword) })),
)

// ---------- Tanggal dan waktu ----------

type DateTimeExtraction = {
  date?: CalendarDate
  time?: { hour: number; minute: number }
}

const daysInUtc = (date: CalendarDate, delta: number): CalendarDate => {
  const shifted = new Date(Date.UTC(date.year, date.month - 1, date.day + delta))
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  }
}

const isRealDate = ({ year, month, day }: CalendarDate): boolean => {
  const check = new Date(Date.UTC(year, month - 1, day))
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  )
}

const dateKey = ({ year, month, day }: CalendarDate) => year * 10_000 + month * 100 + day

function markUsed(used: boolean[], start: number, length: number) {
  for (let index = start; index < start + length; index += 1) used[index] = true
}

function maskedCopy(text: string, used: boolean[]): string {
  let copy = ''
  for (let index = 0; index < text.length; index += 1) copy += used[index] ? ' ' : text[index]
  return copy
}

const MONTH_ALTERNATION = Object.keys(MONTHS)
  .sort((a, b) => b.length - a.length)
  .join('|')
const DAY_MONTH_RE = new RegExp(
  `${NOT_BEFORE}(\\d{1,2})\\s+(${MONTH_ALTERNATION})\\.?(?:\\s+(\\d{4}))?${NOT_AFTER}`,
  'iu',
)
const SLASH_DATE_RE = /(?<![\d/-])(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?(?![\d/-])/
const DAY_OF_MONTH_RE = new RegExp(
  `${NOT_BEFORE}(?:tanggal|tgl\\.?)\\s*(\\d{1,2})${NOT_AFTER}`,
  'iu',
)
const DAYS_AGO_RE = new RegExp(
  `${NOT_BEFORE}(\\d{1,3})\\s+hari\\s+(?:yang\\s+)?lalu${NOT_AFTER}`,
  'iu',
)
const CLOCK_WORD_RE = new RegExp(
  `${NOT_BEFORE}(?:jam|pukul|pkl\\.?)\\s*(\\d{1,2})(?:[.:](\\d{2}))?(?:\\s*(pagi|siang|sore|malam))?${NOT_AFTER}`,
  'iu',
)
const CLOCK_COLON_RE = /(?<![\d:.])([01]?\d|2[0-3]):([0-5]\d)(?![\d:])/

function applyDayPeriod(hour: number, period: string | undefined): number {
  switch (period?.toLowerCase()) {
    case 'siang':
      return hour < 11 ? hour + 12 : hour
    case 'sore':
      return hour < 12 ? hour + 12 : hour
    case 'malam':
      if (hour === 12) return 0
      return hour >= 6 && hour < 12 ? hour + 12 : hour
    default:
      return hour
  }
}

function extractDateTime(
  lower: string,
  used: boolean[],
  today: CalendarDate,
  nowHour: number,
): DateTimeExtraction {
  const result: DateTimeExtraction = {}
  const take = (match: RegExpExecArray | null) => {
    if (match) markUsed(used, match.index, match[0].length)
    return match
  }
  const scan = () => maskedCopy(lower, used)

  // --- Tanggal (satu saja; tanggal eksplisit lebih diutamakan daripada kata relatif) ---
  const dayMonth = DAY_MONTH_RE.exec(scan())
  if (dayMonth) {
    const month = MONTHS[dayMonth[2].toLowerCase()]
    const day = Number(dayMonth[1])
    let year = dayMonth[3] ? Number(dayMonth[3]) : today.year
    let candidate: CalendarDate = { year, month, day }
    if (isRealDate(candidate)) {
      // Tanpa tahun: ambil kemunculan terakhir yang tidak lebih baru dari hari ini.
      if (!dayMonth[3] && dateKey(candidate) > dateKey(today)) {
        year -= 1
        candidate = { year, month, day }
      }
      if (isRealDate(candidate)) {
        result.date = candidate
        take(dayMonth)
      }
    }
  }

  if (!result.date) {
    const slash = SLASH_DATE_RE.exec(scan())
    if (slash) {
      const day = Number(slash[1])
      const month = Number(slash[2])
      let year = slash[3] ? Number(slash[3]) : today.year
      if (slash[3] && slash[3].length === 2) year += 2000
      let candidate: CalendarDate = { year, month, day }
      if (month >= 1 && month <= 12 && isRealDate(candidate)) {
        if (!slash[3] && dateKey(candidate) > dateKey(today)) {
          candidate = { year: year - 1, month, day }
        }
        if (isRealDate(candidate)) {
          result.date = candidate
          take(slash)
        }
      }
    }
  }

  if (!result.date) {
    const dayOfMonth = DAY_OF_MONTH_RE.exec(scan())
    if (dayOfMonth) {
      const day = Number(dayOfMonth[1])
      let candidate: CalendarDate = { year: today.year, month: today.month, day }
      if (day > today.day) {
        // Tanggal yang belum tiba bulan ini → bulan lalu.
        candidate =
          today.month === 1
            ? { year: today.year - 1, month: 12, day }
            : { year: today.year, month: today.month - 1, day }
      }
      if (day >= 1 && isRealDate(candidate)) {
        result.date = candidate
        take(dayOfMonth)
      }
    }
  }

  if (!result.date) {
    const relativePatterns: Array<{ regex: RegExp; delta: (m: RegExpExecArray) => number }> = [
      { regex: phraseRegex('kemarin lusa'), delta: () => -2 },
      { regex: phraseRegex('lusa kemarin'), delta: () => -2 },
      { regex: DAYS_AGO_RE, delta: (m) => -Number(m[1]) },
      { regex: phraseRegex('kemarin'), delta: () => -1 },
      { regex: phraseRegex('kemaren'), delta: () => -1 },
      { regex: phraseRegex('semalam'), delta: () => -1 },
      { regex: phraseRegex('tadi malam'), delta: () => (nowHour < 12 ? -1 : 0) },
      { regex: phraseRegex('hari ini'), delta: () => 0 },
      {
        regex: new RegExp(`${NOT_BEFORE}tadi(?:\\s+(?:pagi|siang|sore))?${NOT_AFTER}`, 'iu'),
        delta: () => 0,
      },
    ]
    for (const { regex, delta } of relativePatterns) {
      const match = regex.exec(scan())
      if (match) {
        result.date = daysInUtc(today, delta(match))
        take(match)
        break
      }
    }
  }

  // --- Waktu ---
  const clockWord = CLOCK_WORD_RE.exec(scan())
  if (clockWord) {
    const hour = applyDayPeriod(Number(clockWord[1]), clockWord[3])
    const minute = clockWord[2] ? Number(clockWord[2]) : 0
    if (hour <= 23 && minute <= 59) {
      result.time = { hour, minute }
      take(clockWord)
    }
  } else {
    const colon = CLOCK_COLON_RE.exec(scan())
    if (colon) {
      result.time = { hour: Number(colon[1]), minute: Number(colon[2]) }
      take(colon)
    }
  }

  return result
}

// ---------- Nominal ----------

const AMOUNT_RE = new RegExp(
  `(?<![\\p{L}\\p{N}.,])(rp\\.?\\s*)?(\\d+(?:[.,]\\d+)*)(?:\\s*(rb|ribu|k|jt|juta|miliar|milyar)(?![\\p{L}\\p{N}]))?(?:\\s*rupiah)?${NOT_AFTER}`,
  'giu',
)

type AmountToken = {
  start: number
  length: number
  value: number | null
  strong: boolean
  raw: string
}

/** Nilai integer rupiah dari token angka + satuan, atau null jika bentuknya tidak valid. */
function interpretAmount(numberText: string, unit: string | undefined): number | null {
  const multiplier = unit ? UNIT_MULTIPLIER[unit.toLowerCase()] : 1
  const parts = numberText.split(/[.,]/)

  if (parts.length === 1) {
    const value = Number(parts[0]) * multiplier
    return Number.isSafeInteger(value) && value > 0 ? value : null
  }

  const isThousandGrouped =
    parts[0].length <= 3 && parts.length >= 2 && parts.slice(1).every((part) => part.length === 3)
  if (isThousandGrouped) {
    const value = Number(parts.join('')) * multiplier
    return Number.isSafeInteger(value) && value > 0 ? value : null
  }

  // Desimal hanya masuk akal bersama satuan (mis. 1,5jt, 2.75 juta).
  if (unit && parts.length === 2 && parts[1].length <= 2) {
    const scale = 10 ** parts[1].length
    const numerator = Number(parts[0]) * scale + Number(parts[1])
    const value = Math.round((numerator * multiplier) / scale)
    return Number.isSafeInteger(value) && value > 0 ? value : null
  }

  return null
}

function extractAmounts(scan: string): AmountToken[] {
  const tokens: AmountToken[] = []
  for (const match of scan.matchAll(AMOUNT_RE)) {
    const [raw, rpPrefix, numberText, unit] = match
    const value = interpretAmount(numberText, unit)
    const hasSeparator = /[.,]/.test(numberText)
    const plainInteger = !hasSeparator ? Number(numberText) : Number.NaN
    const strong =
      value !== null &&
      (Boolean(unit) ||
        Boolean(rpPrefix) ||
        hasSeparator ||
        (plainInteger >= 1000 && plainInteger < 1e15))

    tokens.push({ start: match.index, length: raw.length, value, strong, raw: numberText })
  }
  return tokens
}

// ---------- Nama ----------

const LEADING_FILLERS = /^(?:sebesar|senilai|seharga|sejumlah|sebanyak|untuk|rp|rupiah)\s+/i
const TRAILING_FILLERS =
  /\s+(?:sebesar|senilai|seharga|sejumlah|sebanyak|rp|rupiah|di|pada|sekitar|jam|pukul|tgl|tanggal)$/i

function buildName(raw: string, used: boolean[]): string {
  let text = maskedCopy(raw, used).replace(/\s+/g, ' ').trim()

  let previous = ''
  while (previous !== text) {
    previous = text
    text = text
      .replace(/^[\s,.;:\-–—]+|[\s,.;:\-–—]+$/g, '')
      .replace(LEADING_FILLERS, '')
      .replace(TRAILING_FILLERS, '')
      .trim()
  }

  return text === '' ? '' : text.charAt(0).toUpperCase() + text.slice(1)
}

// ---------- Jenis dan kategori ----------

type Hint = { category: Category; via: 'name' | 'keyword'; index: number }

const sameName = (category: Category, name: string) =>
  category.name.trim().toLowerCase() === name.toLowerCase()

/** Kategori cadangan dikenali lewat ID, bukan nama (nama dapat diganti pengguna). */
const isFallback = (category: Category) => category.id === FALLBACK_CATEGORY_IDS[category.type]

function collectHints(lower: string, categories: readonly Category[]): Hint[] {
  const hints: Hint[] = []
  const active = categories.filter((category) => category.isActive)

  for (const category of active) {
    const name = category.name.trim()
    if (name === '' || isFallback(category)) continue
    const match = phraseRegex(name).exec(lower)
    if (match) hints.push({ category, via: 'name', index: match.index })
  }

  for (const { hint, regex } of HINT_REGEXES) {
    const match = regex.exec(lower)
    if (!match) continue
    const category = active.find(
      (candidate) => candidate.type === hint.type && sameName(candidate, hint.category),
    )
    if (category) hints.push({ category, via: 'keyword', index: match.index })
  }

  return hints
}

const typesOf = (hints: readonly Hint[]) => new Set(hints.map((hint) => hint.category.type))

function decideType(lower: string, hints: readonly Hint[]): TransactionType | null {
  const explicitIncome = INCOME_REGEXES.some((regex) => regex.test(lower))
  const explicitExpense = EXPENSE_REGEXES.some((regex) => regex.test(lower))
  if (explicitIncome !== explicitExpense) return explicitIncome ? 'income' : 'expense'
  if (explicitIncome && explicitExpense) return null

  const hintTypes = typesOf(hints)
  if (hintTypes.size === 1) return [...hintTypes][0]
  return null
}

function pickCategory(
  type: TransactionType,
  hints: readonly Hint[],
  categories: readonly Category[],
): { category: Category | null; source: CategorySource } {
  const candidates = hints
    .filter((hint) => hint.category.type === type)
    .sort((a, b) => Number(b.via === 'name') - Number(a.via === 'name') || a.index - b.index)
  if (candidates.length > 0) return { category: candidates[0].category, source: candidates[0].via }

  const fallback = categories.find(
    (category) => category.isActive && category.type === type && isFallback(category),
  )
  return fallback ? { category: fallback, source: 'fallback' } : { category: null, source: 'none' }
}

/**
 * Saran kategori untuk teks dan jenis tertentu (dipakai UI saat pengguna mengubah jenis
 * hasil pembacaan). Memakai aturan yang sama dengan parser.
 */
export function suggestCategory(
  text: string,
  type: TransactionType,
  categories: readonly Category[],
): { category: Category | null; source: CategorySource } {
  return pickCategory(type, collectHints(text.toLowerCase(), categories), categories)
}

// ---------- Parser utama ----------

export function parseTransactionText(input: string, context: ParseContext): ParsedTransaction {
  const raw = input.trim()
  const { now, timeZone, categories } = context
  const today = getCalendarDate(now, timeZone)
  const nowTime = toTimeInputValue(now, timeZone).split(':').map(Number)

  const defaultResult = (issues: ParseIssue[]): ParsedTransaction => ({
    name: '',
    amount: null,
    amountCandidates: [],
    type: null,
    category: null,
    categorySource: 'none',
    transactionDate: zonedTimeToInstant(today, nowTime[0], nowTime[1], timeZone),
    dateSource: 'default',
    issues,
    isComplete: false,
  })

  if (raw === '') return defaultResult([{ code: 'empty-input' }])

  // toLowerCase mempertahankan panjang untuk teks Indonesia; jika berbeda, gunakan teks asli.
  const lower = raw.toLowerCase().length === raw.length ? raw.toLowerCase() : raw
  const used: boolean[] = new Array<boolean>(raw.length).fill(false)

  const dateTime = extractDateTime(lower, used, today, nowTime[0])
  const date = dateTime.date ?? today
  const time = dateTime.time ?? { hour: nowTime[0], minute: nowTime[1] }
  const transactionDate = zonedTimeToInstant(date, time.hour, time.minute, timeZone)
  const dateSource: ParsedTransaction['dateSource'] =
    dateTime.date || dateTime.time ? 'explicit' : 'default'

  // Nominal
  const issues: ParseIssue[] = []
  const tokens = extractAmounts(maskedCopy(lower, used))
  const strong = tokens.filter((token) => token.strong && token.value !== null)
  const weak = tokens.filter((token) => !token.strong)
  const distinctValues = [...new Set(strong.map((token) => token.value as number))]

  let amount: number | null = null
  if (distinctValues.length === 1) {
    amount = distinctValues[0]
  } else if (distinctValues.length > 1) {
    issues.push({ code: 'amount-multiple', candidates: distinctValues })
  } else {
    issues.push({ code: 'amount-missing', weakNumbers: weak.map((token) => token.raw) })
  }
  for (const token of strong) markUsed(used, token.start, token.length)

  // Jenis dan kategori
  const hints = collectHints(lower, categories)
  const type = decideType(lower, hints)
  if (type === null) issues.push({ code: 'type-ambiguous' })

  let category: Category | null = null
  let categorySource: CategorySource = 'none'
  if (type !== null) {
    const picked = pickCategory(type, hints, categories)
    category = picked.category
    categorySource = picked.source
    if (!category) issues.push({ code: 'category-missing' })
  }

  const name = buildName(raw, used)
  if (name === '') issues.push({ code: 'name-missing' })

  return {
    name,
    amount,
    amountCandidates: distinctValues,
    type,
    category,
    categorySource,
    transactionDate,
    dateSource,
    issues,
    isComplete: amount !== null && type !== null && category !== null && name !== '',
  }
}
