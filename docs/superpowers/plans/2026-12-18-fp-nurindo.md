# FP Nurindo Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Aplikasi web (PWA) yang membaca gambar invoice "Faktur Penjualan" PT Nurindo Kharisma Arrahmah (JPEG dari WhatsApp) di perangkat dan membuat XML faktur keluaran Coretax.

**Architecture:** Salinan FP MMM (`github.com/Vill0701/fp-mmm`, commit 8003b5a) dengan pembaca PDF diganti pembaca gambar. Gambar → skala abu-abu → deteksi garis tabel (`src/grid.js`) → tiap sel diperbesar dan dibaca Tesseract (`src/read-image.js`, mesin OCR disuntikkan) → objek invoice berbentuk sama dengan keluaran `parseInvoices` FP MMM (`src/nota.js`) → `computeFaktur` FP MMM (mode harga termasuk PPN) → XML. Isian hasil OCR bisa dibetulkan di aplikasi (`applyEdits`).

**Tech Stack:** JavaScript ES module tanpa bundler, `node --test`, tesseract.js 7 + tesseract.js-core + `@tesseract.js-data/eng` 4.0.0_best_int (di-vendor ke `vendor/tesseract/`), jpeg-js (devDependency untuk tes Node), Playwright (sudah terpasang di container) untuk uji browser.

**Spec:** `docs/superpowers/specs/2026-12-18-fp-nurindo-design.md`

## Global Constraints

- Gambar tidak dikirim ke mana pun; OCR jalan di perangkat, file Tesseract dari origin aplikasi sendiri (CSP `default-src 'self'`, tambah `'wasm-unsafe-eval'` di script-src dan `blob:` hanya kalau perlu).
- Repo kode tidak boleh memuat data: folder `contoh/` (gambar & Excel contoh) gitignored; hook `.githooks/pre-commit` FP MMM ikut disalin dan diaktifkan (`git config core.hooksPath .githooks`). Tes yang butuh `contoh/` di-skip kalau folder tidak ada.
- Nama: "FP Nurindo"; cache service worker `fp-nurindo-v1` (hanya hapus cache berawalan `fp-nurindo-`); repo data default `fp-nurindo-data`; nama file default `{DD}-{MM} FP Nurindo`.
- Harga invoice termasuk PPN: `summary = { subTotal, ppn, total }` dengan `total` = Grand Total; DPP tercetak harus = Sub Total − PPN.
- Invoice yang angkanya tidak lolos pengecekan tidak boleh masuk XML (level `error`).
- Semua teks UI dan pesan dalam Bahasa Indonesia, gaya FP MMM.
- Commit langsung ke `main` di `Vill0701/fp-nurindo` (permintaan pengguna, tanpa PR). Akhiri pesan commit dengan baris atribusi sesi.

## Review Focus

- Gambar yang dipotong berbeda (tepi kiri terpotong, tabel 1 baris, ±470–506 px lebar): garis tegak dicari relatif terhadap tinggi tabel, bukan tinggi gambar → tes `findGrid` dengan tabel pendek (Task 2).
- Sel kosong di area barang (baris kosong bergaris di bawah barang terakhir) tidak boleh jadi baris barang → tes `buildInvoice` mengabaikan baris tanpa No/nama/angka (Task 3).
- Gambar yang sama dikirim dua kali (No Faktur sama) → hanya satu dipakai, yang lain ditandai (Task 6, tes `dedupeByNumber`).
- Nama pelanggan di invoice tanpa "PT"/titik, atau salah baca 1–2 huruf → saran nama terdekat (Task 5, tes `suggestCustomers`).
- Angka salah baca (mis. "92000" tanpa titik, "Rp" terbaca "Ro") → `parseRupiah` toleran, dan kalau hasilnya tetap tidak konsisten pengecekan menahan faktur (Task 3).

---

### Task 1: Kerangka dari FP MMM

**Files:**
- Create (salin dari FP MMM): `index.html`, `sw.js`, `manifest.webmanifest`, `icon.svg`, `.nojekyll`, `.gitattributes`, `.gitignore`, `.githooks/pre-commit`, `.vscode/extensions.json`, `package.json`, `package-lock.json`, `app/*`, `src/{calc,coretax-pdf,csv,kode-barang,master,money,pdf-text,satuan,search,version,xlsx,xml}.js`, `scripts/{serve,kode-barang,vendor}.mjs`, `vendor/pdfjs/*`, `tests/{master,rahasia,xlsx,app,search,calc}.test.js`
- Modify: `README.md` (ditulis ulang untuk FP Nurindo), nama-nama di Global Constraints
- Tidak disalin: `src/parser.js`, `tests/parser.test.js`, `tests/contoh.test.js`, `docs/` FP MMM

PDF.js tetap dipakai untuk mencocokkan PDF faktur Coretax (`coretax-pdf.js`). `calc.js` saat ini mengimpor `isStamp, parseNumber` dari `parser.js`: pindahkan keduanya ke `src/nota.js` sementara (Task 3 mengisinya).

- [ ] Salin file, ganti nama (grep `FP MMM|fp-mmm` harus kosong kecuali README yang menyebut asalnya).
- [ ] `npm install && npm test` → semua tes lulus.
- [ ] Salin `/tmp/.../scratchpad/in/2026-12-16/*.jpeg` dan Excel pelanggan ke `contoh/` (gitignored); `git status` tidak menampilkannya.
- [ ] Commit "Kerangka FP Nurindo dari FP MMM".

### Task 2: Deteksi garis tabel (`src/grid.js`)

**Interfaces:**
- Produces:
  - `type Gray = { width: number, height: number, data: Uint8Array }` (0 = hitam)
  - `toGray(rgba: Uint8ClampedArray, width, height): Gray`
  - `scale(img: Gray, factor: number): Gray` (bilinear)
  - `crop(img: Gray, box: {x0,y0,x1,y1}, pad = 0): Gray` (padding putih)
  - `toPgm(img: Gray): Uint8Array` (P5; Tesseract/leptonica membaca PNM di Node dan browser)
  - `findGrid(img: Gray): { vlines: number[], hlines: number[] }` — x garis tegak dan y garis datar (piksel gambar asli, satu angka per garis tebal)
  - `tableLayout(grid, img): { columns: {no,name,qty,price,total: [x0,x1]}, header: [y0,y1], rows: [y0,y1][], summaryTop: number, top: number }` — `top` = garis datar di atas "Pelang"; `header` baris judul NOMOR…JUMLAH; `rows` tiap baris barang (antar garis datar berurutan di bawah judul sampai garis terakhir sebelum area ringkasan).

Garis tegak: kolom piksel dengan deret gelap terpanjang ≥ 60% dari (y garis datar terakhir − y garis judul). Lima kolom = lima pasang garis tegak berurutan di dalam tabel; kalau garis paling kiri tidak ada (gambar terpotong), tepi gambar dipakai.

- [ ] Tes (gambar sintetis buatan tes): tabel 5 kolom/3 baris → `vlines`, `hlines` sesuai ±1 px; tabel 1 baris pada gambar 470×260 tetap memberi 5 kolom; `toPgm` header `P5\n{w} {h}\n255\n`.
- [ ] Tes dengan `contoh/` (skip kalau tidak ada): ke-59 gambar memberi 5 kolom dan ≥ 1 baris barang.
- [ ] Implementasi → `node --test tests/grid.test.js` lulus. Commit.

### Task 3: Teks ke invoice (`src/nota.js`)

**Interfaces:**
- Produces:
  - `isStamp`, `parseNumber` (dipindah dari parser FP MMM, perilaku sama)
  - `parseRupiah(text): number|null` — "Rp 1.044.000" / "1.044.000" / "92000" / "Ro 5.500" → angka; titik = ribuan; selain digit & titik di awal dibuang.
  - `parseTanggal(text): string|null` — "Tgl Faktur : 10/12/2026" → "2026-12-10" (toleran "Tal", "101212026" → null)
  - `cleanName(text): string` — `¥`→`X`, `×`→`X`, spasi ganda dirapikan, huruf besar.
  - `parseHeader(lines: string[]): { buyerName, address, number, date }` — nama setelah "Pelang"/"Pelanggan" (tanpa label), nomor 5–8 digit setelah "No Faktur", alamat baris "Alamat" + baris lanjutan sebelum "INVOICE".
  - `buildInvoice({ header, rows: [{no, name, qty, price, total, box}], summary: {subTotal, dpp, ppn, total}, marks }): Invoice` — bentuk sama dengan invoice FP MMM: `{ number, date, buyerName, address, pages: [{index:1, of:1}], lines: [{no, code:"", name, qty, unit:"PCS", price, disc:"", total, issues}], summary: {subTotal, discount:0, ppn, shipping:0, total}, warnings, notes, marks }`. Baris tanpa No, nama, dan angka dibuang; baris yang sebagian angkanya null tetap ada dengan `issues`. Peringatan (`warnings`) kalau DPP tercetak ≠ Sub Total − PPN atau Sub Total ≠ Grand Total; peringatan per baris kalau Qty × Harga ≠ Jumlah.
  - `applyEdits(invoice, edits): Invoice` — `edits = { number?, date?, buyerName?, lines?: {[pos]: {name?, qty?, price?, total?}}, added?: [{name, qty, price, total}], summary?: {subTotal?, dpp?, ppn?, total?} }`; mengembalikan salinan; baris tambahan diberi `no` lanjutan dan `added: true`.

- [ ] Tes: `parseRupiah("Rp   1.044.000")===1044000`, `parseRupiah("Rp 92000")===92000`, `parseRupiah("-")===null`; `parseTanggal("Tgl Faktur : 02/12/2026")==="2026-12-02"`; `cleanName("HL HITAM 20 ¥ 40 KF ¥ 1,6 MM PUTIH")==="HL HITAM 20 X 40 KF X 1,6 MM PUTIH"`; `parseHeader` atas teks kop contoh 09.10.30 (nama "PT. CONTOH ANUGRAH CEMERLANG", nomor "00004705", tanggal "2026-12-10"); `buildInvoice` contoh 4 baris (368.000+540.000+64.000+72.000 = 1.044.000, DPP 940.541, PPN 103.459) lalu `computeFaktur` dengan master berisi pelanggan itu, kode barang, satuan → `ready === true`, `totals.vatSen === 10345900`; baris kosong diabaikan; `applyEdits` mengganti nama baris 3 dan menambah baris.
- [ ] Implementasi; ubah `calc.js` mengimpor dari `nota.js`. `npm test` lulus. Commit.

### Task 4: Pembacaan gambar (`src/read-image.js`) + uji akurasi

**Interfaces:**
- Consumes: Task 2, Task 3.
- Produces:
  - `type Recognize = (pgm: Uint8Array, opts: { mode: "line"|"block", digits?: boolean }) => Promise<{ text: string, confidence: number }>`
  - `readInvoiceImage(img: Gray, recognize: Recognize, { onProgress? }): Promise<Invoice>` — invoice dari Task 3 ditambah `marks: [{ kind: "header"|"line"|"summary", key?, label?, x0, x1, top, bottom }]` dalam piksel gambar asli (bentuk sama dengan `marks` FP MMM, tanpa `page`), dan `confidence` per baris.
  - `scripts/ocr-node.mjs` — `createNodeRecognize(): Promise<{recognize: Recognize, close()}>` memakai tesseract.js dari node_modules; dipakai tes dan `node scripts/ocr-node.mjs contoh/x.jpeg` (cetak invoice JSON).

Langkah: sel barang per kolom diperbesar 4× dan dibaca mode `line` (kolom Qty/Harga/Jumlah `digits: true` → whitelist `0123456789.Rp `); kop (dari `top` ke `header[0]`, potong kiri/kanan di garis tegak kolom Harga) dan ringkasan (di bawah baris barang, kolom Harga–Jumlah) dibaca mode `block`. Satu worker, parameter diset per panggilan.

- [ ] Tes dengan recognize tiruan (mengembalikan teks per urutan panggilan) → invoice benar.
- [ ] Tes akurasi dengan `contoh/` (skip kalau tidak ada; timeout besar): untuk tiap gambar, `computeFaktur` dengan master dari Excel contoh tidak punya error angka (jumlah baris = Sub Total, PPN cocok); pelanggan ditemukan/disarankan; catat nama barang yang mengandung karakter di luar `[A-Z0-9 ,.\/"'()\-X]`. Target: semua angka benar di ≥ 57 dari 59 gambar; sisanya harus tertahan (bukan lolos dengan angka salah).
- [ ] Iterasi pra-pemrosesan (skala, ambang, padding) sampai target tercapai. Commit.

### Task 5: Pelanggan dari Excel dan saran nama (`src/calc.js`, `src/master.js`)

**Interfaces:**
- Produces: `customerKey` juga membuang awalan/akhiran badan usaha `PT|CV|UD|TB|TOKO` (berdiri sendiri); `suggestCustomers(customers, name, limit = 5): {customer, score}[]` (skor kemiripan huruf, 0–1, urut turun).
- `parseCustomerRows` FP MMM sudah membaca Excel ini (NPWP 16 digit + nama, judul dilewati) — tambah tes dengan baris bentuk Excel Nurindo (judul, baris kosong, NPWP diawali 0).

- [ ] Tes: `findCustomer([{name:"PT. CONTOH ANUGRAH CEMERLANG"}], "PT CONTOH ANUGRAH CEMERLANG")` ketemu; `"PT CONTOH BRATA SENTOSA"` cocok dengan `"PT. CONTOH BRATA SENTOSA "`; `suggestCustomers` untuk "PT CONTOH ANUGRAH CEMERLAMG" menaruh CONTOH di urutan 1 dengan skor ≥ 0,9.
- [ ] Implementasi, `npm test`. Commit.

### Task 6: OCR di browser + alur aplikasi (`app/ocr.js`, `app/main.js`, `index.html`, `scripts/vendor.mjs`, `sw.js`)

**Interfaces:**
- Consumes: Task 3–5.
- Produces: `app/ocr.js`: `fileToGray(file): Promise<Gray>` (createImageBitmap + canvas), `getRecognize(): Promise<Recognize>` (satu worker tesseract.js dari `vendor/tesseract/`, `workerBlobURL: false`, `langPath` ke `vendor/tesseract/lang`, dibuat sekali). `src/nota.js`: `dedupeByNumber(invoices): { kept, duplicates }`.

Perubahan `main.js` dari FP MMM:
- Pilih/seret file menerima `image/*` (invoice) dan PDF (faktur Coretax untuk dicocokkan, alur FP MMM tetap). Progres "Membaca gambar 3/12…".
- `invoice.source = { file, url }` (object URL) menggantikan bytes PDF; "Lihat PDF" → "Lihat gambar": gambar asli dengan `marks` (kuning, merah sesuai `flags`, abu-abu untuk baris dihapus), skala mengikuti lebar kotak.
- Kartu invoice: tombol "Betulkan" membuka formulir isian (No Faktur, Tanggal, Pelanggan, tiap baris: Nama, Qty, Harga, Jumlah; Sub Total, DPP, PPN, Grand Total; "Tambah baris"). Disimpan ke `invoice.edits`, dihitung lewat `applyEdits` sebelum `computeFaktur`. Isian yang dibetulkan ditandai "dibetulkan".
- Pembeli tidak ditemukan: daftar `suggestCustomers` sebagai tombol "Pakai <nama>" (memakai `useExistingCustomer` FP MMM, jadi nama di invoice diingat).
- Duplikat No Faktur dalam satu pilihan: kartu kedua dibuang dengan toast "… sama dengan gambar lain, dipakai satu".
- `scripts/vendor.mjs` menyalin juga tesseract (`dist/worker.min.js`, `dist/tesseract.esm.min.js`, core `tesseract-core-simd-lstm.wasm.js`, `tesseract-core-lstm.wasm.js`, `eng.traineddata.gz`). CSP ditambah `'wasm-unsafe-eval'`. Service worker juga menyimpan file vendor tesseract.

- [ ] Tes Node untuk `dedupeByNumber`.
- [ ] Uji browser (Playwright, `npm start`, `?coba`): impor Excel pelanggan dari `contoh/`, isi NPWP penjual uji, pilih 3 gambar contoh → tiga kartu, Lihat gambar menampilkan tanda; isi kode barang/satuan; Betulkan nama satu baris; Rekap XML cocok; download XML lolos `verifyXml`. Simpan screenshot untuk pengguna.
- [ ] Commit.

### Task 7: README, versi, dan push

- [ ] README: cara pakai (gambar dibaca di perangkat, Betulkan, saran pelanggan, impor Excel pelanggan), data di repo private `fp-nurindo-data`, GitHub Pages (repo private perlu GitHub Pro; kalau tidak, jadikan repo kode public — kode tidak memuat data).
- [ ] `src/version.js` = "2026.12.18"; `npm test` lulus; `git push origin main`.
