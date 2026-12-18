// Deteksi garis tabel invoice pada gambar. Gambar sintetis dibuat di tes; gambar contoh asli hanya ada di laptop.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import jpeg from "jpeg-js";
import { crop, findGrid, scale, tableLayout, toGray, toPgm } from "../src/grid.js";

/** Gambar putih dengan garis hitam 1 px: hlines penuh selebar tabel, vlines dari garis judul sampai garis baris terakhir. */
function synthetic({ width, height, hlines, vlines, tableTop, tableBottom, left = 0, right = width - 1 }) {
  const data = new Uint8Array(width * height).fill(255);
  for (const y of hlines) for (let x = left; x <= right; x++) data[y * width + x] = 0;
  for (const x of vlines) for (let y = tableTop; y <= tableBottom; y++) data[y * width + x] = 0;
  return { width, height, data };
}

test("findGrid menemukan garis datar dan tegak tabel", () => {
  const img = synthetic({ width: 500, height: 300, hlines: [70, 145, 159, 173, 187, 290], vlines: [2, 45, 269, 303, 384, 497], tableTop: 145, tableBottom: 187 });
  const grid = findGrid(img);
  assert.deepEqual(grid.hlines, [70, 145, 159, 173, 187, 290]);
  assert.deepEqual(grid.vlines, [2, 45, 269, 303, 384, 497]);
});

test("tableLayout: judul, baris barang, dan lima kolom", () => {
  // Garis 125 = garis di atas tulisan INVOICE (ada di sebagian gambar); `top` tetap garis di atas kop pelanggan
  const img = synthetic({ width: 500, height: 300, hlines: [70, 125, 145, 159, 173, 187, 290], vlines: [2, 45, 269, 303, 384, 497], tableTop: 145, tableBottom: 187 });
  const layout = tableLayout(findGrid(img), img);
  assert.equal(layout.top, 70);
  assert.deepEqual(layout.header, [145, 159]);
  assert.deepEqual(layout.rows, [[159, 173], [173, 187]]);
  assert.equal(layout.summaryTop, 187);
  assert.equal(layout.bottom, 290);
  assert.deepEqual(layout.columns, { no: [2, 45], name: [45, 269], qty: [269, 303], price: [303, 384], total: [384, 497] });
});

test("tableLayout: tabel satu baris di gambar yang tepi kirinya terpotong", () => {
  // Garis kiri tabel tidak ada di gambar (terpotong); tabel pendek dibanding tinggi gambar
  const img = synthetic({ width: 470, height: 260, hlines: [58, 118, 132, 146, 216], vlines: [40, 264, 298, 379, 469], tableTop: 118, tableBottom: 146 });
  const layout = tableLayout(findGrid(img), img);
  assert.deepEqual(layout.rows, [[132, 146]]);
  assert.deepEqual(Object.keys(layout.columns), ["no", "name", "qty", "price", "total"]);
  assert.deepEqual(layout.columns.no, [0, 40]);
  assert.deepEqual(layout.columns.total, [379, 469]);
});

test("toGray: hijau kotak seleksi Excel dianggap putih", () => {
  const g = toGray(new Uint8ClampedArray([33, 115, 70, 255, 16, 124, 16, 255, 60, 60, 60, 255]), 3, 1);
  assert.deepEqual([...g.data], [255, 255, 60]);
  assert.deepEqual([...g.green], [1, 1, 0], "dicatat supaya garis tabel yang tertimpa kotak hijau tetap ditemukan");
});

test("findGrid: garis tegak yang tertimpa kotak hijau tetap ditemukan", () => {
  const img = synthetic({ width: 500, height: 300, hlines: [70, 145, 159, 173, 187, 290], vlines: [2, 45, 269, 303, 384, 497], tableTop: 145, tableBottom: 187 });
  img.green = new Uint8Array(img.width * img.height);
  for (let y = 159; y < 173; y++) for (const x of [269, 303]) [img.data[y * 500 + x], img.green[y * 500 + x]] = [255, 1];
  assert.deepEqual(findGrid(img).vlines, [2, 45, 269, 303, 384, 497]);
});

test("toGray, crop, scale, dan toPgm", () => {
  const rgba = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255, 255, 0, 0, 255, 0, 0, 255, 255]);
  const g = toGray(rgba, 2, 2);
  assert.deepEqual([...g.data], [255, 0, 76, 29]);
  const c = crop(g, { x0: 1, y0: 0, x1: 2, y1: 2 }, 1);
  assert.equal(c.width, 3);
  assert.equal(c.height, 4);
  assert.equal(c.data[0], 255); // padding putih
  assert.equal(c.data[1 * 3 + 1], 0);
  const s = scale(g, 3);
  assert.equal(s.width, 6);
  assert.equal(s.height, 6);
  const pgm = toPgm(g);
  assert.equal(new TextDecoder().decode(pgm.subarray(0, 11)), "P5\n2 2\n255\n");
  assert.deepEqual([...pgm.subarray(11)], [255, 0, 76, 29]);
});

const dir = new URL("../contoh/", import.meta.url);
const samples = existsSync(dir) ? readdirSync(dir).filter((f) => /\.jpe?g$/i.test(f)) : [];

export function readSample(name) {
  const { width, height, data } = jpeg.decode(readFileSync(new URL(name, dir)), { useTArray: true });
  return toGray(data, width, height);
}

test("gambar contoh: lima kolom dan minimal satu baris barang", { skip: !samples.length && "folder contoh/ tidak ada" }, () => {
  for (const name of samples) {
    const layout = tableLayout(findGrid(readSample(name)), readSample(name));
    assert.ok(layout, `${name}: tabel tidak ditemukan`);
    assert.equal(Object.keys(layout.columns).length, 5, name);
    assert.ok(layout.rows.length >= 1, name);
    const widths = Object.values(layout.columns).map(([a, b]) => b - a);
    const span = widths.reduce((a, b) => a + b, 0);
    assert.ok(widths[1] / span > 0.35 && widths[2] / span < 0.1, `${name}: lebar kolom ${widths}`);
  }
});
