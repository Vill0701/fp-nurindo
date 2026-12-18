# FP Nurindo: gambar invoice (JPEG) ke XML Coretax

## Tujuan dan alasan
PT Nurindo Kharisma Arrahmah mengirim invoice "Faktur Penjualan" sebagai foto/screenshot (JPEG, ±500×300 px)
lewat WhatsApp, bukan PDF. Aplikasi ini mengubah gambar-gambar itu menjadi XML faktur pajak keluaran untuk
diimpor ke Coretax, supaya invoice tidak diketik ulang. Cara pakai dan pengamannya sama dengan FP MMM.

## Tujuan
- Pilih/seret banyak JPEG/PNG sekaligus; tiap gambar = satu invoice.
- Gambar dibaca **di perangkat** (Tesseract.js, file bahasa ikut di repo / `vendor/`), tidak di-upload; bisa offline.
- Yang dibaca: nama pelanggan (Pelang…), alamat, No Faktur (jadi Referensi), Tgl Faktur (dd/mm/yyyy),
  baris barang (No, Nama Barang, Qty, Harga, Jumlah), Sub Total, DPP, PPN 11%, Grand Total.
- Pengecekan: Qty × Harga = Jumlah per baris, jumlah baris = Sub Total, Sub Total = Grand Total (harga termasuk
  PPN), DPP = Sub Total ÷ 1,11 (dibulatkan), PPN = Grand Total − DPP. Angka yang tidak lolos ditandai merah.
- NPWP pembeli dicari dari nama pelanggan di data master (impor Excel pelanggan: NPWP + NAMA PERUSAHAAN).
  Pencocokan mengabaikan "PT", titik, spasi ganda; kalau tidak persis, tawarkan nama terdekat untuk dipilih,
  dan pilihan itu diingat (nama di invoice → pelanggan).
- **Lihat gambar**: gambar asli di samping hasil baca, sel yang dibaca diberi tanda kuning, yang bermasalah merah.
  Semua isian bisa dibetulkan: nama barang, Qty, Harga, Jumlah, nama pelanggan, No/Tgl Faktur. Baris bisa dihapus/ditambah.
- Perhitungan PPN = mode "harga termasuk PPN" FP MMM: PPN faktur sama persis dengan PPN invoice, Harga Jual + PPN
  = Grand Total (digeser per baris kalau perlu, dengan catatan "disesuaikan ke PPN invoice").
- Kode barang Coretax dan satuan diisi per nama barang dan diingat di data master (invoice tidak punya kode barang
  maupun kolom satuan). Default dari Pengaturan.
- Sisanya mengikuti FP MMM: Rekap XML (+ Salin), pemeriksaan ulang XML sebelum download, Riwayat, pencegah
  faktur terbit dua kali (lewat No Faktur), pencocokan dengan PDF faktur Coretax, PWA, kunci PIN.
- Gambar dengan No Faktur sama di satu pilihan (dikirim dua kali di WA) ditandai; hanya satu yang dipakai.

## Bukan tujuan
- Satu invoice yang terpotong ke dua gambar (belum ada contohnya; kalau Sub Total tidak ada, invoice ditahan).
- Format invoice lain selain template "Faktur Penjualan" NKA.
- Membaca foto kertas miring/berbayang (contohnya screenshot Excel; foto kamera boleh dicoba tapi tidak dijanjikan).

## Anti-tujuan
- Angka hasil tebakan OCR masuk XML tanpa lolos pengecekan. Invoice yang angkanya tidak cocok tidak bisa didownload
  sebelum dibetulkan.
- Gambar atau NPWP terkirim ke server mana pun selain repo data private milik pengguna.

## Batasan
- Gambar kecil dan berkompresi JPEG; nama barang kadang salah baca ("X"→"¥", `1/2"`→`12"`), jadi perlu dilihat sekilas.
- Repo kode public (GitHub Pages); data master di repo private terpisah, sama seperti FP MMM. Hook pre-commit menolak
  file data dan angka mirip NPWP.
- Harus jalan di HP (Android/iPhone) dan laptop.

## Pendekatan
- **Dipilih: OCR di perangkat, per sel tabel.** Garis tabel dideteksi (garis tegak = batas kolom, garis datar =
  batas baris barang), lalu tiap sel diperbesar ±4× dan dibaca sendiri (mode satu baris; kolom angka hanya
  angka). Kop (pelanggan, No/Tgl Faktur) dan ringkasan dibaca per baris teks. Uji awal: angka bersih, nama barang
  sebagian besar benar.
- Ditolak: baca seluruh gambar sekaligus (baris barang bisa hilang); Claude API (akurat, tapi perlu API key, berbiaya,
  dan gambar dikirim ke luar; dipilih pengguna: di perangkat).

## Keputusan pengguna
- OCR di perangkat (2026-12-18).
- Rancangan: salinan FP MMM di repo `fp-nurindo` (dibuat pengguna sebagai private), data master di repo private `fp-nurindo-data`.

## Keputusan pembuat (bisa dikoreksi)
- Nama aplikasi "FP Nurindo", alamat https://vill0701.github.io/fp-nurindo/ (GitHub Pages untuk repo private butuh akun GitHub berbayar; kalau tidak ada, repo kode dijadikan public seperti FP MMM).
- Kode barang default di Pengaturan (awal: kosong, harus diisi sekali per nama barang); satuan default Piece.
- Kode transaksi default 04, NPWP penjual diisi di Pengaturan.
- Nama barang yang dibetulkan pengguna diingat per invoice saja; kode barang/satuan diingat per nama barang.
- Pembacaan gambar memakai Web Worker Tesseract supaya layar tidak macet; beberapa gambar dibaca bergantian.
