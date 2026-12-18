// Mengolah gambar invoice (skala abu-abu) dan mencari garis tabelnya, tanpa library: dipakai di browser dan di tes Node.
// Gray = { width, height, data: Uint8Array, green?: Uint8Array } dengan 0 = hitam, 255 = putih; green = 1 untuk piksel
// kotak seleksi Excel (dianggap putih saat membaca teks, dianggap garis saat mencari tabel).

const DARK = 150; // piksel lebih gelap dari ini dianggap tinta/garis

// Perbandingan lebar kolom tabel invoice (NOMOR, NAMA BARANG, QTY, HARGA, JUMLAH) dari gambar contoh
const COLUMN_SHARES = [43, 224, 34, 81, 113];
const COLUMN_KEYS = ["no", "name", "qty", "price", "total"];

/** Skala abu-abu. Piksel hijau (kotak sel terpilih di Excel yang ikut ter-screenshot) dijadikan putih: invoice tidak berwarna. */
export function toGray(rgba, width, height) {
  const data = new Uint8Array(width * height);
  const green = new Uint8Array(width * height);
  for (let i = 0; i < data.length; i++) {
    const [r, g, b] = [rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]];
    green[i] = g - r > 12 && g - b > 8 ? 1 : 0;
    data[i] = green[i] ? 255 : Math.round(0.299 * r + 0.587 * g + 0.114 * b);
  }
  return { width, height, data, green };
}

/** Potong kotak [x0, x1) × [y0, y1), diberi tepi putih selebar `pad` piksel. */
export function crop(img, { x0, y0, x1, y1 }, pad = 0) {
  x0 = Math.max(0, Math.floor(x0));
  y0 = Math.max(0, Math.floor(y0));
  x1 = Math.min(img.width, Math.ceil(x1));
  y1 = Math.min(img.height, Math.ceil(y1));
  const width = Math.max(0, x1 - x0) + 2 * pad;
  const height = Math.max(0, y1 - y0) + 2 * pad;
  const data = new Uint8Array(width * height).fill(255);
  for (let y = y0; y < y1; y++) {
    data.set(img.data.subarray(y * img.width + x0, y * img.width + x1), (y - y0 + pad) * width + pad);
  }
  return { width, height, data };
}

/** Perbesar/perkecil dengan interpolasi bilinear. */
export function scale(img, factor) {
  const width = Math.max(1, Math.round(img.width * factor));
  const height = Math.max(1, Math.round(img.height * factor));
  const data = new Uint8Array(width * height);
  const at = (x, y) => img.data[y * img.width + x];
  for (let y = 0; y < height; y++) {
    const sy = Math.min(img.height - 1, Math.max(0, (y + 0.5) / factor - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(img.height - 1, y0 + 1);
    const fy = sy - y0;
    for (let x = 0; x < width; x++) {
      const sx = Math.min(img.width - 1, Math.max(0, (x + 0.5) / factor - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(img.width - 1, x0 + 1);
      const fx = sx - x0;
      const top = at(x0, y0) * (1 - fx) + at(x1, y0) * fx;
      const bottom = at(x0, y1) * (1 - fx) + at(x1, y1) * fx;
      data[y * width + x] = Math.round(top * (1 - fy) + bottom * fy);
    }
  }
  return { width, height, data };
}

/** File PGM biner (P5): dibaca Tesseract (leptonica) tanpa perlu encoder PNG/JPEG. */
export function toPgm(img) {
  const head = new TextEncoder().encode(`P5\n${img.width} ${img.height}\n255\n`);
  const out = new Uint8Array(head.length + img.data.length);
  out.set(head);
  out.set(img.data, head.length);
  return out;
}

/** Kelompokkan posisi yang berurutan (garis tebal 2–3 px) menjadi satu, diwakili posisi pertamanya. */
function groupRuns(positions) {
  const out = [];
  for (const p of positions) if (!out.length || p - out.at(-1).last > 1) out.push({ first: p, last: p });
    else out.at(-1).last = p;
  return out.map((g) => g.first);
}

function longestRun(img, fixed, horizontal, from = 0, to = horizontal ? img.width : img.height) {
  let run = 0;
  let best = 0;
  for (let i = from; i < to; i++) {
    const at = horizontal ? fixed * img.width + i : i * img.width + fixed;
    if (img.data[at] < DARK || img.green?.[at]) best = Math.max(best, ++run);
    else run = 0;
  }
  return best;
}

/**
 * Deretan garis datar berjarak sama (garis judul tabel dan garis tiap baris barang). Yang terpanjang dipilih;
 * minimal tiga garis (judul + satu baris barang).
 */
function rowChain(hlines) {
  let best = null;
  for (let i = 0; i < hlines.length - 2; i++) {
    const step = hlines[i + 1] - hlines[i];
    if (step < 8 || step > 40) continue;
    let j = i + 1;
    while (j + 1 < hlines.length && Math.abs(hlines[j + 1] - hlines[j] - step) <= 2) j++;
    const chain = hlines.slice(i, j + 1);
    if (chain.length >= 3 && (!best || chain.length > best.length)) best = chain;
  }
  return best;
}

export function findGrid(img) {
  const rows = [];
  for (let y = 0; y < img.height; y++) if (longestRun(img, y, true) >= img.width * 0.3) rows.push(y);
  const hlines = groupRuns(rows);
  // Garis tegak dicari di pita tabel barang (judul sampai baris terakhir), karena tabel bisa pendek dibanding gambar
  const chain = rowChain(hlines);
  const [from, to] = chain ? [chain[0], chain.at(-1) + 1] : [0, img.height];
  const need = chain ? (to - from) * 0.85 : img.height * 0.15;
  const cols = [];
  for (let x = 0; x < img.width; x++) if (longestRun(img, x, false, from, to) >= need) cols.push(x);
  return { hlines, vlines: groupRuns(cols) };
}

/**
 * Letak bagian-bagian invoice: `top` garis di atas kop pelanggan, `header` baris judul tabel, `rows` baris barang,
 * `summaryTop` garis di bawah baris barang terakhir, `bottom` garis bawah, `columns` batas tiap kolom.
 * Semua dalam piksel gambar. null kalau tabel tidak ditemukan.
 */
export function tableLayout(grid, img) {
  const chain = rowChain(grid.hlines);
  if (!chain) return null;
  const before = grid.hlines.filter((y) => y < chain[0]);
  const after = grid.hlines.filter((y) => y > chain.at(-1));
  const xs = [...grid.vlines];
  if (!xs.length || xs[0] > 5) xs.unshift(0); // tepi kiri terpotong
  if (xs.at(-1) < img.width - 6) xs.push(img.width - 1); // tepi kanan terpotong
  let best = null;
  const shareTotal = COLUMN_SHARES.reduce((a, b) => a + b, 0);
  for (let i = 0; i + COLUMN_SHARES.length < xs.length; i++) {
    const bounds = xs.slice(i, i + COLUMN_SHARES.length + 1);
    const span = bounds.at(-1) - bounds[0];
    const error = COLUMN_SHARES.reduce((a, share, k) => a + Math.abs((bounds[k + 1] - bounds[k]) / span - share / shareTotal), 0);
    if (!best || error < best.error) best = { bounds, error };
  }
  if (!best || best.error > 0.2) return null;
  const columns = Object.fromEntries(COLUMN_KEYS.map((key, k) => [key, [best.bounds[k], best.bounds[k + 1]]]));
  return {
    top: before[0] ?? 0,
    header: [chain[0], chain[1]],
    rows: chain.slice(1, -1).map((y, k) => [y, chain[k + 2]]),
    summaryTop: chain.at(-1),
    bottom: after.at(-1) ?? img.height,
    columns,
  };
}
