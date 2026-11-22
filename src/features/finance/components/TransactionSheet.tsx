import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react'

import {
  parseTransactionText,
  suggestCategory,
  type DuplicateCandidate,
  type ParsedTransaction,
} from '@/core/services'
import { cn } from '@/shared/utils/cn'
import { formatRupiah } from '@/shared/utils/currency'
import { formatShortDate, formatTime } from '@/shared/utils/dateFormat'
import {
  parseDateInputValue,
  parseTimeInputValue,
  toDateInputValue,
  toTimeInputValue,
  zonedTimeToInstant,
} from '@/shared/utils/timezone'
import type { Category, FinancialProfile, Transaction, TransactionType } from '@/types/finance'

import type { ActionResult } from '../state/financeContext'
import { AmountInput } from './AmountInput'
import { CONTROL_CLASS, FormField, PRIMARY_BUTTON_CLASS, SECONDARY_BUTTON_CLASS } from './FormField'

type TransactionSheetProps = {
  profile: FinancialProfile
  categories: readonly Category[]
  /** Menyimpan lewat service; harus mengembalikan hasil setelah penyimpanan dikonfirmasi. */
  onSubmit: (input: {
    name: string
    amount: number
    type: TransactionType
    categoryId: string
    transactionDate: Date
    notes?: string
  }) => Promise<ActionResult>
  /** Memeriksa transaksi yang mirip (peringatan saja, tidak pernah menolak). */
  findDuplicates: (candidate: DuplicateCandidate) => Promise<Transaction[]>
  /**
   * Mode edit (PRD 7.3): form manual yang sama dengan data awal terisi dan tombol
   * "Simpan Perubahan". `onSubmit` harus memperbarui transaksi yang sama.
   */
  editing?: Transaction
  onClose: () => void
}

type FieldKey = 'name' | 'amount' | 'type' | 'category' | 'date' | 'time'
type FieldErrors = Partial<Record<FieldKey, string>>
type Mode = 'natural' | 'manual'

const TYPE_OPTIONS: ReadonlyArray<{ value: TransactionType; label: string }> = [
  { value: 'expense', label: 'Pengeluaran' },
  { value: 'income', label: 'Pemasukan' },
]

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'

const EXAMPLES = 'beli kopi 25rb · gaji 5 juta · bayar listrik 350 ribu kemarin'

/**
 * Bottom sheet pencatatan transaksi (PRD 4.4). Tampilan utama adalah input bahasa sehari-hari:
 * teks diurai otomatis menjadi pratinjau yang dapat dikoreksi, dan transaksi hanya disimpan
 * setelah pengguna menekan tombol simpan. "Isi Manual" menampilkan form yang sama tanpa
 * input bahasa alami. Bidang yang sudah diubah pengguna tidak ditimpa lagi oleh hasil
 * pembacaan berikutnya.
 */
export function TransactionSheet({
  profile,
  categories,
  onSubmit,
  findDuplicates,
  editing,
  onClose,
}: TransactionSheetProps) {
  const titleId = useId()
  const dialogRef = useRef<HTMLDivElement>(null)
  const nlRef = useRef<HTMLTextAreaElement>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  const submittingRef = useRef(false)
  const touchedRef = useRef(new Set<FieldKey>())
  const zone = profile.timezone

  const now = useMemo(() => new Date(), [])
  const isEditing = editing !== undefined
  // Nilai awal tanggal/jam pada edit; bila tidak diubah, instan aslinya dipertahankan persis.
  const initialDateValue = toDateInputValue(editing?.transactionDate ?? now, zone)
  const initialTimeValue = toTimeInputValue(editing?.transactionDate ?? now, zone)
  const [mode, setMode] = useState<Mode>(isEditing ? 'manual' : 'natural')
  const [nlText, setNlText] = useState('')
  const [type, setType] = useState<TransactionType | null>(editing?.type ?? null)
  const [name, setName] = useState(editing?.name ?? '')
  const [amountDigits, setAmountDigits] = useState(editing ? String(editing.amount) : '')
  const [categoryId, setCategoryId] = useState(editing?.categoryId ?? '')
  const [dateValue, setDateValue] = useState(initialDateValue)
  const [timeValue, setTimeValue] = useState(initialTimeValue)
  const [notes, setNotes] = useState(editing?.notes ?? '')
  const [errors, setErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [duplicateResult, setDuplicateResult] = useState<{
    key: string
    rows: Transaction[]
  } | null>(null)

  const typeCategories = useMemo(
    () =>
      type === null
        ? []
        : categories.filter(
            (category) =>
              category.type === type && (category.isActive || category.id === editing?.categoryId),
          ),
    [categories, type, editing?.categoryId],
  )
  const minDate = toDateInputValue(profile.openingBalanceDate, zone)

  const parsed: ParsedTransaction = useMemo(
    () => parseTransactionText(nlText, { now, timeZone: zone, categories }),
    [nlText, now, zone, categories],
  )

  const showFields = mode === 'manual' || nlText.trim() !== ''

  // Fokus: kolom bahasa alami (default) atau nama (mode manual).
  useEffect(() => {
    if (mode === 'natural') nlRef.current?.focus()
    else nameRef.current?.focus()
  }, [mode])

  // ----- Kandidat duplikat (diperiksa lewat service; hanya peringatan) -----
  const amount = Number(amountDigits)
  const calendarDate = parseDateInputValue(dateValue)
  const clock = parseTimeInputValue(timeValue)
  const candidate = useMemo<DuplicateCandidate | null>(() => {
    // Edit memperbarui transaksi yang sama; transaksi itu sendiri bukan "duplikat".
    if (isEditing) return null
    if (!type || !(amount > 0) || !Number.isSafeInteger(amount) || name.trim() === '') return null
    if (!calendarDate || !clock) return null
    return {
      type,
      amount,
      name: name.trim(),
      transactionDate: zonedTimeToInstant(calendarDate, clock.hour, clock.minute, zone),
    }
  }, [isEditing, type, amount, name, calendarDate, clock, zone])
  const candidateKey = candidate
    ? `${candidate.type}|${candidate.amount}|${candidate.name}|${candidate.transactionDate.getTime()}`
    : null

  useEffect(() => {
    if (!candidate || !candidateKey) return
    let cancelled = false
    void findDuplicates(candidate).then((rows) => {
      if (!cancelled) setDuplicateResult({ key: candidateKey, rows })
    })
    return () => {
      cancelled = true
    }
    // `candidate` ditentukan penuh oleh `candidateKey`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candidateKey, findDuplicates])

  const duplicates =
    duplicateResult && duplicateResult.key === candidateKey ? duplicateResult.rows : []

  // ----- Penerapan hasil pembacaan ke bidang yang belum diubah pengguna -----
  const touch = (field: FieldKey) => {
    touchedRef.current.add(field)
  }

  const applyParsed = (result: ParsedTransaction) => {
    const touched = touchedRef.current

    if (!touched.has('name')) setName(result.name)
    if (!touched.has('amount')) setAmountDigits(result.amount ? String(result.amount) : '')
    if (!touched.has('date')) setDateValue(toDateInputValue(result.transactionDate, zone))
    if (!touched.has('time')) setTimeValue(toTimeInputValue(result.transactionDate, zone))

    const nextType = touched.has('type') ? type : result.type
    if (!touched.has('type')) setType(result.type)

    if (!touched.has('category')) {
      setCategoryId(result.category?.id ?? '')
    } else {
      // Kategori pilihan pengguna dipertahankan selama masih sesuai jenis.
      const chosen = categories.find((category) => category.id === categoryId)
      if (!chosen || chosen.type !== nextType) setCategoryId('')
    }
  }

  const handleNaturalChange = (value: string) => {
    setNlText(value)
    setErrors({})
    setFormError(null)
    applyParsed(parseTransactionText(value, { now, timeZone: zone, categories }))
  }

  const switchToManual = () => {
    if (type === null) setType('expense')
    setMode('manual')
  }

  const handleTypeChange = (next: TransactionType) => {
    touch('type')
    setType(next)
    setErrors((current) => ({ ...current, type: undefined, category: undefined }))

    const chosen = categories.find((category) => category.id === categoryId)
    if (touchedRef.current.has('category') && chosen?.type === next) return

    // Saran kategori mengikuti jenis baru bila ada teks bahasa alami; jika tidak, dikosongkan.
    const suggestion =
      nlText.trim() === '' ? null : suggestCategory(nlText, next, categories).category
    setCategoryId(suggestion?.id ?? '')
    touchedRef.current.delete('category')
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.stopPropagation()
      if (!submittingRef.current) onClose()
      return
    }

    // Menjaga fokus tetap di dalam dialog.
    if (event.key === 'Tab' && dialogRef.current) {
      const items = [...dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)]
      if (items.length === 0) return
      const first = items[0]
      const last = items[items.length - 1]

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    // Mencegah double submission (klik ganda / Enter berulang).
    if (submittingRef.current) return
    if (mode === 'natural' && nlText.trim() === '') return

    const nextErrors: FieldErrors = {}
    const trimmedName = name.trim()
    if (trimmedName === '') nextErrors.name = 'Isi nama transaksi.'

    if (amountDigits === '' || !Number.isSafeInteger(amount) || amount <= 0) {
      nextErrors.amount = 'Isi nominal lebih dari nol.'
    }

    if (type === null) nextErrors.type = 'Pilih jenis transaksi.'

    if (categoryId === '' || !typeCategories.some((category) => category.id === categoryId)) {
      nextErrors.category = 'Pilih kategori.'
    }

    if (!calendarDate) nextErrors.date = 'Pilih tanggal transaksi yang valid.'
    if (!clock) nextErrors.time = 'Isi jam transaksi yang valid.'

    let transactionDate: Date | null = null
    const dateUnchanged =
      isEditing && dateValue === initialDateValue && timeValue === initialTimeValue
    if (dateUnchanged && editing) {
      // Tidak diubah: kirim instan asli (menjaga detik/milidetik) dan tidak memeriksa tanggal
      // mulai, sama seperti service (transaksi lama sebelum tanggal mulai tetap dapat diedit).
      transactionDate = editing.transactionDate
    } else if (calendarDate && clock) {
      transactionDate = zonedTimeToInstant(calendarDate, clock.hour, clock.minute, zone)
      if (transactionDate.getTime() < profile.openingBalanceDate.getTime()) {
        nextErrors.date = `Tanggal tidak boleh sebelum tanggal mulai pencatatan (${formatShortDate(
          profile.openingBalanceDate,
          zone,
        )}).`
      }
    }

    setErrors(nextErrors)
    setFormError(null)
    if (Object.keys(nextErrors).length > 0 || !transactionDate || type === null) return

    submittingRef.current = true
    setSubmitting(true)
    try {
      const result = await onSubmit({
        name: trimmedName,
        amount,
        type,
        categoryId,
        transactionDate,
        // Edit: catatan kosong menghapus catatan lama; pembuatan: catatan kosong tidak disimpan.
        ...(isEditing || notes.trim() !== '' ? { notes: notes.trim() } : {}),
      })

      if (result.ok) {
        onClose()
        return
      }

      const field = result.field
      if (
        field === 'name' ||
        field === 'amount' ||
        field === 'category' ||
        field === 'date' ||
        field === 'time'
      ) {
        setErrors({ [field]: result.message })
      } else {
        setFormError(result.message)
      }
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  // ----- Panduan melengkapi (berdasarkan isi bidang saat ini) -----
  const amountMissingIssue = parsed.issues.find((issue) => issue.code === 'amount-missing')
  const amountMultipleIssue = parsed.issues.find((issue) => issue.code === 'amount-multiple')
  const needs: string[] = []
  if (amountDigits === '') {
    const weak =
      amountMissingIssue?.code === 'amount-missing' && amountMissingIssue.weakNumbers.length > 0
        ? ` Angka “${amountMissingIssue.weakNumbers.join('”, “')}” tidak jelas satuannya.`
        : ''
    needs.push(
      amountMultipleIssue
        ? 'Ditemukan lebih dari satu nominal. Pilih salah satu atau isi nominal.'
        : `Nominal belum ditemukan. Tulis mis. 25rb atau 25.000, atau isi nominal.${weak}`,
    )
  }
  if (type === null) needs.push('Jenis transaksi belum jelas. Pilih Pengeluaran atau Pemasukan.')
  if (name.trim() === '') needs.push('Nama transaksi belum ada. Isi nama transaksi.')
  if (type !== null && categoryId === '') needs.push('Kategori belum dipilih. Pilih kategori.')

  const fallbackNote =
    parsed.categorySource === 'fallback' &&
    !touchedRef.current.has('category') &&
    categoryId === parsed.category?.id
      ? `Kategori tidak dikenali, dipakai “${parsed.category?.name}”. Ubah jika perlu.`
      : null

  const saveLabel = submitting
    ? 'Menyimpan…'
    : isEditing
      ? 'Simpan Perubahan'
      : duplicates.length > 0
        ? 'Tetap simpan'
        : 'Simpan'

  const renderFields = () => (
    <>
      <FormField id="tx-type" label="Jenis transaksi" error={errors.type}>
        {(control) => (
          <div
            id={control.id}
            role="radiogroup"
            aria-label="Jenis transaksi"
            aria-invalid={control['aria-invalid']}
            aria-describedby={control['aria-describedby']}
            className="grid grid-cols-2 gap-2"
          >
            {TYPE_OPTIONS.map((option) => (
              <label
                key={option.value}
                className={cn(
                  'cursor-pointer rounded-pill border px-4 py-2.5 text-center text-sm font-medium transition-colors duration-200 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-soft-mint',
                  type === option.value
                    ? 'border-soft-mint/60 bg-soft-mint/15 text-soft-mint'
                    : 'border-soft-white/15 text-muted-sage',
                )}
              >
                <input
                  type="radio"
                  name="transaction-type"
                  value={option.value}
                  checked={type === option.value}
                  onChange={() => handleTypeChange(option.value)}
                  className="sr-only"
                />
                {option.label}
              </label>
            ))}
          </div>
        )}
      </FormField>

      <FormField id="tx-name" label="Nama transaksi" error={errors.name}>
        {(control) => (
          <input
            {...control}
            ref={nameRef}
            type="text"
            autoComplete="off"
            placeholder="mis. Makan siang"
            value={name}
            onChange={(event) => {
              touch('name')
              setName(event.target.value)
            }}
            className={CONTROL_CLASS}
          />
        )}
      </FormField>

      <FormField id="tx-amount" label="Nominal" error={errors.amount}>
        {(control) => (
          <AmountInput
            {...control}
            digits={amountDigits}
            onDigitsChange={(digits) => {
              touch('amount')
              setAmountDigits(digits)
            }}
          />
        )}
      </FormField>

      <FormField id="tx-category" label="Kategori" error={errors.category}>
        {(control) => (
          <select
            {...control}
            value={categoryId}
            onChange={(event) => {
              touch('category')
              setCategoryId(event.target.value)
            }}
            className={CONTROL_CLASS}
          >
            <option value="">Pilih kategori</option>
            {typeCategories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
        )}
      </FormField>

      <div className="grid grid-cols-2 gap-3">
        <FormField id="tx-date" label="Tanggal" error={errors.date}>
          {(control) => (
            <input
              {...control}
              type="date"
              min={minDate}
              value={dateValue}
              onChange={(event) => {
                touch('date')
                setDateValue(event.target.value)
              }}
              className={CONTROL_CLASS}
            />
          )}
        </FormField>
        <FormField id="tx-time" label="Jam" error={errors.time}>
          {(control) => (
            <input
              {...control}
              type="time"
              value={timeValue}
              onChange={(event) => {
                touch('time')
                setTimeValue(event.target.value)
              }}
              className={CONTROL_CLASS}
            />
          )}
        </FormField>
      </div>

      <FormField id="tx-notes" label="Catatan (opsional)">
        {(control) => (
          <textarea
            {...control}
            rows={2}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            className={CONTROL_CLASS}
          />
        )}
      </FormField>
    </>
  )

  return (
    <div
      data-swipe-ignore
      className="absolute inset-0 z-30 flex items-end bg-near-black/70"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !submittingRef.current) onClose()
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={handleKeyDown}
        className="max-h-[92%] w-full overflow-y-auto overscroll-contain rounded-t-sheet border-t border-soft-white/10 bg-charcoal p-5 shadow-sheet"
        style={{ paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom))' }}
      >
        <div className="flex items-start justify-between gap-3">
          <h3 id={titleId} className="text-lg font-semibold text-soft-white">
            {isEditing ? 'Edit transaksi' : 'Catat transaksi'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Tutup"
            className="grid size-9 shrink-0 place-items-center rounded-full border border-soft-white/10 text-soft-white/80 hover:text-soft-mint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-soft-mint disabled:opacity-60"
          >
            <span aria-hidden="true" className="text-lg leading-none">
              ×
            </span>
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="mt-4 flex flex-col gap-4">
          <fieldset disabled={submitting} className="contents">
            <legend className="sr-only">Data transaksi</legend>

            {mode === 'natural' ? (
              <div className="flex flex-col gap-2">
                <FormField id="tx-natural" label="Tulis transaksimu" hint={`Contoh: ${EXAMPLES}`}>
                  {(control) => (
                    <textarea
                      {...control}
                      ref={nlRef}
                      rows={2}
                      enterKeyHint="done"
                      autoComplete="off"
                      placeholder="mis. beli kopi 25rb"
                      value={nlText}
                      onChange={(event) => handleNaturalChange(event.target.value)}
                      onKeyDown={(event) => {
                        // Enter menandai selesai mengetik; penyimpanan tetap lewat tombol.
                        if (event.key === 'Enter') event.preventDefault()
                      }}
                      className={CONTROL_CLASS}
                    />
                  )}
                </FormField>
                <button
                  type="button"
                  onClick={switchToManual}
                  className="self-start text-sm font-medium text-soft-mint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-soft-mint"
                >
                  Isi Manual
                </button>
              </div>
            ) : isEditing ? null : (
              <button
                type="button"
                onClick={() => setMode('natural')}
                className="self-start text-sm font-medium text-soft-mint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-soft-mint"
              >
                Tulis dengan bahasa sehari-hari
              </button>
            )}

            {showFields ? (
              <section
                aria-label={mode === 'natural' ? 'Hasil pembacaan' : 'Isi manual'}
                className="flex flex-col gap-4"
              >
                {mode === 'natural' ? (
                  <div className="flex flex-col gap-2">
                    <h4 className="text-sm font-semibold text-soft-white">Hasil pembacaan</h4>
                    {needs.length > 0 ? (
                      <div
                        role="status"
                        data-testid="parse-guidance"
                        className="rounded-card border border-soft-white/15 bg-near-black/50 p-3 text-xs leading-relaxed text-muted-sage"
                      >
                        <p className="font-medium text-soft-white">
                          Lengkapi dulu sebelum menyimpan:
                        </p>
                        <ul className="mt-1 list-disc pl-4">
                          {needs.map((need) => (
                            <li key={need}>{need}</li>
                          ))}
                        </ul>
                      </div>
                    ) : (
                      <p role="status" className="text-xs text-muted-sage">
                        Periksa hasilnya, ubah bila perlu, lalu simpan.
                      </p>
                    )}
                    {amountDigits === '' && amountMultipleIssue?.code === 'amount-multiple' ? (
                      <div className="flex flex-wrap gap-2" aria-label="Pilih nominal">
                        {amountMultipleIssue.candidates.map((value) => (
                          <button
                            key={value}
                            type="button"
                            onClick={() => {
                              touch('amount')
                              setAmountDigits(String(value))
                            }}
                            className="rounded-pill border border-soft-mint/40 px-3 py-1.5 text-xs font-medium text-soft-mint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-soft-mint"
                          >
                            {formatRupiah(value)}
                          </button>
                        ))}
                      </div>
                    ) : null}
                    {fallbackNote ? (
                      <p className="text-xs text-muted-sage">{fallbackNote}</p>
                    ) : null}
                  </div>
                ) : null}
                {renderFields()}
              </section>
            ) : null}
          </fieldset>

          {duplicates.length > 0 ? (
            <div
              role="status"
              data-testid="duplicate-warning"
              className="rounded-card border border-soft-mint/40 bg-soft-mint/10 p-3 text-sm"
            >
              <p className="font-semibold text-soft-white">Mirip dengan transaksi yang sudah ada</p>
              <ul className="mt-1.5 flex flex-col gap-1 text-xs text-soft-white/80">
                {duplicates.map((row) => (
                  <li key={row.id}>
                    {row.name} · {formatRupiah(row.amount)} ·{' '}
                    {formatShortDate(row.transactionDate, zone)},{' '}
                    {formatTime(row.transactionDate, zone)}
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 text-xs text-muted-sage">
                Pastikan ini bukan catatan ganda. Kamu tetap bisa menyimpannya.
              </p>
            </div>
          ) : null}

          {formError ? (
            <p role="alert" className="rounded-card border border-soft-white/20 p-3 text-sm">
              {formError}
            </p>
          ) : null}

          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className={SECONDARY_BUTTON_CLASS}
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting || (mode === 'natural' && nlText.trim() === '')}
              className={PRIMARY_BUTTON_CLASS}
            >
              {saveLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
