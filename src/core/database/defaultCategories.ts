import { FALLBACK_CATEGORY_IDS, type Category } from '@/types/finance'

export type DefaultCategorySeed = Pick<Category, 'id' | 'name' | 'type' | 'icon'>

/**
 * Kategori bawaan sesuai PRD 9.2.
 *
 * ID bersifat TETAP (deterministik) agar sama di semua perangkat dan kompatibel dengan
 * backup/restore: transaksi yang merujuk kategori bawaan tetap valid setelah dipulihkan ke
 * perangkat lain. JANGAN mengubah atau menghapus ID ini setelah dirilis.
 *
 * Kunci ikon bersifat sementara: pemetaan ke aset ikon dilakukan oleh lapisan UI.
 */
export const DEFAULT_CATEGORY_SEEDS: readonly DefaultCategorySeed[] = [
  { id: '73ee0eca-8e1c-4beb-80d9-3a0717db4ed6', name: 'Gaji', type: 'income', icon: 'banknote' },
  { id: '032046dc-6713-48d6-847b-c32e53c6d474', name: 'Freelance', type: 'income', icon: 'laptop' },
  { id: '0558c378-e69f-4f62-b1d3-b7c2d2e8e4e7', name: 'Bisnis', type: 'income', icon: 'store' },
  {
    id: '2962adad-b696-4d85-a9c2-788fdf289db4',
    name: 'Investasi',
    type: 'income',
    icon: 'trending-up',
  },
  { id: '5f9c5dc2-e1df-4e53-8bdc-cf9eb7aea3d2', name: 'Hadiah', type: 'income', icon: 'gift' },
  {
    id: FALLBACK_CATEGORY_IDS.income,
    name: 'Lainnya',
    type: 'income',
    icon: 'circle-ellipsis',
  },
  {
    id: 'd6e3cf21-8896-4410-9e7d-aaf569839c4e',
    name: 'Makanan',
    type: 'expense',
    icon: 'utensils',
  },
  {
    id: 'dee9940e-4c18-49e1-b580-a4a5d2188348',
    name: 'Transportasi',
    type: 'expense',
    icon: 'car',
  },
  {
    id: '68ca5acc-bf43-4fd8-a69e-b6bef5a12f20',
    name: 'Belanja',
    type: 'expense',
    icon: 'shopping-bag',
  },
  { id: 'ecbdeeaf-ff60-476e-8658-6fb8bab05eac', name: 'Tagihan', type: 'expense', icon: 'receipt' },
  { id: '5a01f32b-ca7d-4c65-abb5-a6039e8d29b7', name: 'Hiburan', type: 'expense', icon: 'film' },
  {
    id: 'bdbdda8d-dfa8-4f61-a289-228f73b56eea',
    name: 'Kesehatan',
    type: 'expense',
    icon: 'heart-pulse',
  },
  {
    id: 'e6c98965-e3b4-4cc2-b841-80a506cc4a76',
    name: 'Pendidikan',
    type: 'expense',
    icon: 'graduation-cap',
  },
  {
    id: FALLBACK_CATEGORY_IDS.expense,
    name: 'Lainnya',
    type: 'expense',
    icon: 'circle-ellipsis',
  },
]

export function createDefaultCategories(now: Date = new Date()): Category[] {
  return DEFAULT_CATEGORY_SEEDS.map((seed) => ({
    id: seed.id,
    name: seed.name,
    type: seed.type,
    icon: seed.icon,
    isDefault: true,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  }))
}
