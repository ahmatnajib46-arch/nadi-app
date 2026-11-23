# TECHNICAL SPECIFICATION  
## Personal Management App — Version 0.1  
**Status:** Draft untuk persetujuan teknis **Basis:** PRD Muka 1 — Keuangan, Version 1.0 **Target:** PWA terlebih dahulu, kemudian Android/iOS melalui Capacitor.  
   
⸻  
   
## 1. Tujuan Teknis  
Membangun aplikasi personal dengan tiga ruang utama:  
1. Keuangan  
2. Progress Harian  
3. Project  
Arsitektur harus memenuhi empat prinsip:  
* **Local-first:** data utama tersimpan di perangkat.  
* **Offline-ready:** fitur inti tetap berfungsi tanpa internet.  
* **Modular:** setiap ruang memiliki modul dan logika masing-masing.  
* **Portable:** struktur aplikasi memungkinkan migrasi ke Android/iOS melalui Capacitor.  
Implementasi fitur tahap pertama hanya mencakup Muka 1 — Keuangan.  
## 2. Rekomendasi Technology Stack  

| Komponen | Teknologi yang direkomendasikan | Fungsi |
| ------------------- | ------------------------------- | -------------------------------- |
| Frontend | React + TypeScript | UI dan logika aplikasi |
| Build tool | Vite | Development dan production build |
| Styling | CSS Variables + Tailwind CSS | Design system dan styling |
| Local database | IndexedDB + Dexie.js | Penyimpanan data lokal |
| State management | Zustand | State global dan UI |
| PWA | vite-plugin-pwa | Manifest dan Service Worker |
| Validation | Zod | Validasi data |
| Charts | Recharts (jika diperlukan) | Visualisasi keuangan |
| Native bridge nanti | Capacitor | Packaging Android/iOS |
| Cloud backup | Supabase (Auth Email OTP + Storage privat) melalui adapter | Backup dan restore |
| Cloud client | @supabase/supabase-js (disetujui; dipasang pada tahap T4) | Auth, Storage, dan metadata backup |
  
**Rekomendasi utama:** React + Vite + TypeScript + Dexie.js.  
Alasannya: cukup ringan untuk aplikasi personal, mendukung PWA, dan dapat dikembangkan menjadi aplikasi native melalui Capacitor tanpa harus membangun ulang seluruh frontend.  
Cloud backup diputuskan memakai Supabase (bagian 9). Teknologi OCR belum dikunci dan akan dipilih setelah evaluasi biaya, keamanan, dan kebutuhan implementasi.  
## 3. High-Level Architecture  
Arsitektur dibagi menjadi empat lapisan:  
**A. Presentation Layer**  
Mengatur seluruh tampilan:  
* Global navigation.  
* Adaptive header.  
* Beranda Keuangan.  
* Riwayat Keuangan.  
* Input transaksi.  
* Scan Nota.  
* Profile dan Settings.  
**B. Application Layer**  
Mengatur proses bisnis:  
* Transaction service.  
* Balance calculation.  
* Transaction parser.  
* Category management.  
* Backup dan restore.  
* Export CSV/PDF.  
* OCR processing.  
**C. Data Layer**  
Mengatur penyimpanan:  
* IndexedDB sebagai database utama.  
* Repository untuk membaca dan menulis data.  
* Data migration.  
* Trash dan audit history.  
**D. Platform Layer**  
Menghubungkan aplikasi dengan kemampuan perangkat:  
* Camera.  
* Biometric authentication.  
* Local storage.  
* Network status.  
* Cloud backup.  
* Native capabilities di masa depan.  
Prinsip penting: business logic tidak boleh bergantung langsung pada komponen UI atau API browser. Gunakan adapter agar implementasi web dapat diganti atau diperluas ketika masuk ke Capacitor.  
## 4. Struktur Folder  
Rekomendasi struktur proyek:  
```
src/
├── app/
│   ├── App.tsx
│   ├── router/
│   └── providers/
│
├── core/
│   ├── database/
│   ├── repositories/
│   ├── services/
│   ├── platform/
│   ├── backup/
│   └── security/
│
├── shared/
│   ├── components/
│   ├── hooks/
│   ├── utils/
│   ├── constants/
│   └── design-system/
│
├── shell/
│   ├── GlobalNavigation/
│   ├── AdaptiveHeader/
│   └── MainLayout/
│
├── features/
│   ├── finance/
│   │   ├── dashboard/
│   │   ├── transactions/
│   │   ├── history/
│   │   ├── receipt-scan/
│   │   ├── categories/
│   │   ├── settings/
│   │   └── reports/
│   │
│   ├── daily-progress/
│   │
│   └── projects/
│
└── main.tsx

```
Folder daily-progress dan projects hanya disiapkan sebagai tempat pengembangan. Belum perlu berisi implementasi fitur.  
## 5. Global Application Shell  
Fondasi global yang dibuat sejak awal:  
**Global Navigation**  
* Tiga ruang: Keuangan, Harian, Project.  
* Navigasi menggunakan horizontal swipe.  
* Tap label untuk berpindah langsung.  
* Setiap ruang mempertahankan scroll position.  
* Transisi ringan dan tidak menggunakan animasi 3D berat.  
**Adaptive Header**  
* Greeting tampil ketika aplikasi dibuka.  
* Greeting tampil kembali ketika pengguna berpindah ruang.  
* Setelah sekitar 3 detik, header mengecil.  
* Perubahan tinggi dan opacity dibuat halus.  
**Design System**  
Warna dasar:  

| Token        | Warna   |
| ------------ | ------- |
| Deep Emerald | #075747 |
| Dark Forest  | #092C27 |
| Near Black   | #090B0F |
| Charcoal     | #17191D |
| Soft Mint    | #55E6B5 |
| Soft White   | #DCE7E3 |
| Muted Sage   | #91A49F |
  
Semua warna harus disimpan sebagai design tokens, bukan ditulis berulang secara hardcoded di setiap komponen.  
## 6. Database Design  
Database utama menggunakan IndexedDB melalui Dexie.js.  
**Tabel inti**  
**1. transactions**  

| Field           | Type    | Keterangan                  |
| --------------- | ------- | --------------------------- |
| id              | UUID    | Primary key                 |
| name            | String  | Nama transaksi              |
| amount          | Integer | Nominal dalam rupiah        |
| type            | Enum    | income / expense            |
| categoryId      | UUID    | Relasi kategori             |
| transactionDate | Date    | Tanggal dan waktu transaksi |
| notes           | String? | Catatan opsional            |
| source          | Enum    | manual / receipt_scan       |
| receiptId       | UUID?   | Referensi foto nota         |
| createdAt       | Date    | Waktu dibuat                |
| updatedAt       | Date    | Waktu diperbarui            |
| deletedAt       | Date?   | Waktu dihapus               |
  
Nominal disimpan sebagai integer rupiah, bukan floating-point, untuk menghindari kesalahan pembulatan.  
**2. categories**  
* id  
* name  
* type  
* icon  
* isDefault  
* isActive  
* createdAt  
* updatedAt  
**3. app_settings**  
Menyimpan:  
* Opening balance.  
* Opening balance date.  
* Currency.  
* Date format.  
* Security preferences.  
* Backup preferences.  
**4. receipts**  
Menyimpan:  
* id  
* localImagePath atau blob reference  
* merchantName  
* receiptDate  
* extractedAmount  
* processingStatus  
* createdAt  
**5. audit_logs**  
Mencatat perubahan penting:  
* Perubahan saldo awal.  
* Edit transaksi.  
* Penghapusan transaksi.  
* Restore transaksi.  
* Perubahan pengaturan penting.  
**6. backup_metadata**  
Menyimpan:  
* Last backup timestamp.  
* Backup status.  
* Backup version.  
* Backup identifier.  
Struktur final data backup lokal dan cloud: bagian 9.5.  
**Database rules**  
* Setiap tabel memiliki primary key yang stabil.  
* Database menggunakan versioned migration.  
* Jangan menghapus transaksi secara permanen ketika pengguna menekan Delete.  
* Transaksi masuk Trash dengan deletedAt.  
* Transaksi masuk Trash dengan deletedAt.  
* Transaksi di Trash tidak dihitung dalam saldo.  
* Permanent deletion dilakukan setelah 30 hari sesuai kebijakan produk.  
Tabel tambahan untuk Muka 2 dan 3 dibuat ketika kebutuhan fiturnya sudah dirancang. Jangan membuat skema database spekulatif sekarang.  
## 7. Business Logic  
**A. Balance Calculation**  
```
Current Balance =
Opening Balance
+ Total Income
- Total Expense

```
Saldo dihitung dari transaksi aktif dan saldo awal.  
Transaksi sebelum tanggal mulai pencatatan tidak dimasukkan dalam perhitungan.  
**B. Transaction Processing**  
Alur:  
```
User Input
    ↓
Parser
    ↓
Validation
    ↓
Transaction Preview
    ↓
User Confirmation
    ↓
Save to IndexedDB
    ↓
Refresh Balance and History

```
Parser V1 menggunakan rule-based parsing.  
Contoh:  
* kopi 25rb → Expense, Rp25.000.  
* gaji 5jt → Income, Rp5.000.000.  
* bensin 50 ribu → Expense, Rp50.000.  
Jika nominal tidak ditemukan, pengguna diminta mengisinya. Jika jenis transaksi ambigu, sistem meminta konfirmasi.  
**C. Duplicate Detection**  
Sistem memeriksa kemungkinan transaksi duplikat berdasarkan:  
* Nominal.  
* Nama transaksi.  
* Jenis transaksi.  
* Kedekatan waktu.  
Jika terdeteksi, tampilkan peringatan dan minta konfirmasi. Jangan otomatis menolak transaksi.  
**D. Transaction Editing**  
Edit harus memperbarui record yang sama, bukan membuat transaksi baru.  
Setelah perubahan:  
* Saldo dihitung ulang.  
* Ringkasan periode diperbarui.  
* Urutan riwayat disesuaikan jika tanggal berubah.  
## 8. Offline-First Strategy  
Fitur berikut harus bekerja tanpa internet:  
* Melihat saldo.  
* Melihat riwayat transaksi.  
* Membuat transaksi.  
* Mengedit dan menghapus transaksi.  
* Restore dari Trash.  
* Mengelola kategori.  
* Menghasilkan laporan dari data lokal.  
Service Worker menangani cache aplikasi dan aset statis.  
IndexedDB menjadi sumber data utama. Jangan menjadikan cloud sebagai sumber utama yang harus selalu tersedia agar aplikasi dapat digunakan.  
**Offline Scan Nota**  
* Kamera dapat digunakan jika browser dan izin perangkat mendukungnya.  
* Foto disimpan secara lokal.  
* OCR dapat menunggu koneksi internet.  
* Pengguna tetap harus memeriksa hasil OCR sebelum menyimpan transaksi.  
## 9. Backup and Restore  
Cloud hanya berfungsi sebagai backup, bukan real-time synchronization.  
**Backup**  
* Backup otomatis ketika aplikasi aktif dan internet tersedia.  
* Upaya backup dilakukan paling tidak setiap 24 jam ketika kondisi memungkinkan.  
* Tersedia tombol Backup Sekarang.  
* Tampilkan waktu backup terakhir.  
* Jika gagal, tampilkan status dan opsi retry.  
Catatan: PWA tidak dapat menjamin pekerjaan terjadwal berjalan tepat setiap 24 jam ketika aplikasi ditutup.  
**Restore**  
1. Tampilkan informasi backup yang tersedia.  
2. Tampilkan tanggal backup.  
3. Buat safety backup data lokal.  
4. Minta konfirmasi pengguna.  
5. Jalankan restore.  
6. Validasi hasil restore.  
Backup dienkripsi sebelum dikirim ke cloud. Desain pengelolaan kunci dan pemulihan ditetapkan pada bagian 9.1 sampai 9.11.  
### 9.1 Keputusan Product Owner (final)  
1. Cloud provider: Supabase (Auth, Storage privat, dan tabel metadata `backup_records`).  
2. Autentikasi: Email OTP.  
3. Enkripsi: envelope encryption. Recovery Key acak 256-bit, HKDF-SHA-256 menurunkan KEK per backup, DEK acak per backup, AES-256-GCM, dan AAD yang mengikat metadata ke ciphertext.  
4. Recovery Key ditampilkan satu kali saat pembuatan atau rotasi dan harus dikonfirmasi sebelum backup aktif.  
5. Retensi cloud: 7 backup sukses terbaru.  
6. Sampah ikut backup dengan `deletedAt` dipertahankan.  
7. Restore: replace-all, validasi penuh, safety snapshot, transaksi atomik, dan verifikasi.  
8. Safety snapshot: lokal, terenkripsi, retensi 7 hari.  
9. Rotasi Recovery Key: backup dengan key baru harus berhasil dan terverifikasi sebelum backup lama dihapus.  
10. PIN wajib untuk restore dan rotasi jika PIN aktif.  
11. `@supabase/supabase-js` disetujui dan hanya dipasang pada tahap T4.  
12. Arah penggunaan custom SMTP untuk pengiriman OTP disetujui. Provider SMTP belum dipilih (OPEN, bagian 9.11).  
### 9.2 Arsitektur  
* Lapisan: UI `features/backup` (tidak boleh mengimpor Supabase atau Dexie) → `BackupService` dan `RestoreService` di `core/services` → `core/backup` (serializer, validator, envelope kripto, parser Recovery Key) → repository dan adapter `core/platform` (crypto, network/gateway Supabase, storage/key store, lifecycle/Web Locks).  
* `@supabase/supabase-js` hanya diakses lewat gateway di `core/platform/network` dan dimuat dengan `import()` dinamis agar peluncuran offline tidak terdampak.  
* Tes arsitektur diperluas: UI tidak boleh mengimpor `@supabase/*`.  
### 9.3 Kriptografi  
**Recovery Key (RK)**  
* 32 byte acak dari CSPRNG. Biner: versi (1) + kunci (32) + checksum (2) = 35 byte. Checksum = 2 byte pertama SHA-256("NADI-RK" || versi || kunci).  
* Encoding Crockford base32, 56 karakter, ditampilkan 14 kelompok × 4 karakter dipisah "-". Input dinormalisasi (huruf besar, buang spasi dan "-", O→0, I/L→1) lalu divalidasi berurutan: panjang, karakter, versi, checksum.  
* Checksum hanya mendeteksi salah ketik. Kebenaran kunci dibuktikan oleh tag AES-GCM saat dekripsi.  
* Konfirmasi sebelum backup aktif: pengguna mengetik ulang bagian acak RK (rancangan: 3 kelompok acak).  
* RK tidak pernah disimpan di perangkat, cloud, maupun log. RK lama tidak dapat ditampilkan lagi.  
**Kunci dan envelope**  
* Perangkat menyimpan "handle" HKDF (CryptoKey non-extractable yang dibuat dari RK) di IndexedDB agar backup otomatis tidak meminta RK. Non-extractable adalah jaminan tingkat API, bukan jaminan perlindungan disk.  
* Per backup: salt acak 16 byte; KEK = HKDF-SHA-256(handle, salt, info `nadi-backup-kek-v1|kid`) sebagai kunci AES-256-GCM untuk wrap/unwrap; DEK = kunci AES-256-GCM acak baru.  
* DEK dibungkus KEK dengan AES-GCM (IV 96-bit acak, AAD `NADI-wrap-v1|backupId|kid`). Payload dienkripsi DEK (IV 96-bit acak, AAD = byte header persis seperti tersimpan).  
* Setiap KEK dan DEK dipakai satu kali. API enkripsi tidak menerima kunci atau IV dari pemanggil sehingga nonce tidak dapat terpakai ulang.  
* PIN tidak pernah dipakai sebagai kunci.  
**Siklus hidup DEK dan KEK (Web Crypto)**  
* DEK dibuat dengan `generateKey` (AES-GCM 256) dengan `extractable: true` dan usage `["encrypt"]` saja. Extractable diperlukan hanya karena `wrapKey` mengekspor kunci yang dibungkus; Web Crypto mensyaratkan kunci yang dibungkus bersifat extractable. Tidak ada usage `decrypt` pada DEK saat backup.  
* Urutan dalam satu fungsi enkripsi: turunkan KEK → buat DEK → `wrapKey` (`raw`, AES-GCM, IV acak, AAD) → enkripsi payload dengan DEK → fungsi selesai. KEK dan DEK hanya variabel lokal fungsi itu; tidak disimpan di state, store, IndexedDB, closure berumur panjang, atau log.  
* DEK tidak pernah disimpan atau dikirim dalam bentuk plaintext. Aplikasi tidak memanggil `exportKey` atas DEK; satu-satunya bentuk DEK di luar objek `CryptoKey` adalah `wrappedDek` (48 byte: 32 byte kunci + 16 byte tag), yang sudah dibungkus KEK.  
* KEK diturunkan dengan `deriveKey` (`extractable: false`, usage `["wrapKey","unwrapKey"]`) dari handle HKDF. Handle dibuat dengan `importKey` HKDF yang menurut spesifikasi harus non-extractable.  
* Restore: `unwrapKey` (`raw`, AES-GCM dengan IV dan AAD dari header) menghasilkan DEK dengan `extractable: false` dan usage `["decrypt"]`. DEK ini tidak dapat diekspor oleh kode aplikasi, dipakai satu kali untuk mendekripsi payload, lalu dilepas.  
* "Melepas" berarti tidak lagi memegang referensi (variabel lokal keluar dari cakupan) sehingga objek dapat dikumpulkan garbage collector. Web Crypto tidak menyediakan operasi penghapusan (zeroization) `CryptoKey`, dan waktu pengumpulan tidak dapat dipastikan. Spesifikasi dan runtime JavaScript tidak menjamin material kunci terhapus dari memori. Selama DEK extractable masih hidup (saat backup), kode lain di halaman yang memegang referensinya dapat mengeksportnya; jendelanya singkat, dan payload plaintext berada di memori JavaScript selama proses yang sama. Tidak ada klaim keamanan memori di luar itu.  
* Alternatif yang tidak dipilih: membangkitkan 32 byte mentah dan membungkusnya manual memungkinkan penimpaan byte (`fill(0)`) tetapi menaruh kunci mentah di heap JavaScript dan meninggalkan jalur standar `wrapKey`.  
* Sifat API di atas diuji pada prototipe (Node dan Chrome 157 desktop): `wrapKey` AES-GCM dengan AAD, `unwrapKey` ke kunci non-extractable, AAD salah ditolak. Safari iOS dan Chrome Android belum diuji (OPEN 5).  
**Format berkas:** `magic(8) | panjangHeader(u32) | header(JSON UTF-8) | ciphertext`. Header: `formatVersion`, `encVersion`, `backupId`, `createdAt`, `kid`, `appVersion`, `dbSchemaVersion`, `compression` (gzip atau none), `kdf` {name, salt, info}, `wrap` {alg, iv, wrappedDek}, `payload` {alg, iv}. Header bersifat publik; jumlah baris dan saldo berada di dalam payload terenkripsi.  
**Versi:** `kid` mengidentifikasi Recovery Key. `encVersion` atau `formatVersion` yang tidak dikenal ditolak dengan pesan untuk memperbarui aplikasi. Kecocokan sebuah RK dengan `kid` dibuktikan oleh `unwrapKey` yang berhasil (`kid` tidak diturunkan dari RK).  
**Rotasi Recovery Key** (PIN wajib jika aktif). Status kunci lokal (usulan skema: lihat "Struktur `backup_keys`" di bawah): `pending` (RK baru dibuat, belum dikonfirmasi), `active` (dipakai untuk backup baru), `retiring` (hanya untuk membuka backup lama).  
1. Buat RK dan `kid` baru, tampilkan satu kali, pengguna mengonfirmasi. Handle baru disimpan sebagai `pending`. RK lama tetap `active` dan tidak ada yang dihapus. Jika pengguna membatalkan sebelum konfirmasi, handle `pending` dibuang tanpa dampak ke cloud.  
2. Buat backup dengan kunci baru sampai `backup_records` tercatat (alur 9.6, termasuk verifikasi). Jika gagal, kunci lama tetap `active`, tidak ada backup lama yang dihapus, dan rotasi dapat diulang.  
3. Setelah backup kunci baru tercatat: kunci baru menjadi `active` dan kunci lama menjadi `retiring` dalam satu transaksi lokal. Backup berikutnya memakai kunci baru.  
4. Hapus backup ber-`kid` lama satu per satu (objek dulu, baris terakhir). Kegagalan sebagian tidak menghentikan aplikasi: backup lama yang tersisa tetap dapat dibuka karena handle `retiring` dipertahankan. Penghapusan diulang pada backup berikutnya dan saat aplikasi dibuka sampai tidak ada lagi catatan `kid` lama.  
5. Handle `retiring` dilepas (dihapus dari `backup_keys`) hanya jika (a) daftar `backup_records` terbaru tidak lagi memuat `kid` itu dan (b) tidak ada safety snapshot lokal ber-`kid` itu (snapshot memakai kunci aktif saat dibuat dan tidak dapat dibuka tanpa handle-nya; paling lama 7 hari).  
6. Selama transisi, RK lama dan baru sama-sama berlaku. UI menyatakan "Rotasi belum selesai: simpan Recovery Key lama sampai backup lama terhapus" dan baru menyatakan RK lama boleh dibuang setelah langkah 5 selesai.  
7. Rotasi baru diizinkan saat masih ada handle `retiring` (masing-masing dilepas sendiri), tetapi ditolak saat masih ada handle `pending`. Retensi 7 backup berlaku untuk `kid` aktif; backup `kid` `retiring` tidak dihitung dan dihapus oleh langkah 4.  
8. Perangkat baru saat transisi: pengguna yang hanya memiliki RK baru dapat membuka backup ber-`kid` baru; backup ber-`kid` lama ditandai "memerlukan Recovery Key lama".  
**Struktur `backup_keys` (USULAN; menunggu persetujuan sebelum T2, tidak diimplementasikan):** satu baris tidak memadai, karena rotasi memerlukan dua handle sekaligus dan menimpa handle pada satu baris membuat backup lama yang belum terhapus tidak dapat dibuka di perangkat ini. Usulan paling sederhana: `backup_keys` berkunci `kid` dengan kolom `handle`, `status` (`pending`, `active`, `retiring`), `createdAt`, `confirmedAt`; paling banyak satu `active` dan satu `pending`, `retiring` boleh lebih dari satu. `keyConfirmedAt` berpindah dari `backup_metadata` ke `confirmedAt` per kunci karena konfirmasi berlaku per Recovery Key. Alternatif yang ditolak: satu baris dengan field `previous`, karena hanya mampu satu transisi dan gagal bila rotasi kedua dimulai saat penghapusan pertama belum selesai.  
**Perangkat baru:** login Email OTP → masukkan RK → handle dibuat → KEK diturunkan dari header setiap backup → DEK dibuka → dekripsi.  
**Kehilangan kunci:** jika RK hilang tetapi perangkat lama masih dapat diakses, backup tetap berjalan dari perangkat itu dan pengguna harus melakukan rotasi segera. Jika RK dan perangkat sama-sama hilang, tidak ada escrow di server dan backup tidak dapat dibuka.  
**Status validasi:** algoritma dan uji manipulasi (ciphertext, header, backupId, kid, wrap dari backup lain, RK salah) lulus pada prototipe di luar repo; persistensi handle HKDF diuji di Chrome 157 desktop lintas penutupan peramban. Safari iOS dan Chrome Android belum diuji (OPEN, bagian 9.11).  
### 9.4 Payload backup  
* Hanya empat tabel: `transactions` (termasuk Sampah dengan `deletedAt`), `categories`, `financial_profile`, `audit_logs`. Daftar tabel ditulis eksplisit, bukan enumerasi seluruh tabel database.  
* Tidak pernah ikut payload dan tidak pernah tersentuh restore: `security_credentials`, `backup_metadata`, `backup_keys`, `restore_snapshots`, dan state UI. Payload yang memuat `security_credentials` ditolak.  
* Struktur: `{format:"nadi-backup", formatVersion, createdAt, appVersion, dbSchemaVersion, tables, manifest}`; `manifest` berisi jumlah baris per tabel, saldo awal, dan saldo saat ini.  
* Serialisasi: JSON biasa mengubah `Date` menjadi string, padahal riwayat audit memuat `Date` bersarang di `before`/`after`. `Date` diberi penanda tipe (`{"$d":"ISO"}`) dan dipulihkan saat dibaca; replacer harus memakai `this[key]` karena `Date.toJSON` dipanggil lebih dulu. Validator menjaga bentuk audit agar objek data tidak terbaca sebagai `Date`.  
* `formatVersion` (wadah dan payload), `encVersion` (kripto), dan `dbSchemaVersion` (Dexie) terpisah. Payload skema lama dinaikkan lewat fungsi upgrade payload (termasuk pemetaan ID kategori bawaan lama).  
* Kompresi gzip opsional (`CompressionStream`); bila tidak tersedia, `compression` bernilai none.  
### 9.5 Data lokal dan cloud  
**Lokal** (migrasi berversi; tidak masuk payload; tidak tersentuh transaksi restore):  
* `backup_metadata` (satu baris): `lastSuccessAt`, `lastAttemptAt`, `status` (idle, running, failed, needs-login), `lastErrorCode`, `lastBackupId`, `keyConfirmedAt` (penempatan `keyConfirmedAt` ditinjau ulang pada usulan rotasi di 9.3).  
* `backup_keys`: `kid`, handle HKDF, `createdAt`. Bentuk satu baris tidak memadai untuk rotasi; usulan multi-baris per `kid` dengan `status` ada di 9.3 dan menunggu persetujuan sebelum T2 (OPEN 8).  
* `restore_snapshots` (satu baris): safety snapshot terenkripsi, retensi 7 hari.  
**Cloud:**  
* Tabel `backup_records`: `id` (= `backupId`), `user_id`, `storage_path` (unik), `created_at`, `file_size`, `sha256` ciphertext, `backup_version`, `encryption_version`, `db_schema_version`, `app_version`, `kid`. RLS aktif; pengguna hanya mengakses miliknya; tanpa update (immutable).  
* Bucket privat `personal-backups`; objek `{user_id}/{backupId}.nadi`; tanpa upsert atau overwrite.  
* Nama dan struktur final dikunci saat implementasi. Verifikasi RLS dan policy Storage masih OPEN (bagian 9.11).  
### 9.6 Alur backup  
* Setup: login Email OTP → buat RK → tampilkan satu kali → konfirmasi → simpan handle → backup pertama → `keyConfirmedAt` terisi. Backup tidak aktif sebelum konfirmasi.  
* Urutan backup. Backup dinyatakan BERHASIL hanya setelah langkah 5; UI menampilkan "memverifikasi" sebelum itu dan tidak pernah menampilkan sukses lebih awal.  
1. Baca keempat tabel dalam satu transaksi baca → serialisasi → validasi → gzip (opsional) → enkripsi (envelope, 9.3). Hitung ukuran dan SHA-256 seluruh berkas (header + ciphertext) secara lokal.  
2. Unggah objek `{user_id}/{backupId}.nadi` tanpa upsert.  
3. Verifikasi objek yang diunggah: ukuran objek di Storage sama dengan ukuran lokal, dan SHA-256 berkas yang diunduh kembali sama dengan SHA-256 lokal. Ini memeriksa keutuhan ciphertext, bukan mendekripsinya; keabsahan dekripsi dibuktikan oleh tag AES-GCM saat restore. Biayanya satu unduhan sebesar berkas (batas file paket Free 50 MB).  
4. Sisipkan baris `backup_records` (`id` = `backupId`, `sha256`, `file_size`, `kid`, versi) sebagai penanda backup sah. Sisipan idempoten karena kunci utamanya `backupId`: galat kunci ganda saat retry berarti baris sudah ada dan diperiksa, bukan dianggap gagal.  
5. BERHASIL: perbarui `backup_metadata` (`lastSuccessAt`, `lastBackupId`, status idle).  
6. Jalankan retensi (9.8).  
* Penanganan kegagalan per tahap:  
* Tahap 1 gagal (baca, serialisasi, validasi, enkripsi): tidak ada yang diunggah; status failed beserta kode galat. Galat deterministik (validasi atau enkripsi) tidak di-retry otomatis.  
* Tahap 2 gagal (jaringan, 5xx, 429, sesi): tidak ada catatan. Hasil unggahan dapat tidak pasti (respons hilang), jadi retry adalah putaran baru dengan `backupId` dan enkripsi baru; objek dari percobaan sebelumnya yang mungkin ada menjadi yatim dan dibersihkan (9.8).  
* Tahap 3 gagal (objek tidak ada, ukuran atau hash berbeda, unduhan gagal): hapus objek yang baru diunggah (upaya terbaik), jangan buat catatan, status failed (`verify-failed` untuk ketidakcocokan). Jika penghapusan gagal, objek menjadi yatim.  
* Tahap 4 gagal (jaringan, RLS, sesi): ulangi sisipan secara terbatas dalam putaran yang sama; jika tetap gagal, hapus objek (upaya terbaik) dan tandai failed. Objek tanpa catatan adalah yatim: tidak pernah ditawarkan untuk restore dan bukan backup yang sah.  
* Tahap 5 gagal (tulis lokal): backup cloud tetap sah; `lastSuccessAt` dikoreksi pada putaran berikutnya karena daftar `backup_records` adalah sumber kebenaran.  
* Tahap 6 gagal (retensi): backup tetap berhasil; kelebihan backup dipangkas pada putaran berikutnya.  
* Aplikasi ditutup sebelum tahap 4 selesai: tidak ada catatan sehingga bukan backup; objek sisa menjadi yatim.  
* Otomatis: saat aplikasi dibuka atau tampil kembali, lebih dari 24 jam sejak backup sukses, ada sesi, aplikasi aktif dan tidak terkunci. Tidak mengandalkan Background Sync. Web Locks mencegah backup atau restore ganda antar-tab.  
* Seluruh pekerjaan asinkron non-IndexedDB (kripto, jaringan, kompresi) dilakukan di luar transaksi IndexedDB; menunggunya di dalam transaksi menutup transaksi lebih awal.  
### 9.7 Alur restore, safety snapshot, dan rollback  
1. Login Email OTP → daftar backup (tanggal, ukuran) → pilih backup.  
2. Masukkan Recovery Key → unduh → cek ukuran dan hash → dekripsi.  
3. Validasi versi dan struktur; naikkan payload skema lama.  
4. Validasi relasi: ID unik, nominal bilangan bulat aman > 0, tanggal valid, satu profil `main`, setiap `categoryId` ada dan jenisnya sesuai, kategori bawaan lengkap, audit orphan ditangani (aturan OPEN, bagian 9.11).  
5. Konfirmasi replace-all dan, jika PIN aktif, PIN.  
6. Buat safety snapshot terenkripsi (dilewati bila belum ada `financial_profile`). Jika gagal, restore dibatalkan.  
7. Satu transaksi Dexie terpisah yang hanya mencakup empat tabel payload (bukan `NadiDatabase.runInTransaction`, yang mencakup `security_credentials`): kosongkan, isi ulang, lalu verifikasi jumlah baris dan saldo terhadap `manifest`. Ketidakcocokan melempar error sehingga seluruh transaksi dibatalkan.  
8. Setelah berhasil: `purgeExpiredTrash()`, muat ulang UI, ringkasan hasil. Di perangkat baru tanpa PIN, tawarkan pengaturan PIN.  
9. Rollback: "Batalkan pemulihan" memulihkan dari safety snapshot melalui jalur transaksi yang sama, tersedia selama retensi safety snapshot (7 hari).  
### 9.8 Retensi, error, retry, dan offline  
* Retensi: hanya backup yang catatannya sudah tercatat (setelah verifikasi, 9.6) dan ber-`kid` aktif dihitung. Setelah backup baru berhasil, backup di luar 7 terbaru dihapus (objek dulu, baris terakhir). Gagal menghapus tidak membatalkan backup. Backup ber-`kid` lama setelah rotasi dihapus oleh proses di 9.3 langkah 4, tidak dihitung dalam 7.  
* Objek yatim (ada di Storage tanpa catatan `backup_records`) dibersihkan pada backup berikutnya: daftar folder pengguna, hapus objek yang tidak dirujuk catatan dan lebih tua dari masa tenggang (rancangan: 1 jam) agar unggahan yang sedang berjalan tidak terhapus. Catatan tanpa objek (mis. penghapusan objek berhasil tetapi baris gagal) dibuang saat daftar dibaca. Membutuhkan izin daftar/hapus pada Storage (OPEN 3).  
* Offline atau jaringan putus: status failed, tidak ada `backup_records` baru, dicoba lagi saat aplikasi aktif.  
* Galat 5xx atau 429: backoff 1, 5, 15 menit, maksimal 3 kali per sesi tampil.  
* Sesi tidak ada atau gagal diperbarui: status needs-login tanpa loop retry; pemakaian lokal tidak terhalang.  
* Aplikasi ditutup saat unggah: tidak ada catatan, bukan sukses. Aplikasi ditutup saat restore: sebelum transaksi tidak ada perubahan; saat transaksi dibatalkan IndexedDB.  
* Notifikasi hanya di dalam aplikasi (banner dan Profil > Data & Backup).  
### 9.9 Batasan keamanan dan platform  
* Supabase hanya menyimpan ciphertext, tetapi metadata terlihat (waktu, ukuran, `kid`, versi).  
* Sesi Supabase dan handle kunci berada di profil peramban yang sama dengan data (Blueprint 9.3). Database lokal tetap tidak dienkripsi.  
* PIN hanya melindungi antarmuka; perangkat yang terbuka dapat membuat backup memakai handle.  
* Web Crypto, Web Locks, dan CryptoKey di IndexedDB memerlukan HTTPS atau localhost.  
* `navigator.storage.persist()` tidak menjamin penyimpanan tidak dihapus; minta dan tampilkan statusnya.  
* Batas file Supabase paket Free 50 MB dan upload standar disarankan sampai 6 MB (dokumentasi resmi); foto nota di masa depan memerlukan desain terpisah.  
* Email bawaan Supabase dibatasi 2 email per jam menurut dokumentasi resmi, sehingga OTP praktis memerlukan SMTP kustom. Email OTP secara bawaan mengirim magic link; kode memerlukan template yang memuat `{{ .Token }}`.  
### 9.10 Tahapan implementasi  
* T0 — Persetujuan dan konfigurasi: item OPEN pada 9.11. Tidak ada kode.  
* T1 — Inti murni: serializer `Date` bertanda, validator, envelope kripto, parser Recovery Key, beserta tes. Bergantung pada: persetujuan memulai.  
* T2 — Penyimpanan lokal: migrasi v4 (`backup_metadata`, `backup_keys`, `restore_snapshots`), repository, key store. Bergantung pada: T1 dan penyelesaian OPEN 8.  
* T3 — Restore lokal: transaksi restore terpisah, safety snapshot, rollback, verifikasi, tes atomik tanpa jaringan. Bergantung pada: T1, T2.  
* T4 — Gateway Supabase: OTP, unggah, daftar, unduh, pangkas, pembersihan yatim, tes RLS dua pengguna. `@supabase/supabase-js` dipasang hanya di tahap ini. Bergantung pada: T0.  
* T5 — Orkestrasi: `BackupService` (manual, otomatis, retry, Web Locks). Bergantung pada: T2, T3, T4.  
* T6 — UI: wizard setup, wizard restore, Profil > Data & Backup, Informasi Penyimpanan. Bergantung pada: T5.  
* T7 — Pengerasan: uji perangkat nyata, tinjauan keamanan, uji PWA. Bergantung pada: T6.  
### 9.11 Keputusan yang masih OPEN  
1. Provider SMTP untuk OTP (arah custom SMTP sudah disetujui).  
2. Izin eksplisit untuk mengubah konfigurasi Supabase (project, bucket, RLS, migrasi SQL, template email, SMTP).  
3. Verifikasi RLS dan policy Storage SELECT/DELETE berbasis folder (hanya contoh INSERT yang terdokumentasi; uji dua pengguna).  
4. Perilaku refresh sesi saat offline (tidak dinyatakan di dokumentasi Supabase yang dibaca).  
5. Pengujian nyata Android Chrome dan iOS Safari/PWA (AES-GCM wrapKey dengan AAD, HKDF, penyimpanan CryptoKey, persistensi).  
6. Dampak ukuran bundle `@supabase/supabase-js`.  
7. Aturan validasi dan penanganan audit log orphan (tolak atau buang; validasi bentuk audit; Zod atau validator manual, karena bagian 2 menyebut Zod yang belum terpasang).  
8. Skema lokal sebelum T2: (a) persetujuan usulan `backup_keys` multi-baris per `kid` dengan `status` untuk rotasi (9.3); (b) konflik `app_settings` (Blueprint 4.4 dan bagian 6 dokumen ini: "Backup preferences", `backupEnabled`) dengan `backup_metadata` dan `backup_keys`. Belum diputuskan dan belum ada perubahan skema.  
## 10. Security  
Fitur keamanan V1:  
* PIN 6 digit.  
* Biometric authentication jika didukung.  
* PIN sebagai fallback.  
* Auto-lock setelah aplikasi berada di background selama 1 menit.  
* Jika PIN aktif, PIN wajib untuk restore backup dan rotasi Recovery Key.  
Catatan teknis penting:  
PIN dan auto-lock pada PWA terutama melindungi akses melalui antarmuka aplikasi. Keduanya tidak otomatis mengenkripsi seluruh data di IndexedDB. Enkripsi backup sudah ditetapkan (bagian 9.3); perlindungan data lokal tetap harus dievaluasi secara terpisah (bagian 15 butir 5).  
Gunakan Web Crypto API untuk kebutuhan kriptografi yang sesuai. Jangan menyimpan PIN dalam bentuk teks biasa.  
## 11. Camera, OCR, dan Export  
**Camera**  
Gunakan API kamera browser dengan fallback ke upload galeri.  
Implementasi harus menangani:  
* Permission denied.  
* Kamera tidak tersedia.  
* Pengguna membatalkan proses.  
* Gagal mengambil gambar.  
**OCR**  
OCR hanya mengekstrak:  
* Nama merchant.  
* Tanggal.  
* Total pembayaran.  
* Kategori pengeluaran.  
Setiap hasil OCR harus dapat diedit. Nominal yang tidak terbaca tidak boleh ditebak.  
Provider OCR belum ditentukan.  
**Export**  
**CSV**  
* Export semua transaksi.  
* Export berdasarkan periode atau filter.  
* Kolom: tanggal, nama, jenis, kategori, nominal, catatan, sumber.  
**PDF**  
* Ringkasan pemasukan.  
* Ringkasan pengeluaran.  
* Selisih bersih.  
* Saldo.  
* Daftar transaksi berdasarkan periode.  
## 12. PWA and Capacitor Readiness  
**Tahap PWA**  
* Web App Manifest.  
* Service Worker.  
* HTTPS.  
* Installable app.  
* Offline app shell.  
* IndexedDB.  
* Responsive layout untuk perangkat mobile.  
**Tahap Capacitor**  
Ketika aplikasi sudah stabil, Capacitor digunakan untuk membungkus proyek web menjadi aplikasi Android/iOS.  
Fitur yang perlu disiapkan melalui platform adapter:  
* Camera.  
* Biometrics.  
* Secure storage.  
* File system.  
* Notifications.  
* Backup scheduling.  
Jangan mengakses API browser atau native secara langsung dari business logic. Gunakan interface agar implementasi platform dapat diganti.  
## 13. Testing Requirements  
Sebelum rilis V1, lakukan pengujian:  

| Area        | Pengujian                                  |
| ----------- | ------------------------------------------ |
| Transaction | Tambah, edit, delete, restore              |
| Balance     | Perhitungan saldo dan saldo awal           |
| Parser      | Format nominal dan jenis transaksi         |
| Duplicate   | Peringatan transaksi serupa                |
| History     | Filter, pencarian, pengurutan              |
| Offline     | Penggunaan tanpa internet                  |
| Backup      | Backup, enkripsi dan dekripsi, gagal backup, retry, retensi 7 backup |
| Restore     | Validasi, safety snapshot, restore atomik, rollback, verifikasi |
| Cloud       | RLS dua pengguna, Storage SELECT/DELETE, sesi saat offline (OPEN) |
| OCR         | Hasil terbaca dan tidak terbaca            |
| Security    | PIN, auto-lock, biometric fallback         |
| PWA         | Install, refresh, offline launch           |
| UI          | Mobile responsiveness dan swipe navigation |
  
Target utama: tidak ada transaksi yang hilang atau terhitung ganda akibat operasi normal aplikasi.  
## 14. Development Sequence  
Pengembangan dibagi menjadi beberapa tahap:  
**Phase 1 — Foundation**  
**Phase 1 — Foundation**  
* Setup React, Vite, TypeScript.  
* Setup design system.  
* Setup global application shell.  
* Global navigation tiga ruang.  
* Adaptive header.  
* IndexedDB dan migration system.  
**Phase 2 — Finance Core**  
* Opening balance.  
* Transaction database.  
* Transaction parser.  
* Transaction preview.  
* Manual transaction form.  
* Balance calculation.  
**Phase 3 — Finance Interface**  
* Beranda.  
* Riwayat.  
* Search dan filter.  
* Transaction detail.  
* Edit, Trash, Restore.  
**Phase 4 — Advanced Features**  
* Scan nota dan OCR.  
* Profile dan Settings.  
* PIN dan biometric.  
* CSV dan PDF export.  
**Phase 5 — Reliability**  
* Offline testing.  
* Backup dan restore.  
* Security review.  
* Performance optimization.  
* PWA installation testing.  
**Phase 6 — Release**  
* Deploy PWA.  
* Uji pada perangkat nyata.  
* Perbaikan bug.  
* Evaluasi penggunaan sebelum melanjutkan Muka 2.  
   
⸻  
   
## 15. Keputusan Teknis yang Masih Terbuka  
Sebelum coding dimulai, ada beberapa keputusan yang harus dikunci:  
1. **Cloud backup provider:** DIPUTUSKAN: Supabase (bagian 9.1).  
2. **Cloud backup provider:** duplikat butir 1 (sudah diputuskan: Supabase).  
3. **OCR provider:** layanan cloud yang sesuai biaya dan akurasi.  
4. **OCR provider:** layanan cloud yang sesuai biaya dan akurasi.  
5. **Local data encryption:** cakupan enkripsi dan pengelolaan kunci. MASIH OPEN dan terpisah dari enkripsi backup (bagian 9.3).  
6. **Local data encryption:** cakupan enkripsi dan pengelolaan kunci.  
7. **Hosting:** platform deployment PWA.  
8. **Hosting:** platform deployment PWA.  
9. **UI implementation:** pendekatan komponen dan animasi yang konsisten.  
10. **UI implementation:** pendekatan komponen dan animasi yang konsisten.  
11. **Autentikasi backup:** DIPUTUSKAN: Email OTP (bagian 9.1).  
12. **Enkripsi backup dan pengelolaan Recovery Key:** DIPUTUSKAN: envelope encryption (bagian 9.3).  
13. **Hal pelaksanaan backup yang masih OPEN:** bagian 9.11.  
Rekomendasi saya: jangan menunda seluruh proyek hanya karena lima keputusan ini. Kita bisa membangun fondasi dan Finance Core terlebih dahulu, tetapi kontrak interface backup, OCR, dan security harus ditetapkan sebelum fitur terkait dibuat.  
## 16. Definition of Done — V1  
Muka 1 dinyatakan siap digunakan ketika:  
* Seluruh fitur dalam Scope V1 PRD berfungsi.  
* Data tetap tersedia setelah aplikasi ditutup dan dibuka kembali.  
* Fitur inti berjalan offline.  
* Saldo selalu sesuai dengan transaksi aktif.  
* Tidak ada transaksi yang terhitung ganda.  
* Backup dan restore sudah diuji.  
* PWA dapat di-install dan digunakan di perangkat mobile.  
* Tidak ada bug kritis pada alur pencatatan transaksi.  
**Prinsip akhir:** bangun satu aplikasi yang benar-benar dapat digunakan sehari-hari, bukan tiga ruang yang terlihat lengkap tetapi belum dapat diandalkan.  
