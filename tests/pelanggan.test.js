// Mencocokkan nama pembeli hasil baca gambar dengan data pelanggan (impor Excel). Nama buatan, bukan pelanggan asli.
import assert from "node:assert/strict";
import { test } from "node:test";
import { autoCustomer, computeFaktur, findCustomer, suggestCustomers } from "../src/calc.js";
import { parseCustomerRows } from "../src/master.js";

const NPWP = "1".repeat(16);
const NPWP2 = "2".repeat(16);
const customers = [
  { name: "PT. CONTOH ANUGRAH CEMERLANG", npwp: NPWP, nitku: NPWP + "000000" },
  { name: "PT. EKA CONTOH SENTOSA ", npwp: NPWP2, nitku: NPWP2 + "000000" },
  { name: "CV. CONTOH TEKNIK", npwp: "3".repeat(16), nitku: "3".repeat(16) + "000000" },
  { name: "PT CONTOH TEKNIK", npwp: NPWP2, nitku: NPWP2 + "000000" },
];

test("findCustomer: titik, koma, dan spasi berlebih diabaikan", () => {
  assert.equal(findCustomer(customers, "PT CONTOH ANUGRAH CEMERLANG")?.npwp, NPWP);
  assert.equal(findCustomer(customers, "PT EKA CONTOH SENTOSA")?.npwp, NPWP2);
});

test("suggestCustomers: nama salah baca menyarankan pelanggan terdekat", () => {
  const [first] = suggestCustomers(customers, "PT CONTOH ANUGRAH CEMERLAMG");
  assert.equal(first.customer.name, "PT. CONTOH ANUGRAH CEMERLANG");
  assert.ok(first.score >= 0.9, `skor ${first.score}`);
  // "PT" menempel dengan nama (salah baca spasi)
  assert.equal(suggestCustomers(customers, "PTEKACONTOH SENTOSA")[0].customer.name, "PT. EKA CONTOH SENTOSA ");
  assert.equal(suggestCustomers(customers, "X", 2).length, 2);
});

test("computeFaktur: pembeli yang mirip sekali dicocokkan otomatis dengan peringatan", () => {
  const invoice = {
    number: "1", date: "2026-12-01", buyerName: "PTCONTOH ANUGRAH CEMERLANG", pages: [{ index: 1, of: 1 }],
    lines: [{ no: 1, code: "", name: "SIKU", qty: 1, unit: "PCS", price: 111000, disc: "", total: 111000, issues: [] }],
    summary: { subTotal: 111000, discount: 0, ppn: 11000, shipping: 0, total: 111000 }, warnings: [], notes: [],
  };
  const f = computeFaktur(invoice, { customers, items: { SIKU: { coretaxCode: "720000" } }, units: { PCS: "UM.0021" } });
  assert.equal(f.customer?.npwp, NPWP);
  assert.equal(f.ready, true);
  assert.ok(f.checks.some((c) => c.level === "warn" && c.message.includes("dicocokkan otomatis")));
  // Mirip dengan dua pelanggan sekaligus (PT dan CV bernama sama): tidak dipilih otomatis
  const g = computeFaktur({ ...invoice, buyerName: "CONTOH TEKNIK" }, { customers, items: { SIKU: { coretaxCode: "720000" } }, units: { PCS: "UM.0021" } });
  assert.equal(g.customer, null);
  assert.equal(g.ready, false);
});

test("autoCustomer: nama ganda di data pelanggan dengan NPWP sama tetap dipilih otomatis", () => {
  const twice = [...customers, { name: "PT CONTOH ANUGRAH CEMERLANG ", npwp: NPWP, nitku: NPWP + "000000" }];
  assert.equal(autoCustomer(twice, "PT CONTOH ANUGRAH CEMERLAMG")?.customer.npwp, NPWP);
});

test("suggestCustomers: nama di invoice yang lebih pendek dari nama di data pelanggan tetap disarankan", () => {
  const list = [...customers, { name: "PT. CONTOH FOAM INDONESIA", npwp: NPWP, nitku: NPWP + "000000" }];
  const [first] = suggestCustomers(list, "PT. CONTOH FOAM");
  assert.equal(first.customer.name, "PT. CONTOH FOAM INDONESIA");
  assert.ok(first.score >= 0.8 && first.score < 0.9, `skor ${first.score}: disarankan, tidak dipilih otomatis`);
});

test("parseCustomerRows membaca Excel pelanggan: judul, baris kosong, NPWP diawali 0", () => {
  const rows = [
    ["DATA CUSTOMER CONTOH", null, null],
    [],
    ["NPWP", "NAMA PERUSAHAAN", "ALAMAT"],
    [],
    ["0" + "1".repeat(15), "CONTOH JAYA PERSADA ", null],
    ["0" + "2".repeat(15), "CONTOH PERSADA BETON", "JL. CONTOH NO 1"],
  ];
  const { customers: out, errors } = parseCustomerRows(rows);
  assert.deepEqual(errors, []);
  assert.equal(out.length, 2);
  assert.equal(out[0].npwp, "0" + "1".repeat(15));
  assert.equal(out[1].name, "CONTOH PERSADA BETON", "kolom ALAMAT tidak ikut jadi nama");
});
