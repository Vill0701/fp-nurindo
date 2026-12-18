# FP Nurindo: gambar invoice ke XML Coretax

Aplikasi web untuk mengubah gambar invoice "Faktur Penjualan" PT Nurindo Kharisma Arrahmah (JPEG/PNG, misalnya kiriman WhatsApp) menjadi file XML faktur pajak keluaran yang bisa diimpor ke Coretax. Dibuat dari FP MMM, jadi cara kerjanya sama; bedanya, invoice dibaca dari gambar.

**Gambar dibaca di perangkat ini saja** (OCR Tesseract di browser), tidak di-upload ke mana pun. Data master (pelanggan, barang, riwayat) disimpan di repo GitHub private milikmu sendiri.

## Cara pakai

1. **Pertama kali:** buat dulu repo GitHub private kosong `fp-nurindo-data`, lalu di aplikasi isi nama akun GitHub, nama repo data (default `fp-nurindo-data`, harus **private**), token GitHub, dan PIN. Token disimpan terenkripsi dengan PIN di browser ini.
2. **Data master → Pengaturan:** isi NPWP penjual.
3. **Data master → Pelanggan:** pilih file Excel pelanggan (kolom NPWP dan NAMA; kolom ALAMAT diabaikan). Cukup sekali; pelanggan baru bisa ditambah kapan saja.
4. **Pilih gambar invoice** (boleh banyak sekaligus, atau seret ke jendela). Pertama kali, pembaca gambar dimuat ±7 MB, lalu disimpan browser. Setiap gambar butuh sekitar 1 detik.
5. Periksa tiap kartu invoice:
   - **Lihat gambar:** gambar asli dengan tanda kuning di bagian yang dibaca, merah untuk yang bermasalah.
   - **Betulkan:** kalau ada yang salah baca (nama barang, angka, No Faktur, tanggal, pelanggan), betulkan di sini dengan melihat gambar. Yang diubah ditandai "dibetulkan".
   - **Pembeli belum ada di data master:** klik "Pakai …" pada pelanggan yang mirip, atau isi NPWP-nya. Nama di invoice diingat untuk berikutnya.
   - Isi **kode barang Coretax** dan **satuan** untuk barang baru; keduanya diingat untuk invoice berikutnya.
6. Kalau semua faktur siap, cek **Rekap XML** lalu **Download XML** dan impor ke Coretax.

### Pengaman angka

Hasil OCR tidak pernah dipakai begitu saja. Faktur **ditahan** (tidak bisa masuk XML) kalau:

- Qty × Harga tidak sama dengan Jumlah di salah satu baris;
- jumlah semua baris tidak sama dengan Sub Total, atau Sub Total ≠ Grand Total;
- DPP ≠ Sub Total − PPN, atau PPN tidak cocok dengan rumus harga termasuk PPN (DPP = Sub Total ÷ 1,11);
- ada angka yang tidak terbaca.

Faktur diberi tanda **Perlu dicek** (boleh diteruskan) kalau No Faktur terbaca berbeda oleh dua cara baca, atau pembeli dicocokkan otomatis dengan nama yang mirip di data master.

Gambar yang terkirim dua kali (No Faktur sama) hanya dipakai satu. PDF faktur pajak yang sudah terbit di Coretax juga bisa dipilih untuk dicocokkan dengan invoicenya.

## Data dan keamanan

- Repo kode ini **tidak berisi data pelanggan**. File contoh (`contoh/`), gambar, Excel, CSV, PDF, dan XML diabaikan git, dan hook `.githooks/pre-commit` menolak commit yang memuat file data atau angka mirip NPWP. Aktifkan sekali setelah clone: `git config core.hooksPath .githooks`.
- Data master ada di repo private `fp-nurindo-data` (file dibuat aplikasi saat pertama menyimpan: `pelanggan.csv`, `barang.csv`, `satuan.csv`, `pengaturan.json`, `riwayat.csv`).
- Token GitHub cukup punya akses **Contents: Read and write** ke repo data saja.

## Memasang di GitHub Pages

Settings → Pages → Deploy from a branch → `main` / root. Alamatnya `https://<akun>.github.io/fp-nurindo/`.

GitHub Pages dari repo **private** memerlukan GitHub Pro. Tanpa Pro, jadikan repo kode ini **public**: aman, karena kode tidak memuat data apa pun; data tetap di repo `fp-nurindo-data` yang private.

Aplikasi memakai penyimpanan browser tersendiri (`fp-nurindo`), jadi bisa berdampingan dengan FP MMM dan FP BJY di alamat yang sama.

## Pengembangan

```bash
npm install
npm run vendor   # salin PDF.js dan Tesseract ke vendor/ (sudah ada di repo)
npm start        # http://localhost:8080, mode coba: /?coba
npm test
```

- `src/grid.js` mencari garis tabel; `src/read-image.js` membaca tiap sel; `src/digits.js` + `src/templat-angka.js` pengenal angka sendiri (lebih teliti dari Tesseract untuk 9/3 dan 0/6); `src/nota.js` menyusun invoice; `src/calc.js` menghitung faktur.
- Tes akurasi memakai gambar di `contoh/` (tidak ikut repo; dilewati kalau tidak ada). `node scripts/ocr-node.mjs gambar.jpeg` mencetak hasil baca satu gambar.
- Templat angka dibuat ulang dengan `node scripts/templat-angka.mjs` dari gambar contoh yang sudah terbaca benar.
