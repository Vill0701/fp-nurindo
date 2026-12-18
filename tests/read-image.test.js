// Pembacaan gambar invoice: urutan potongan gambar dan penyusunan invoice (dengan OCR tiruan), lalu akurasi OCR
// sungguhan pada gambar contoh (hanya di laptop yang punya folder contoh/).
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import jpeg from "jpeg-js";
import { computeFaktur } from "../src/calc.js";
import { toGray } from "../src/grid.js";
import { readInvoiceImage, textLines } from "../src/read-image.js";
import { DEFAULT_UNITS } from "../src/satuan.js";
import { DIGIT_TEMPLATES } from "../src/templat-angka.js";

/** Gambar putih dengan tabel invoice tiruan: garis tabel dan "teks" berupa kotak gelap kecil. */
function syntheticInvoice() {
  const width = 500;
  const height = 300;
  const data = new Uint8Array(width * height).fill(255);
  const fill = (x0, y0, x1, y1) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) data[y * width + x] = 0;
  };
  for (const y of [70, 145, 159, 173, 187, 290]) fill(0, y, width, y + 1); // garis datar
  for (const x of [2, 45, 269, 303, 384, 497]) fill(x, 145, x + 1, 188); // garis tegak tabel barang
  fill(10, 80, 130, 88); // kop: Pelang …
  fill(10, 95, 130, 103); // Alamat …
  fill(390, 80, 480, 88); // No Faktur
  fill(390, 95, 480, 103); // Tgl Faktur
  for (const y of [163, 177]) {
    fill(15, y, 25, y + 7); // nomor
    fill(50, y, 170, y + 7); // nama
    fill(280, y, 290, y + 7); // qty
    fill(320, y, 380, y + 7); // harga
    fill(400, y, 490, y + 7); // jumlah
  }
  for (const [k, y] of [[0, 200], [1, 215], [2, 230], [3, 245]]) {
    fill(310, y, 370, y + 7); // label ringkasan
    fill(420, y, 490, y + 7); // angka ringkasan
    void k;
  }
  return { width, height, data };
}

test("textLines menemukan baris teks dan mengabaikan garis tegak", () => {
  const img = syntheticInvoice();
  assert.deepEqual(textLines(img, { x0: 384, y0: 188, x1: 498, y1: 290 }), [[200, 207], [215, 222], [230, 237], [245, 252]]);
});

test("readInvoiceImage menyusun invoice dari potongan gambar yang dibaca", async () => {
  const texts = {
    "header-left": "Pelang PT CONTOH JAYA\nAlamat JL. CONTOH NO 1",
    "header-right": "No Faktur : 00012345\nTgl Faktur : 03/12/2026",
    "row:1:no": "1", "row:1:name": "SIKU 40 ¥ 40", "row:1:qty": "2", "row:1:price": "Rp 50.000", "row:1:total": "Rp 100.000",
    "row:2:no": "2", "row:2:name": "PLAT 2 MM", "row:2:qty": "1", "row:2:price": "Rp 11.000", "row:2:total": "Rp 11.000",
    "summary:1:label": "Sub Total :", "summary:1:value": "Rp 111.000",
    "summary:2:label": "DPP :", "summary:2:value": "Rp 100.000",
    "summary:3:label": "PPN 11% :", "summary:3:value": "Rp 11.000",
    "summary:4:label": "Grand Total :", "summary:4:value": "Rp 111.000",
  };
  const seen = [];
  const recognize = async (pgm, { field, mode, digits }) => {
    seen.push(field);
    assert.ok(pgm instanceof Uint8Array && pgm[0] === 0x50, "potongan dikirim sebagai PGM");
    assert.equal(mode, field.startsWith("header") ? "block" : "line");
    assert.equal(Boolean(digits), /:(no|qty|price|total|value)$/.test(field));
    return { text: texts[field] ?? "", confidence: 90 };
  };
  const invoice = await readInvoiceImage(syntheticInvoice(), recognize);
  assert.equal(invoice.number, "00012345");
  assert.equal(invoice.date, "2026-12-03");
  assert.equal(invoice.buyerName, "PT CONTOH JAYA");
  assert.deepEqual(invoice.lines.map((l) => [l.no, l.name, l.qty, l.price, l.total]), [[1, "SIKU 40 X 40", 2, 50000, 100000], [2, "PLAT 2 MM", 1, 11000, 11000]]);
  assert.deepEqual(invoice.summary, { subTotal: 111000, discount: 0, ppn: 11000, shipping: 0, total: 111000, dpp: 100000 });
  assert.ok(invoice.marks.some((m) => m.kind === "line" && m.label === "2" && m.top >= 173 && m.bottom <= 188));
  assert.ok(invoice.marks.some((m) => m.kind === "summary" && m.key === "ppn"));
  assert.ok(invoice.marks.some((m) => m.kind === "header" && m.key === "buyer"));
  assert.ok(!seen.includes("row:3:name"), "tidak ada baris ketiga");
});

test("angka yang salah baca dicoba ulang dengan variasi lain; dipilih yang cocok dengan semua hitungan", async () => {
  // Variasi 0 salah baca 9→5 di Harga baris 1 dan 9→3 di DPP; variasi lain membaca benar
  const first = {
    "header-left": "Pelang PT CONTOH JAYA", "header-right": "No Faktur : 00012345\nTgl Faktur : 03/12/2026",
    "row:1:no": "1", "row:1:name": "SIKU", "row:1:qty": "4", "row:1:price": "Rp 52.000", "row:1:total": "Rp 368.000",
    "row:2:no": "2", "row:2:name": "PLAT", "row:2:qty": "", "row:2:price": "Rp 676.000", "row:2:total": "Rp 676.000",
    "summary:1:label": "Sub Total", "summary:1:value": "Rp 1.044.000",
    "summary:2:label": "DPP", "summary:2:value": "Rp 340.541",
    "summary:3:label": "PPN 11%", "summary:3:value": "Rp 103.459",
    "summary:4:label": "Grand Total", "summary:4:value": "Rp 1.044.000",
  };
  const retry = { "row:1:price": ["Rp 32.000", "Rp 92.000"], "row:2:qty": ["", "1"], "summary:2:value": ["Rp 940.541", "Rp 340.541"] };
  const calls = [];
  const recognize = async (pgm, { field, variant }) => {
    calls.push(`${field}@${variant}`);
    if (variant === 0) return { text: first[field] ?? "", confidence: 90 };
    return { text: retry[field]?.[(variant - 1) % retry[field].length] ?? first[field] ?? "", confidence: 50 };
  };
  const invoice = await readInvoiceImage(syntheticInvoice(), recognize);
  assert.deepEqual(invoice.lines.map((l) => [l.qty, l.price, l.total, l.issues.length]), [[4, 92000, 368000, 0], [1, 676000, 676000, 0]]);
  assert.equal(invoice.summary.dpp, 940541);
  assert.deepEqual(invoice.errors, []);
  assert.ok(!calls.some((c) => /name@[1-9]/.test(c)), "nama barang tidak dibaca ulang");
});

test("DPP atau PPN yang salah baca di semua variasi diambil dari rumus kalau angka lainnya cocok", async () => {
  const texts = {
    "header-left": "Pelang PT CONTOH JAYA", "header-right": "No Faktur : 00012345",
    "row:1:no": "1", "row:1:name": "SIKU", "row:1:qty": "4", "row:1:price": "Rp 92.000", "row:1:total": "Rp 368.000",
    "row:2:no": "2", "row:2:name": "PLAT", "row:2:qty": "1", "row:2:price": "Rp 676.000", "row:2:total": "Rp 676.000",
    "summary:1:label": "Sub Total", "summary:1:value": "Rp 1.044.000",
    "summary:2:label": "DPP", "summary:2:value": "Rp 940.541",
    "summary:3:label": "PPN 11%", "summary:3:value": "Rp 103.45", // angka terakhir hilang di semua variasi
    "summary:4:label": "Grand Total", "summary:4:value": "Rp 1.044.000",
  };
  const invoice = await readInvoiceImage(syntheticInvoice(), async (pgm, { field }) => ({ text: texts[field] ?? "", confidence: 90 }));
  assert.deepEqual(invoice.errors, []);
  assert.equal(invoice.summary.ppn, 103459);
  assert.ok(invoice.notes.some((n) => n.includes("PPN")), "dicatat bahwa PPN diambil dari rumus");
});

test("DPP dan PPN yang keduanya tidak cocok tidak ditebak", async () => {
  const texts = {
    "header-left": "Pelang PT CONTOH JAYA", "header-right": "No Faktur : 00012345",
    "row:1:no": "1", "row:1:name": "SIKU", "row:1:qty": "4", "row:1:price": "Rp 92.000", "row:1:total": "Rp 368.000",
    "row:2:no": "2", "row:2:name": "PLAT", "row:2:qty": "1", "row:2:price": "Rp 676.000", "row:2:total": "Rp 676.000",
    "summary:1:label": "Sub Total", "summary:1:value": "Rp 1.044.000",
    "summary:2:label": "DPP", "summary:2:value": "Rp 340.541",
    "summary:3:label": "PPN 11%", "summary:3:value": "Rp 103.45",
    "summary:4:label": "Grand Total", "summary:4:value": "Rp 1.044.000",
  };
  const invoice = await readInvoiceImage(syntheticInvoice(), async (pgm, { field }) => ({ text: texts[field] ?? "", confidence: 90 }));
  assert.ok(invoice.errors.length > 0);
});

test("angka yang tidak bisa dicocokkan dengan variasi mana pun tetap ditandai", async () => {
  const texts = {
    "header-left": "Pelang PT CONTOH JAYA", "header-right": "No Faktur : 00012345",
    "row:1:no": "1", "row:1:name": "SIKU", "row:1:qty": "4", "row:1:price": "Rp 52.000", "row:1:total": "Rp 368.000",
    "row:2:no": "2", "row:2:name": "PLAT", "row:2:qty": "1", "row:2:price": "Rp 676.000", "row:2:total": "Rp 676.000",
    "summary:1:label": "Sub Total", "summary:1:value": "Rp 1.044.000",
    "summary:2:label": "DPP", "summary:2:value": "Rp 940.541",
    "summary:3:label": "PPN 11%", "summary:3:value": "Rp 103.459",
    "summary:4:label": "Grand Total", "summary:4:value": "Rp 1.044.000",
  };
  const invoice = await readInvoiceImage(syntheticInvoice(), async (pgm, { field }) => ({ text: texts[field] ?? "", confidence: 90 }));
  assert.deepEqual(invoice.lines[0].issues, ["Qty × Harga (208.000) tidak sama dengan Jumlah (368.000)"]);
});

test("dengan templat angka, sel angka dibaca pengenal angka dulu, Tesseract sebagai pembanding", async () => {
  // Templat tiruan: semua huruf angka dikenali sebagai "7" → angka tidak konsisten, jadi Tesseract tetap dipanggil
  const templates = { 7: new Array(97).fill(1) };
  const calls = [];
  const invoice = await readInvoiceImage(syntheticInvoice(), async (pgm, { field }) => {
    calls.push(field);
    return { text: "", confidence: 0 };
  }, { templates });
  assert.ok(calls.includes("row:1:price"), "Tesseract dipakai sebagai pembanding");
  assert.equal(invoice.numberFields.find((f) => f.field === "row:1:price").value, 7, "angka dari pengenal angka dipakai");
});

test("gambar tanpa tabel ditolak dengan pesan jelas", async () => {
  const img = { width: 100, height: 100, data: new Uint8Array(10000).fill(255) };
  await assert.rejects(readInvoiceImage(img, async () => ({ text: "", confidence: 0 })), /Tabel invoice tidak ditemukan/);
});

// --- Akurasi OCR sungguhan pada gambar contoh ---
const dir = new URL("../contoh/", import.meta.url);
const samples = existsSync(dir) ? readdirSync(dir).filter((f) => /\.jpe?g$/i.test(f)).sort() : [];
const NPWP = "1".repeat(16); // pelanggan buatan: yang diuji di sini angka, bukan pencocokan pelanggan

test("gambar contoh: angka terbaca benar atau faktur tertahan", { skip: !samples.length && "folder contoh/ tidak ada", timeout: 30 * 60 * 1000 }, async () => {
  const { createNodeRecognize } = await import("../scripts/ocr-node.mjs");
  const ocr = await createNodeRecognize();
  const report = [];
  let numbersOk = 0;
  try {
    for (const name of samples) {
      const { width, height, data } = jpeg.decode(readFileSync(new URL(name, dir)), { useTArray: true });
      const invoice = await readInvoiceImage(toGray(data, width, height), ocr.recognize, { templates: DIGIT_TEMPLATES });
      const items = Object.fromEntries(invoice.lines.map((l) => [l.name, { coretaxCode: "720000" }]));
      const f = computeFaktur(invoice, { customers: [{ name: invoice.buyerName, npwp: NPWP, nitku: NPWP + "000000" }], items, units: DEFAULT_UNITS });
      const errors = f.checks.filter((c) => c.level === "error").map((c) => c.message);
      if (f.ready) numbersOk++;
      // Faktur yang lolos harus benar-benar konsisten: baris = Sub Total, PPN sama dengan invoice
      if (f.ready) {
        assert.equal(invoice.lines.reduce((a, l) => a + l.total, 0), invoice.summary.subTotal, name);
        assert.equal(Math.round(f.totals.vatSen / 100), invoice.summary.ppn, name);
      }
      const odd = invoice.lines.map((l) => l.name).filter((n) => /[^A-Z0-9 ,.\/"'()\-X]/.test(n));
      report.push(`${f.ready ? "OK " : "-- "}${name} | ${invoice.number} ${invoice.date} | ${invoice.warnings.join("; ")} | ${invoice.buyerName} | ${invoice.lines.length} baris${odd.length ? ` | nama aneh: ${odd.join("; ")}` : ""}${errors.length ? ` | ${errors.join("; ")}` : ""}`);
    }
  } finally {
    await ocr.close();
    console.log(report.join("\n"));
  }
  assert.ok(numbersOk >= 57, `hanya ${numbersOk} dari ${samples.length} gambar yang angkanya lolos`);
});
