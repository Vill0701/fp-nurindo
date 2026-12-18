// Pelajari bentuk angka (templat untuk src/digits.js) dari gambar contoh di contoh/ yang angkanya sudah terbukti benar
// (faktur lolos semua pengecekan). Hasilnya ditulis ke src/templat-angka.js: hanya bentuk huruf, tanpa data invoice.
// Pakai: node scripts/templat-angka.mjs
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import jpeg from "jpeg-js";
import { computeFaktur } from "../src/calc.js";
import { makeTemplates, normalize, numberGlyphs } from "../src/digits.js";
import { toGray } from "../src/grid.js";
import { readInvoiceImage } from "../src/read-image.js";
import { DEFAULT_UNITS } from "../src/satuan.js";
import { createNodeRecognize } from "./ocr-node.mjs";

const dir = new URL("../contoh/", import.meta.url);
const NPWP = "1".repeat(16);
const formatted = (key, n) => (key === "qty" ? String(n) : n.toLocaleString("id-ID"));

export async function collectSamples(files) {
  const ocr = await createNodeRecognize();
  const samples = [];
  try {
    for (const name of files) {
      const { width, height, data } = jpeg.decode(readFileSync(new URL(name, dir)), { useTArray: true });
      const img = toGray(data, width, height);
      const invoice = await readInvoiceImage(img, ocr.recognize);
      const items = Object.fromEntries(invoice.lines.map((l) => [l.name, { coretaxCode: "720000" }]));
      const f = computeFaktur(invoice, { customers: [{ name: invoice.buyerName, npwp: NPWP, nitku: NPWP + "000000" }], items, units: DEFAULT_UNITS });
      if (!f.ready) continue;
      for (const { key, box, value } of invoice.numberFields) {
        if (value == null) continue;
        const text = formatted(key, value);
        const g = numberGlyphs(img, box);
        if (g.length !== text.length || g.some((x, i) => x.small !== (text[i] === "."))) continue;
        g.forEach((x, i) => text[i] !== "." && samples.push({ image: name, label: text[i], grid: normalize(img, x) }));
      }
    }
  } finally {
    await ocr.close();
  }
  return samples;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const files = readdirSync(dir).filter((f) => /\.jpe?g$/i.test(f)).sort();
  const samples = await collectSamples(files);
  const templates = makeTemplates(samples);
  const counts = Object.fromEntries(Object.keys(templates).sort().map((d) => [d, samples.filter((s) => s.label === d).length]));
  writeFileSync(
    new URL("../src/templat-angka.js", import.meta.url),
    `// Dibuat oleh scripts/templat-angka.mjs dari gambar contoh (jumlah huruf per angka: ${JSON.stringify(counts)}).\n` +
      `// Bentuk rata-rata tiap angka (kisi 8×12 + perbandingan lebar/tinggi); tidak memuat data invoice.\n` +
      `export const DIGIT_TEMPLATES = ${JSON.stringify(templates)};\n`,
  );
  console.log("templat ditulis", counts);
}
