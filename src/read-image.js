// Membaca gambar invoice: garis tabel dicari dulu, lalu tiap bagian (kop, sel barang, ringkasan) dipotong,
// diperbesar, dan dibaca sendiri-sendiri oleh mesin OCR. Mesin OCR disuntikkan supaya kode ini sama di browser
// (app/ocr.js) dan di tes Node (scripts/ocr-node.mjs).
//
// Recognize = (pgm: Uint8Array, opts: { mode: "line" | "block", digits?: boolean, field: string })
//             => Promise<{ text: string, confidence: number }>

import { readDigits, readLastDigits } from "./digits.js";
import { crop, findGrid, scale, tableLayout, toPgm } from "./grid.js";
import { buildInvoice, chooseHeader, parseHeader, parseRupiah } from "./nota.js";

const DARK = 150;
const PAD = 12; // tepi putih di sekeliling potongan (piksel setelah diperbesar)

// Cara memotong yang dicoba untuk sel angka. Angka sekecil ini kadang salah baca (9→3, 3→8) dengan cara yang
// berbeda-beda per variasi; variasi berikutnya hanya dipakai kalau angka hasil variasi pertama tidak cocok.
// scale = pembesaran, threshold = dijadikan hitam-putih (0 = tidak).
const VARIANTS = [
  { scale: 4, threshold: 160 },
  { scale: 3, threshold: 0 },
  { scale: 4, threshold: 0 },
  { scale: 6, threshold: 170 },
  { scale: 3, threshold: 150 },
  { scale: 5, threshold: 0 },
];

const inkIn = (img, { x0, y0, x1, y1 }) => {
  let n = 0;
  for (let y = Math.max(0, y0); y < Math.min(img.height, y1); y++) {
    for (let x = Math.max(0, x0); x < Math.min(img.width, x1); x++) if (img.data[y * img.width + x] < DARK) n++;
  }
  return n;
};

/**
 * Baris-baris teks di dalam kotak: [y0, y1) tiap baris. Kolom piksel yang hampir seluruhnya gelap (garis tegak)
 * dan baris piksel yang hampir seluruhnya gelap (garis datar) tidak dihitung; baris setinggi < 4 px dibuang.
 */
export function textLines(img, { x0, y0, x1, y1 }) {
  const height = y1 - y0;
  const xs = [];
  for (let x = x0; x < x1; x++) {
    let dark = 0;
    for (let y = y0; y < y1; y++) if (img.data[y * img.width + x] < DARK) dark++;
    if (dark < height * 0.6) xs.push(x);
  }
  const lines = [];
  for (let y = y0; y < y1; y++) {
    let dark = 0;
    for (const x of xs) if (img.data[y * img.width + x] < DARK) dark++;
    const ink = dark > 0 && dark < xs.length * 0.9;
    const last = lines.at(-1);
    if (ink && last && y - last[1] <= 1) last[1] = y + 1;
    else if (ink) lines.push([y, y + 1]);
  }
  return lines.filter(([a, b]) => b - a >= 4);
}

function piece(img, box, { scale: factor, threshold }) {
  const big = scale(crop(img, box), factor);
  if (threshold) big.data = big.data.map((v) => (v < threshold ? 0 : 255));
  return toPgm(crop(big, { x0: 0, y0: 0, x1: big.width, y1: big.height }, PAD));
}

const SUMMARY_KEYS = ["subTotal", "dpp", "ppn", "total"];
function summaryKey(label) {
  if (/sub/i.test(label)) return "subTotal";
  if (/dpp/i.test(label)) return "dpp";
  if (/ppn|11/i.test(label)) return "ppn";
  if (/grand|total/i.test(label)) return "total";
  return null;
}

/**
 * Baca satu gambar invoice. Hasilnya invoice dari buildInvoice, dengan `marks` (kotak bagian yang dibaca, piksel
 * gambar asli) untuk Lihat gambar. Melempar Error kalau tabel invoice tidak ditemukan.
 */
export async function readInvoiceImage(img, recognize, { onProgress, templates = null } = {}) {
  const layout = tableLayout(findGrid(img), img);
  if (!layout) throw new Error("Tabel invoice tidak ditemukan di gambar. Pastikan gambar memuat seluruh tabel barang.");
  const { columns } = layout;
  const marks = [];
  const read = async (box, field, mode = "line", digits = false, variant = 0) =>
    (await recognize(piece(img, box, VARIANTS[variant]), { mode, digits, field, variant })).text;
  // Sel angka: pengenal angka sendiri (kalau ada templat) lebih dulu; Tesseract kalau hasilnya bukan angka
  const firstReads = new Map(); // field → [hasil pengenal angka, hasil Tesseract variasi 0]
  const readNumber = async (box, field) => {
    const own = templates ? readDigits(img, box, templates) : "";
    const tess = await read(box, field, "line", true);
    firstReads.set(field, [own, tess]);
    return parseRupiah(own) != null ? own : tess;
  };

  // Kop: kiri (pelanggan, alamat) dan kanan (No Faktur, Tgl Faktur), dipisah di garis awal kolom Jumlah
  const split = columns.total[0];
  const left = { x0: 0, y0: layout.top + 2, x1: split - 2, y1: layout.header[0] - 1 };
  const right = { x0: split + 3, y0: layout.top + 2, x1: columns.total[1] - 2, y1: layout.header[0] - 1 };
  const headerText = [await read(left, "header-left", "block"), await read(right, "header-right", "block")];
  const header = parseHeader(headerText.join("\n").split("\n"));
  const [buyerLine] = textLines(img, left);
  if (buyerLine) marks.push({ kind: "header", key: "buyer", x0: left.x0, x1: left.x1, top: buyerLine[0], bottom: buyerLine[1] });
  const [numberLine, dateLine] = textLines(img, right);
  if (numberLine) marks.push({ kind: "header", key: "number", x0: right.x0, x1: right.x1, top: numberLine[0], bottom: numberLine[1] });
  if (dateLine) marks.push({ kind: "header", key: "date", x0: right.x0, x1: right.x1, top: dateLine[0], bottom: dateLine[1] });
  // No Faktur (8 angka) dan Tgl Faktur (dd/mm/yyyy: 10 huruf, garis miring di urutan 3 dan 6) juga dibaca pengenal angka
  const lineBox = (line) => ({ ...right, y0: line[0], y1: line[1] });
  const dateGlyphs = templates && dateLine ? readLastDigits(img, lineBox(dateLine), templates, 10) : "";
  const chosen = chooseHeader(
    {
      number: templates && numberLine ? readLastDigits(img, lineBox(numberLine), templates, 8) : "",
      date: dateGlyphs ? [...dateGlyphs].filter((_, i) => i !== 2 && i !== 5).join("") : "",
    },
    header,
  );
  Object.assign(header, { number: chosen.number, date: chosen.date });

  // Baris barang: tiap sel dibaca sendiri; baris tanpa tinta dilewati
  const rows = [];
  const numberBoxes = []; // [baris (indeks rows) atau null untuk ringkasan, kunci, kotak, field]
  for (const [i, [y0, y1]] of layout.rows.entries()) {
    onProgress?.(i / layout.rows.length);
    const cells = Object.fromEntries(Object.entries(columns).map(([key, [x0, x1]]) => [key, { x0: x0 + 2, y0: y0 + 2, x1: x1 - 1, y1: y1 - 1 }]));
    if (Object.values(cells).every((box) => inkIn(img, box) < 3)) continue;
    const row = { box: { x0: columns.no[0], x1: columns.total[1], top: y0, bottom: y1 + 1 } };
    for (const [key, box] of Object.entries(cells)) {
      const field = `row:${i + 1}:${key}`;
      if (inkIn(img, box) < 3) row[key] = "";
      else if (["qty", "price", "total"].includes(key)) row[key] = await readNumber(box, field);
      else row[key] = await read(box, field, "line", key !== "name");
      if (["qty", "price", "total"].includes(key)) numberBoxes.push([rows.length, key, box, `row:${i + 1}:${key}`]);
    }
    rows.push(row);
  }

  // Ringkasan: baris teks di kolom Jumlah di bawah tabel barang, labelnya di sebelah kiri
  const valueBox = { x0: columns.total[0] + 4, y0: layout.summaryTop + 2, x1: columns.total[1] - 1, y1: layout.bottom - 1 };
  const summary = {};
  for (const [k, [y0, y1]] of textLines(img, valueBox).entries()) {
    const box = { y0: y0 - 2, y1: y1 + 2 };
    const label = await read({ ...box, x0: Math.max(0, columns.qty[0] - 20), x1: columns.total[0] - 2 }, `summary:${k + 1}:label`);
    const key = summaryKey(label) ?? SUMMARY_KEYS[k];
    if (!key || key in summary) continue;
    const value = { ...box, x0: valueBox.x0, x1: valueBox.x1 };
    summary[key] = await readNumber(value, `summary:${k + 1}:value`);
    numberBoxes.push([null, key, value, `summary:${k + 1}:value`]);
    marks.push({ kind: "summary", key, x0: columns.price[0], x1: columns.total[1], top: y0 - 1, bottom: y1 + 1 });
  }
  let invoice = buildInvoice({ header, rows, summary, marks });
  let solvedRows = null;
  let solvedSummary = null;
  if (invoice.errors.length || invoice.lines.some((l) => l.issues.length)) {
    // Baca ulang semua angka dengan variasi lain, lalu pilih kombinasi yang cocok dengan semua hitungan
    const candidates = numberBoxes.map(([, , , field]) => (firstReads.get(field) ?? []).map(parseRupiah));
    for (let v = 1; v < VARIANTS.length; v++) {
      for (const [n, [, , box, field]] of numberBoxes.entries()) candidates[n].push(parseRupiah(await read(box, field, "line", true, v)));
    }
    const pick = (row, key) => candidates[numberBoxes.findIndex(([r, k]) => r === row && k === key)] ?? [];
    const solved = solveNumbers(
      rows.map((_, r) => ({ qty: pick(r, "qty"), price: pick(r, "price"), total: pick(r, "total") })),
      Object.fromEntries(["subTotal", "dpp", "ppn", "total"].map((k) => [k, pick(null, k)])),
    );
    if (solved) {
      const fixedRows = rows.map((r, i) => ({ ...r, ...Object.fromEntries(Object.entries(solved.rows[i]).map(([k, v]) => [k, String(v)])) }));
      const fixedSummary = Object.fromEntries(Object.entries(solved.summary).map(([k, v]) => [k, String(v)]));
      invoice = buildInvoice({ header, rows: fixedRows, summary: fixedSummary, marks });
      [solvedRows, solvedSummary] = [fixedRows, fixedSummary];
      if (solved.derived) invoice.notes.push(`${solved.derived} di gambar tidak terbaca jelas; diisi dari rumus invoice (DPP = Sub Total ÷ 1,11, PPN = Sub Total − DPP)`);
    }
  }
  // Sel angka dan angka akhirnya (untuk mempelajari bentuk angka dari gambar contoh, scripts/templat-angka.mjs)
  const finalRows = solvedRows ?? rows;
  const finalSummary = solvedSummary ?? summary;
  invoice.numberFields = numberBoxes.map(([row, key, box, field]) => ({ field, key, box, value: parseRupiah(row == null ? finalSummary[key] : finalRows[row][key]) }));
  invoice.warnings.push(...chosen.warnings);
  onProgress?.(1);
  return invoice;
}

/** Nilai hasil berbagai variasi, diurutkan menurut berapa kali muncul (yang pertama dibaca menang kalau seri). */
function ranked(values) {
  const count = new Map();
  for (const v of values) if (v != null) count.set(v, (count.get(v) ?? 0) + 1);
  return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([v, n]) => ({ v, n }));
}

/**
 * Pilih angka dari kandidat-kandidat (hasil tiap variasi) sehingga: Qty × Harga = Jumlah tiap baris, jumlah semua
 * baris = Sub Total = Grand Total, DPP + PPN = Sub Total, dan DPP = Sub Total ÷ 1,11 (dibulatkan). null kalau
 * tidak ada kombinasi yang memenuhi semuanya.
 */
function solveNumbers(rows, summary) {
  const rowOptions = rows.map((r) => {
    const out = [];
    for (const q of ranked(r.qty)) for (const p of ranked(r.price)) for (const t of ranked(r.total)) {
      if (q.v * p.v === t.v) out.push({ qty: q.v, price: p.v, total: t.v, score: q.n + p.n + t.n });
    }
    return out.sort((a, b) => b.score - a.score).slice(0, 4);
  });
  if (rowOptions.some((o) => !o.length)) return null;
  const totals = new Set(ranked(summary.total).map((x) => x.v));
  for (const { v: sub } of ranked(summary.subTotal).filter((x) => totals.has(x.v))) {
    const dpp = Math.round((sub * 100) / 111);
    // Invoice menghitung DPP = Sub Total ÷ 1,11 dan PPN = Sub Total − DPP. Cukup salah satu yang terbaca sama dengan
    // rumus; yang lain (salah baca di semua variasi) diambil dari rumus dan dicatat.
    const dppRead = ranked(summary.dpp).some((x) => x.v === dpp);
    const ppnRead = ranked(summary.ppn).some((x) => x.v === sub - dpp);
    if (!dppRead && !ppnRead) continue;
    // Kombinasi baris (yang paling sering terbaca lebih dulu) yang jumlahnya tepat Sub Total
    const chosen = [];
    const search = (i, sum) => {
      if (i === rowOptions.length) return sum === sub;
      for (const o of rowOptions[i]) {
        chosen[i] = o;
        if (sum + o.total <= sub && search(i + 1, sum + o.total)) return true;
      }
      return false;
    };
    if (search(0, 0)) {
      const derived = !dppRead ? "DPP" : !ppnRead ? "PPN" : null;
      return { rows: chosen.map(({ qty, price, total }) => ({ qty, price, total })), summary: { subTotal: sub, dpp, ppn: sub - dpp, total: sub }, derived };
    }
  }
  return null;
}
