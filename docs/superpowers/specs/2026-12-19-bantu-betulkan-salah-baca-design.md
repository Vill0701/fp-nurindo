# Bantu betulkan salah baca foto: design

## Tujuan

Mencegah salah baca foto invoice lolos ke XML dengan membuat pemeriksaan dan pembetulan per baris lebih cepat dan
lebih pasti, tanpa membuka "Lihat gambar" terpisah.

## Yang dibuat

1. **Potongan foto baris**: di kartu invoice, di atas setiap baris barang, tampil potongan gambar baris itu (No, Nama,
   Qty, Harga, Jumlah). Hal yang sama di tiap baris dialog Betulkan. Sumbernya kotak `marks` (`kind: "line"`) yang sudah
   dicatat saat membaca gambar. Baris tambahan dan invoice tanpa gambar: tanpa potongan.
2. **Saran angka** saat Qty × Harga ≠ Jumlah: hitung kemungkinan Harga = Jumlah ÷ Qty (kalau bulat), Jumlah = Qty × Harga,
   Qty = Jumlah ÷ Harga (kalau bulat). Semua kemungkinan yang masuk akal ditampilkan dengan tombol **Pakai**, yang menyimpan
   angka sebagai isian dibetulkan (`invoice.edits.lines`) seperti dari Betulkan, lalu pemeriksaan dihitung ulang.
3. **Enter di dialog Betulkan** pindah ke kotak berikutnya (bukan menyimpan). Simpan dengan tombol Simpan atau Ctrl+Enter.

## Bukan tujuan

- Isian langsung (inline) nama/harga di kartu: sudah bisa lewat Betulkan.
- Perubahan cara baca gambar atau isi XML.

## Anti-tujuan

- Saran tidak pernah dipakai otomatis; pengaman angka (Sub Total, DPP, PPN) tetap berlaku.

## Pendekatan

- Dipilih: tambahan di kartu dan dialog Betulkan yang ada, memakai `invoice.edits` dan `marks` yang sudah ada.
- Ditimbang dan tidak dipakai: isian inline di kartu (dobel dengan Betulkan); Jumlah dihitung ulang otomatis saat Harga
  diubah (menghilangkan satu pengaman).

## Untuk pembuat

- Logika saran dibuat fungsi murni yang dites (`node --test`).
- Potongan gambar: elemen dengan gambar sumber sebagai latar/`img` yang dipotong lewat CSS, atau canvas; pilihan bebas.
