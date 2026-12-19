// Teks hasil OCR gambar invoice → objek invoice. Data uji buatan, bukan data pelanggan asli.
import assert from "node:assert/strict";
import { test } from "node:test";
import { computeFaktur } from "../src/calc.js";
import { applyEdits, buildInvoice, chooseHeader, cleanName, dedupeByNumber, parseHeader, parseRupiah, parseTanggal, suggestFixes, withSuggestion } from "../src/nota.js";
import { DEFAULT_UNITS } from "../src/satuan.js";

const NPWP = "1".repeat(16);

test("parseRupiah membaca angka bertitik ribuan dan salah baca kecil", () => {
  assert.equal(parseRupiah("Rp   1.044.000"), 1044000);
  assert.equal(parseRupiah("1.044.000"), 1044000);
  assert.equal(parseRupiah("Rp 92000"), 92000);
  assert.equal(parseRupiah("Ro 5.500"), 5500);
  assert.equal(parseRupiah("| Rp 72.000 |"), 72000);
  assert.equal(parseRupiah("4"), 4);
  assert.equal(parseRupiah("-"), null);
  assert.equal(parseRupiah(""), null);
  assert.equal(parseRupiah("Rp 1.04.000"), null); // kelompok ribuan tidak lengkap: jangan ditebak
});

test("parseTanggal dd/mm/yyyy", () => {
  assert.equal(parseTanggal("Tgl Faktur : 02/12/2026"), "2026-12-02");
  assert.equal(parseTanggal("Tal Faktur : 10/12/2026"), "2026-12-10");
  assert.equal(parseTanggal("101212026"), null);
  assert.equal(parseTanggal("31/02/2026"), null);
});

test("cleanName membetulkan salah baca huruf X dan merapikan spasi", () => {
  assert.equal(cleanName("HL HITAM 20 ¥ 40 KF ¥ 1,6 MM PUTIH"), "HL HITAM 20 X 40 KF X 1,6 MM PUTIH");
  assert.equal(cleanName("  strip 5 × 19 x 5,7  mtr merah "), "STRIP 5 X 19 X 5,7 MTR MERAH");
  assert.equal(cleanName("| SIKU 40 X 40 |"), "SIKU 40 X 40");
  assert.equal(cleanName("SIKU 30 FULL COKLAT (6,5KG}"), "SIKU 30 FULL COKLAT (6,5KG)");
  assert.equal(cleanName("UNP 100 X 6 MTR (48KG)} TBL"), "UNP 100 X 6 MTR (48KG) TBL");
  assert.equal(cleanName("SIKU 50 {(45X45X8KG) MERAH"), "SIKU 50 (45X45X8KG) MERAH");
  assert.equal(cleanName("PIPA HITAM 1° SCH 40"), 'PIPA HITAM 1" SCH 40');
  assert.equal(cleanName("BATOK BESI 4”"), 'BATOK BESI 4"');
  assert.equal(cleanName("BEHEL 12 MM BAP SN!"), "BEHEL 12 MM BAP SNI");
});

test("parseHeader: tanda seru di nama pembeli dibaca sebagai I", () => {
  assert.equal(parseHeader(["Pelang PT EKA CONTOH MANDIR!"]).buyerName, "PT EKA CONTOH MANDIRI");
});

test("parseHeader: pelanggan, alamat, nomor, dan tanggal faktur", () => {
  const header = parseHeader([
    "Pelang PT. CONTOH ANUGRAH CEMERLANG          Mo Faktur : 00004705",
    "Alamat KP. JALAN CONTOH CIKARANG BARAT       Tal Faktur : 10/12/2026",
    "KAB. BEKASI JAWA BARAT 17847",
    "INVOICE",
  ]);
  assert.deepEqual(header, {
    buyerName: "PT. CONTOH ANUGRAH CEMERLANG",
    address: "KP. JALAN CONTOH CIKARANG BARAT KAB. BEKASI JAWA BARAT 17847",
    number: "00004705",
    date: "2026-12-10",
  });
});

const rows = [
  { no: "1", name: "SIKU 40 X 40 HIJAU X 6 MTR", qty: "4", price: "Rp 92.000", total: "Rp 368.000" },
  { no: "2", name: "HL HITAM 20 X 40 KF X 1,6 MM PUTIH", qty: "5", price: "Rp 108.000", total: "Rp 540.000" },
  { no: "3", name: "PIPA HITAM 1/2\" X 1,6 MM PUTIH", qty: "1", price: "Rp 64.000", total: "Rp 64.000" },
  { no: "4", name: "PIPA HITAM 3/4\" X 1,6 MM PUTIH", qty: "1", price: "Rp 72.000", total: "Rp 72.000" },
  { no: "", name: "", qty: "", price: "", total: "" }, // baris kosong bergaris di bawah barang terakhir
];
const header = { buyerName: "PT. CONTOH ANUGRAH CEMERLANG", address: "", number: "00004705", date: "2026-12-10" };
const summary = { subTotal: "Rp 1.044.000", dpp: "Rp 940.541", ppn: "Rp 103.459", total: "Rp 1.044.000" };
const master = {
  customers: [{ name: "PT. CONTOH ANUGRAH CEMERLANG", npwp: NPWP, nitku: NPWP + "000000" }],
  items: Object.fromEntries(rows.filter((r) => r.name).map((r) => [r.name, { coretaxCode: "720000" }])),
  units: DEFAULT_UNITS,
};

test("buildInvoice + computeFaktur: harga termasuk PPN, PPN sama dengan invoice", () => {
  const invoice = buildInvoice({ header, rows, summary });
  assert.equal(invoice.number, "00004705");
  assert.equal(invoice.lines.length, 4, "baris kosong diabaikan");
  assert.deepEqual(invoice.lines[0], { no: 1, code: "", name: "SIKU 40 X 40 HIJAU X 6 MTR", qty: 4, unit: "PCS", price: 92000, disc: "", total: 368000, issues: [] });
  assert.deepEqual(invoice.summary, { subTotal: 1044000, discount: 0, ppn: 103459, shipping: 0, total: 1044000, dpp: 940541 });
  assert.deepEqual(invoice.errors, []);
  const f = computeFaktur(invoice, master);
  assert.deepEqual(f.checks.filter((c) => c.level === "error" || c.level === "warn"), []);
  assert.equal(f.ready, true);
  assert.equal(f.totals.vatSen, 10345900);
  assert.equal(Math.round(f.totals.taxBaseSen / 100), 940541);
});

test("buildInvoice: angka yang tidak konsisten ditandai, faktur tertahan", () => {
  const bad = rows.map((r) => (r.no === "2" ? { ...r, total: "Rp 548.000" } : r));
  const invoice = buildInvoice({ header, rows: bad, summary: { ...summary, dpp: "Rp 940.000" } });
  assert.deepEqual(invoice.lines[1].issues, ["Qty × Harga (540.000) tidak sama dengan Jumlah (548.000)"]);
  assert.ok(invoice.errors.some((w) => w.includes("DPP")));
  const f = computeFaktur(invoice, master);
  assert.equal(f.ready, false);
});

test("buildInvoice: baris yang angkanya tidak terbaca tetap ada dan menahan faktur", () => {
  const invoice = buildInvoice({ header, rows: rows.map((r) => (r.no === "3" ? { ...r, price: "Rp 6#.000" } : r)), summary });
  assert.equal(invoice.lines[2].price, null);
  assert.equal(computeFaktur(invoice, master).ready, false);
});

test("applyEdits: betulkan nama, angka, nomor, dan tambah baris", () => {
  const invoice = buildInvoice({ header, rows, summary });
  const edited = applyEdits(invoice, {
    number: "00004706",
    lines: { 3: { name: "PIPA HITAM 1/2\" X 1,6 MM", total: 64000 } },
    added: [{ name: "BAUT", qty: 2, price: 500, total: 1000 }],
    summary: { subTotal: 1045000 },
  });
  assert.equal(edited.number, "00004706");
  assert.equal(edited.lines[2].name, "PIPA HITAM 1/2\" X 1,6 MM");
  assert.equal(edited.lines[2].edited, true);
  assert.deepEqual(edited.lines[4], { no: 5, code: "", name: "BAUT", qty: 2, unit: "PCS", price: 500, disc: "", total: 1000, issues: [], added: true });
  assert.equal(edited.summary.subTotal, 1045000);
  assert.equal(invoice.lines.length, 4, "invoice asli tidak berubah");
  assert.equal(invoice.number, "00004705");
});

test("applyEdits: angka yang dibetulkan menghapus catatan masalah baris itu", () => {
  const invoice = buildInvoice({ header, rows: rows.map((r) => (r.no === "3" ? { ...r, price: "Rp 6#.000" } : r)), summary });
  const edited = applyEdits(invoice, { lines: { 3: { price: 64000 } } });
  assert.deepEqual(edited.lines[2].issues, []);
  assert.equal(computeFaktur(edited, master).ready, true);
});

test("dedupeByNumber: gambar dengan No Faktur sama hanya dipakai satu", () => {
  const a = { number: "1", name: "a" };
  const b = { number: "2", name: "b" };
  const c = { number: "1", name: "c" };
  assert.deepEqual(dedupeByNumber([a, b, c]), { kept: [a, b], duplicates: [c] });
});

test("Harga salah baca lebih besar tapi Jumlah benar tetap menahan faktur (tidak jadi potongan)", () => {
  const invoice = buildInvoice({ header, rows: rows.map((r) => (r.no === "1" ? { ...r, price: "Rp 98.000" } : r)), summary });
  const f = computeFaktur(invoice, master);
  assert.equal(f.ready, false);
  assert.ok(f.checks.some((c) => c.level === "error" && c.message.includes("Qty × Harga")));
});

test("DPP di invoice yang tidak cocok menahan faktur", () => {
  const f = computeFaktur(buildInvoice({ header, rows, summary: { ...summary, dpp: "Rp 940.000" } }), master);
  assert.equal(f.ready, false);
});

test("chooseHeader: No Faktur dan tanggal dari pengenal angka, beda dengan Tesseract diberi peringatan", () => {
  assert.deepEqual(chooseHeader({ number: "00017900", date: "14122026" }, { number: "00017300", date: "2026-12-14" }), {
    number: "00017900",
    date: "2026-12-14",
    warnings: ["No Faktur terbaca 00017900 (pembacaan lain: 00017300), cocokkan dengan gambar"],
  });
  assert.deepEqual(chooseHeader({ number: "", date: "99999999" }, { number: "00004705", date: "2026-12-10" }), { number: "00004705", date: "2026-12-10", warnings: [] });
  assert.deepEqual(chooseHeader({ number: "00004705", date: "10122026" }, { number: "", date: null }), { number: "00004705", date: "2026-12-10", warnings: [] });
  assert.deepEqual(chooseHeader({ number: "", date: "" }, { number: "", date: null }).warnings, ["No Faktur tidak terbaca", "Tgl Faktur tidak terbaca"]);
  // Pembacaan sendiri yang beda jauh (huruf label ikut terbaca) kalah dari Tesseract
  assert.deepEqual(chooseHeader({ number: "42327696", date: "" }, { number: "00017698", date: "2026-12-10" }), {
    number: "00017698",
    date: "2026-12-10",
    warnings: ["No Faktur terbaca 00017698 (pembacaan lain: 42327696), cocokkan dengan gambar"],
  });
});

test("applyEdits: ringkasan yang dibetulkan dicek ulang", () => {
  const bad = buildInvoice({ header, rows, summary: { ...summary, total: "Rp 1.04.000" } });
  assert.equal(bad.errors.length, 1);
  assert.deepEqual(applyEdits(bad, { summary: { total: 1044000 } }).errors, []);
  assert.match(applyEdits(bad, { summary: { total: 1044000, dpp: 940000 } }).errors[0], /DPP di invoice/);
});

test("computeFaktur: invoice tanpa No Faktur ditahan", () => {
  const invoice = buildInvoice({ header: { ...header, number: "" }, rows, summary });
  for (const l of invoice.lines) l.unit = "PCS";
  const f = computeFaktur(invoice, master);
  assert.equal(f.ready, false);
  assert.ok(f.checks.some((c) => c.level === "error" && /No Faktur/.test(c.message)));
});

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

test("withSuggestion menyimpan saran sebagai isian dibetulkan, juga untuk baris tambahan", () => {
  const invoice = { lines: [{ name: "A", qty: 4, price: 152000, total: 500000 }, { name: "B", qty: 1, price: 5000, total: 5000 }] };
  // Baris asli: isian lain di baris itu tetap ada
  const e1 = withSuggestion(invoice, { lines: { 1: { name: "A BARU" } } }, 1, "price", 125000);
  assert.deepEqual(e1.lines[1], { name: "A BARU", price: 125000 });
  assert.equal(applyEdits(invoice, e1).lines[0].price, 125000);
  // Sama dengan hasil baca: bukan isian dibetulkan
  assert.deepEqual(withSuggestion(invoice, { lines: { 1: { price: 1 } } }, 1, "price", 152000).lines, {});
  // Baris tambahan (+1 = pos 3): disimpan di added, bukan di lines
  const e2 = withSuggestion(invoice, { added: [{ name: "C", qty: 2, price: 5000, total: 12000 }] }, 3, "price", 6000);
  assert.deepEqual(e2.lines, {});
  assert.equal(e2.added[0].price, 6000);
  const line = applyEdits(invoice, e2).lines[2];
  assert.equal(line.price, 6000);
  assert.deepEqual(line.issues, []);
});
