import { useRef, useState } from 'react'

import { CATEGORY_NAME_MAX_LENGTH } from '@/core/services'
import { cn } from '@/shared/utils/cn'
import type { Category, TransactionType } from '@/types/finance'

import { CONTROL_CLASS, PRIMARY_BUTTON_CLASS } from '../components/FormField'
import { useFinance, type ActionResult } from '../state/financeContext'

const SMALL_BUTTON_CLASS =
  'rounded-pill border border-soft-white/15 px-3 py-1.5 text-xs font-medium text-soft-white transition-colors duration-200 hover:border-soft-mint/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-soft-mint disabled:cursor-not-allowed disabled:opacity-60'

const GROUPS: Array<{ type: TransactionType; title: string; newLabel: string }> = [
  { type: 'expense', title: 'Pengeluaran', newLabel: 'Kategori pengeluaran baru' },
  { type: 'income', title: 'Pemasukan', newLabel: 'Kategori pemasukan baru' },
]

/**
 * Pengelolaan kategori (PRD 9.2): tambah, ubah nama, nonaktifkan/aktifkan. Aturan (nama
 * unik, minimal satu kategori aktif per jenis) ditegakkan oleh service; di sini hanya
 * menampilkan pesannya.
 */
export function CategorySettings({ categories }: { categories: Category[] }) {
  return (
    <div className="flex flex-col gap-6">
      {GROUPS.map((group) => (
        <CategoryGroup
          key={group.type}
          {...group}
          categories={categories.filter((category) => category.type === group.type)}
        />
      ))}
    </div>
  )
}

type CategoryGroupProps = {
  title: string
  newLabel: string
  type: TransactionType
  categories: Category[]
}

function CategoryGroup({ title, newLabel, type, categories }: CategoryGroupProps) {
  const { createCategory, updateCategory, setCategoryActive } = useFinance()
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [newName, setNewName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)

  const run = async (work: () => Promise<ActionResult>, onDone: () => void) => {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setError(null)
    try {
      const result = await work()
      if (result.ok) onDone()
      else setError(result.message)
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const startEdit = (category: Category) => {
    setEditingId(category.id)
    setDraft(category.name)
    setError(null)
  }

  return (
    <section aria-label={`Kategori ${title}`}>
      <h4 className="text-sm font-semibold text-soft-white">{title}</h4>
      <ul className="mt-2 flex flex-col gap-2">
        {categories.map((category) => (
          <li
            key={category.id}
            className="flex items-center justify-between gap-3 rounded-card border border-soft-white/10 px-3.5 py-2.5"
          >
            {editingId === category.id ? (
              <form
                noValidate
                onSubmit={(event) => {
                  event.preventDefault()
                  void run(
                    () => updateCategory(category.id, { name: draft }),
                    () => setEditingId(null),
                  )
                }}
                className="flex w-full items-center gap-2"
              >
                <input
                  autoFocus
                  aria-label={`Nama untuk ${category.name}`}
                  value={draft}
                  maxLength={CATEGORY_NAME_MAX_LENGTH}
                  disabled={busy}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key !== 'Escape') return
                    event.stopPropagation()
                    setEditingId(null)
                    setError(null)
                  }}
                  className={CONTROL_CLASS}
                />
                <button type="submit" disabled={busy} className={SMALL_BUTTON_CLASS}>
                  Simpan
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setEditingId(null)
                    setError(null)
                  }}
                  className={SMALL_BUTTON_CLASS}
                >
                  Batal
                </button>
              </form>
            ) : (
              <>
                <span
                  className={cn(
                    'min-w-0 truncate text-sm',
                    category.isActive ? 'text-soft-white' : 'text-muted-sage',
                  )}
                >
                  {category.name}
                  {category.isActive ? null : <span className="ml-2 text-xs">(nonaktif)</span>}
                </span>
                <span className="flex shrink-0 gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={`Ubah nama ${category.name}`}
                    onClick={() => startEdit(category)}
                    className={SMALL_BUTTON_CLASS}
                  >
                    Ubah
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={`${category.isActive ? 'Nonaktifkan' : 'Aktifkan'} ${category.name}`}
                    onClick={() =>
                      void run(
                        () => setCategoryActive(category.id, !category.isActive),
                        () => {},
                      )
                    }
                    className={SMALL_BUTTON_CLASS}
                  >
                    {category.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                  </button>
                </span>
              </>
            )}
          </li>
        ))}
      </ul>

      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          void run(
            () => createCategory({ name: newName, type }),
            () => setNewName(''),
          )
        }}
        className="mt-3 flex items-center gap-2"
      >
        <input
          aria-label={newLabel}
          placeholder="Nama kategori baru"
          value={newName}
          maxLength={CATEGORY_NAME_MAX_LENGTH}
          disabled={busy}
          onChange={(event) => setNewName(event.target.value)}
          className={CONTROL_CLASS}
        />
        <button type="submit" disabled={busy} className={`${PRIMARY_BUTTON_CLASS} shrink-0`}>
          Tambah
        </button>
      </form>

      {error ? (
        <p role="alert" className="mt-2 text-xs font-medium text-soft-white">
          {error}
        </p>
      ) : null}
    </section>
  )
}
