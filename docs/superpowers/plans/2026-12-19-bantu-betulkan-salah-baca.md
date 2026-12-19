# Bantu betulkan salah baca foto Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Potongan foto per baris barang (kartu dan dialog Betulkan), saran angka saat Qty × Harga ≠ Jumlah dengan tombol Pakai, dan Enter pindah kotak di dialog Betulkan.

**Architecture:** Logika saran berupa fungsi murni di `src/nota.js` (dites dengan `node --test`). Tampilan di `app/main.js` memakai pola yang ada: helper `h()`, `invoice.marks` (kotak bagian yang dibaca, piksel gambar), `invoice.edits.lines` (isian dibetulkan), `render()`.

**Tech Stack:** JavaScript ES module tanpa framework, Node test runner, CSS biasa.

**Spec:** `docs/superpowers/specs/2026-12-19-bantu-betulkan-salah-baca-design.md`

## Global Constraints

- Tidak mengubah cara baca gambar (`src/read-image.js`, `src/grid.js`, `src/digits.js`) maupun isi XML (`src/xml.js`).
- Saran tidak pernah dipakai otomatis; hanya lewat tombol **Pakai**.
- Teks yang tampil berbahasa Indonesia, gaya seperti teks lain di aplikasi.
- Kerja di branch `bantu-betulkan`, bukan langsung di `main`.

## Review Focus

- Baris dengan Qty, Harga, atau Jumlah tidak terbaca (null): tidak ada saran, tidak error. (Task 1)
- Qty 0 atau Harga 0: tidak membagi dengan nol, tidak ada saran pembagian. (Task 1)
- Saran yang hasilnya sama dengan angka sekarang tidak ditampilkan. (Task 1)
- Pakai saran pada baris yang sudah pernah dibetulkan lewat Betulkan: isian lama di baris itu (mis. nama) tetap ada. (Task 2)
- Invoice tanpa gambar (`invoice.source` kosong) atau baris tambahan (+1): tanpa potongan, tidak error. (Task 3)

---

### Task 0: Branch

- [ ] **Step 1:** `git checkout -b bantu-betulkan` lalu `npm test`. Expected: semua tes lulus (dasar sebelum perubahan).

### Task 1: Fungsi saran angka

**Files:**
- Modify: `src/nota.js`
- Test: `tests/nota.test.js`

**Interfaces:**
- Produces: `export function suggestFixes({ qty, price, total }): Array<{ field: "price" | "total" | "qty", value: number }>`

Aturan, urutan hasil: `price`, `total`, `qty`. Kosong kalau salah satu null/bukan angka, atau `qty * price === total`.
- `price`: `total / qty` kalau `qty > 0` dan hasilnya bilangan bulat > 0.
- `total`: `qty * price` kalau hasilnya > 0.
- `qty`: `total / price` kalau `price > 0` dan hasilnya bilangan bulat > 0.
- Buang yang nilainya sama dengan angka sekarang di field itu.

- [ ] **Step 1: Tes gagal** — tambahkan ke `tests/nota.test.js` (impor `suggestFixes`):

```js
test("suggestFixes memberi kemungkinan angka yang salah baca", () => {
  // Harga salah baca 152.000 (seharusnya 125.000): 4 × 125.000 = 500.000
  assert.deepEqual(suggestFixes({ qty: 4, price: 152000, total: 500000 }), [
    { field: "price", value: 125000 },
    { field: "total", value: 608000 },
  ]); // 500000 / 152000 bukan bulat → tidak ada saran qty
  // Qty salah baca 8 (seharusnya 3)
  assert.deepEqual(suggestFixes({ qty: 8, price: 25000, total: 75000 }), [
    { field: "price", value: 9375 },
    { field: "total", value: 200000 },
    { field: "qty", value: 3 },
  ]);
  // Jumlah/qty tidak bulat → tanpa saran harga
  assert.deepEqual(suggestFixes({ qty: 3, price: 10000, total: 31000 }), [{ field: "total", value: 30000 }]);
});

test("suggestFixes kosong kalau cocok, ada yang tidak terbaca, atau nol", () => {
  assert.deepEqual(suggestFixes({ qty: 2, price: 5000, total: 10000 }), []);
  assert.deepEqual(suggestFixes({ qty: null, price: 5000, total: 10000 }), []);
  assert.deepEqual(suggestFixes({ qty: 2, price: null, total: 10000 }), []);
  assert.deepEqual(suggestFixes({ qty: 0, price: 5000, total: 10000 }), [{ field: "qty", value: 2 }]);
  assert.deepEqual(suggestFixes({ qty: 2, price: 0, total: 10000 }), [{ field: "price", value: 5000 }]);
});
```

- [ ] **Step 2:** `node --test tests/nota.test.js` → FAIL (`suggestFixes` tidak diekspor).
- [ ] **Step 3:** Tulis `suggestFixes` di `src/nota.js` di dekat `withIssues`, dengan JSDoc singkat berbahasa Indonesia seperti fungsi lain.
- [ ] **Step 4:** `npm test` → semua PASS.
- [ ] **Step 5:** `git commit -m "Saran angka saat Qty × Harga tidak sama dengan Jumlah" -- src/nota.js tests/nota.test.js`

### Task 2: Saran di kartu invoice dengan tombol Pakai

**Files:**
- Modify: `app/main.js` (`lineRow` sekitar baris 928; fungsi baru di dekat `removeLine`), `app/style.css`

**Interfaces:**
- Consumes: `suggestFixes` dari Task 1; `applyEdits` (sudah diimpor).
- Produces: `function applySuggestion(invoice, pos, field, value)` di `app/main.js`.

- [ ] **Step 1:** Tulis `applySuggestion(invoice, pos, field, value)`: lengkapi `invoice.edits` kalau belum ada (`{ lines: {}, added: [], summary: {}, header: [] }`), gabungkan `{ [field]: value }` ke `invoice.edits.lines[pos]` tanpa menghapus isian lain di baris itu; kalau `value` sama dengan angka asli `invoice.lines[pos - 1][field]`, hapus field itu saja (dan hapus `lines[pos]` kalau jadi kosong). Lalu `state.open[\`card:${invoice.number}\`] = true`, `render()`, dan `toast(\`Baris ${pos}: ${label} diganti ${amountText(value)}.\`)` dengan label `Harga`/`Jumlah`/`Qty`.
- [ ] **Step 2:** Di `lineRow`, setelah paragraf `line-issue`, kalau `line.pos != null`: ambil angka baris dari `applyEdits(invoice, invoice.edits).lines[line.pos - 1]`, panggil `suggestFixes`, dan kalau ada hasil tampilkan `h("div", { class: "line-suggest" }, "Mungkin: ", ...)` berisi satu tombol `class: "secondary small"` per saran dengan teks `Harga = 125.000 · Pakai` (angka lewat `amountText`), `onclick: () => applySuggestion(invoice, line.pos, s.field, s.value)`. Tampil juga untuk baris `incomplete`.
- [ ] **Step 3:** CSS `.line-suggest` (flex, wrap, jarak kecil, teks kecil) di `app/style.css` dekat aturan `.line-issue`.
- [ ] **Step 4:** `npm test` → PASS. Jalankan `npm start`, buka `http://localhost:8080/?coba`, pilih gambar invoice; pada baris yang tidak cocok tombol saran muncul, klik Pakai → baris diberi tanda "dibetulkan", pemeriksaan berubah, dan dialog Betulkan menampilkan angka baru. Tanpa gambar uji: minta pengguna memeriksa.
- [ ] **Step 5:** `git commit -m "Tombol Pakai untuk saran angka di kartu invoice" -- app/main.js app/style.css`

### Task 3: Potongan foto baris di kartu dan dialog Betulkan

**Files:**
- Modify: `app/main.js` (`lineRow`, `openEditForm` sekitar baris 1133), `app/style.css`

**Interfaces:**
- Produces: `function lineCrop(invoice, pos): HTMLElement | null` di `app/main.js`, dekat `markEl`.

- [ ] **Step 1:** Tulis `lineCrop(invoice, pos)`: `null` kalau `!invoice.source` atau tidak ada `invoice.marks` dengan `kind === "line"` dan `label === String(pos)`. Kalau ada, kotak `{x0, x1, top, bottom}` ditambah pad 2 piksel (dibatasi ke ukuran gambar `invoice.source.width/height`), dan kembalikan `h("div", { class: "line-crop", role: "img", "aria-label": \`Baris ${pos} di gambar invoice\` })` dengan gaya:

```js
// W,H = ukuran gambar; w,h = ukuran kotak; x,y = pojok kiri atas kotak
backgroundImage: `url("${invoice.source.url}")`,
backgroundSize: `${(W / w) * 100}% auto`,
backgroundPosition: `${W === w ? 0 : (x / (W - w)) * 100}% ${H === h ? 0 : (y / (H - h)) * 100}%`,
aspectRatio: `${w} / ${h}`,
```

- [ ] **Step 2:** Di `lineRow`, sisipkan `line.pos != null && lineCrop(invoice, line.pos)` tepat di atas `line-name`.
- [ ] **Step 3:** Di `openEditForm`, di dalam `lines` sebelum `lineFields` tiap baris asli `i`, sisipkan `lineCrop(invoice, i + 1)`. Baris `added` tanpa potongan.
- [ ] **Step 4:** CSS `.line-crop`: `width: 100%`, `background-repeat: no-repeat`, garis tepi tipis, sudut membulat sedikit, jarak bawah kecil; di dialog (`.edit-lines .line-crop`) membentang selebar grid (`grid-column: 1 / -1` kalau `.edit-lines` grid, kalau tidak cukup blok biasa). Cek tampilan lebar ponsel (tanpa scroll ke samping).
- [ ] **Step 5:** `npm test` → PASS. Di browser: potongan di kartu dan di dialog memperlihatkan baris yang sama dengan nomor tanda kuning di "Lihat gambar"; baris tambahan dan invoice tanpa gambar tanpa potongan.
- [ ] **Step 6:** `git commit -m "Potongan foto baris di kartu invoice dan dialog Betulkan" -- app/main.js app/style.css`

### Task 4: Enter pindah kotak di dialog Betulkan

**Files:**
- Modify: `app/main.js` (`openEditForm`)

- [ ] **Step 1:** Tambahkan `onkeydown` pada `form` di `openEditForm`: kalau `e.key === "Enter"` dan target adalah `INPUT`: kalau `e.ctrlKey || e.metaKey` → `e.preventDefault(); form.requestSubmit()`; selain itu `e.preventDefault()` dan fokus ke `input` berikutnya di form (urutan dokumen, lewati yang `hidden`/`disabled`); kalau sudah kotak terakhir, fokus ke tombol Simpan. Tombol (Simpan, Batal, Tambah baris) tetap bekerja dengan Enter seperti biasa.
- [ ] **Step 2:** Ubah teks kecil di kepala dialog menjadi: `Samakan dengan gambar invoice. Enter pindah ke kotak berikutnya, Ctrl+Enter menyimpan. Yang diubah ditandai "dibetulkan".`
- [ ] **Step 3:** `npm test` → PASS. Di browser: Enter di Nama pindah ke Qty, dst.; Ctrl+Enter menyimpan; klik Simpan tetap menyimpan.
- [ ] **Step 4:** `git commit -m "Enter pindah kotak di dialog Betulkan, Ctrl+Enter menyimpan" -- app/main.js`
