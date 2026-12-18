// Pengenal angka sendiri untuk sel angka invoice. Invoice selalu memakai huruf yang sama, jadi tiap huruf angka
// dicocokkan dengan bentuk rata-rata angka itu (templat) yang dipelajari dari gambar contoh yang angkanya sudah
// terbukti benar (scripts/templat-angka.mjs). Dipakai bersama Tesseract: Tesseract sering tertukar 9/3 dan 0/6
// pada huruf sekecil ini.

const INK = 170; // piksel lebih gelap dari ini dianggap tinta
const GW = 8; // ukuran kisi bentuk huruf
const GH = 12;
const ASPECT_WEIGHT = 3; // bobot perbandingan lebar/tinggi (membedakan "1" yang sempit)

const dark = (img, x, y) => img.data[y * img.width + x] < INK;

function extentY(img, x0, x1, box) {
  let top = Infinity;
  let bottom = -Infinity;
  for (let y = box.y0; y < box.y1; y++) {
    for (let x = x0; x < x1; x++) {
      if (dark(img, x, y)) {
        top = Math.min(top, y);
        bottom = Math.max(bottom, y + 1);
        break;
      }
    }
  }
  return { top, bottom };
}

/**
 * Huruf-huruf di dalam kotak, dari kiri ke kanan: { x0, x1, top, bottom, small }. Huruf dipisah oleh kolom tanpa
 * tinta; potongan yang terlalu lebar (dua angka menempel) dibagi rata. `small` = jauh lebih pendek dari huruf
 * lain (titik ribuan).
 */
export function glyphs(img, box) {
  const runs = [];
  for (let x = box.x0; x < box.x1; x++) {
    let ink = false;
    for (let y = box.y0; y < box.y1 && !ink; y++) ink = dark(img, x, y);
    const last = runs.at(-1);
    if (ink && last && last.x1 === x) last.x1 = x + 1;
    else if (ink) runs.push({ x0: x, x1: x + 1 });
  }
  let out = runs.map((r) => ({ ...r, ...extentY(img, r.x0, r.x1, box) }));
  const tallest = Math.max(0, ...out.map((g) => g.bottom - g.top));
  const isSmall = (g) => g.bottom - g.top < tallest * 0.45;
  const widths = out.filter((g) => !isSmall(g)).map((g) => g.x1 - g.x0).sort((a, b) => a - b);
  const typical = widths[Math.floor(widths.length / 2)] ?? 0;
  if (typical) {
    out = out.flatMap((g) => {
      const parts = Math.round((g.x1 - g.x0) / typical);
      if (isSmall(g) || parts < 2 || g.x1 - g.x0 < typical * 1.7) return [g];
      const step = (g.x1 - g.x0) / parts;
      return Array.from({ length: parts }, (_, k) => {
        const x0 = Math.round(g.x0 + k * step);
        const x1 = Math.round(g.x0 + (k + 1) * step);
        return { x0, x1, ...extentY(img, x0, x1, box) };
      });
    });
  }
  return out.map((g) => ({ ...g, small: isSmall(g) }));
}

/** Bentuk huruf sebagai kisi GW×GH (kegelapan rata-rata 0–1) ditambah perbandingan lebar/tingginya. */
export function normalize(img, g) {
  const w = g.x1 - g.x0;
  const h = g.bottom - g.top;
  const grid = new Array(GW * GH + 1).fill(0);
  for (let gy = 0; gy < GH; gy++) {
    for (let gx = 0; gx < GW; gx++) {
      const xa = g.x0 + (gx * w) / GW;
      const xb = g.x0 + ((gx + 1) * w) / GW;
      const ya = g.top + (gy * h) / GH;
      const yb = g.top + ((gy + 1) * h) / GH;
      let sum = 0;
      let area = 0;
      for (let y = Math.floor(ya); y < Math.ceil(yb); y++) {
        for (let x = Math.floor(xa); x < Math.ceil(xb); x++) {
          const a = (Math.min(x + 1, xb) - Math.max(x, xa)) * (Math.min(y + 1, yb) - Math.max(y, ya));
          if (a <= 0) continue;
          sum += a * (255 - img.data[y * img.width + x]) / 255;
          area += a;
        }
      }
      grid[gy * GW + gx] = area ? sum / area : 0;
    }
  }
  grid[GW * GH] = (w / Math.max(1, h)) * ASPECT_WEIGHT;
  return grid;
}

/** Templat = bentuk rata-rata tiap label. samples: [{ label, grid }]. */
export function makeTemplates(samples) {
  const sums = {};
  for (const { label, grid } of samples) {
    const s = (sums[label] ??= { n: 0, grid: new Array(grid.length).fill(0) });
    s.n++;
    grid.forEach((v, i) => (s.grid[i] += v));
  }
  return Object.fromEntries(Object.entries(sums).map(([label, s]) => [label, s.grid.map((v) => Math.round((v / s.n) * 1000) / 1000)]));
}

/** Label templat terdekat, dengan jaraknya dan selisih ke templat terdekat kedua. */
export function classify(grid, templates) {
  const ranked = Object.entries(templates)
    .map(([label, t]) => ({ label, distance: t.reduce((a, v, i) => a + (v - grid[i]) ** 2, 0) }))
    .sort((a, b) => a.distance - b.distance);
  return { label: ranked[0]?.label ?? "?", distance: ranked[0]?.distance ?? Infinity, margin: (ranked[1]?.distance ?? Infinity) - (ranked[0]?.distance ?? 0) };
}

/**
 * Baca angka paling kanan di kotak (kelompok huruf yang dipisah celah lebar dari "Rp" di kirinya).
 * Huruf kecil dibaca sebagai titik. Hasil teks seperti "3.540.000", atau "" kalau tidak ada huruf.
 */
export function readDigits(img, box, templates) {
  return numberGlyphs(img, box)
    .map((g) => (g.small ? "." : classify(normalize(img, g), templates).label))
    .join("");
}

/** Huruf-huruf angka paling kanan di kotak: kelompok yang dipisah celah lebar dari "Rp" di kirinya. */
export function numberGlyphs(img, box) {
  const all = glyphs(img, box);
  const big = all.filter((g) => !g.small);
  if (!big.length) return [];
  const typical = big.map((g) => g.x1 - g.x0).sort((a, b) => a - b)[Math.floor(big.length / 2)];
  let start = all.length - 1;
  while (start > 0 && all[start].x0 - all[start - 1].x1 <= Math.max(3, typical)) start--;
  return all.slice(start);
}

/** n huruf angka terakhir (tanpa titik) di kotak satu baris, mis. No Faktur di ujung "No Faktur : 00017900"; "" kalau kurang. */
export function readLastDigits(img, box, templates, n) {
  const big = glyphs(img, box).filter((g) => !g.small);
  if (big.length < n) return "";
  return big
    .slice(-n)
    .map((g) => classify(normalize(img, g), templates).label)
    .join("");
}
