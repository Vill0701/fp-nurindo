// Pengenal angka sendiri (pembanding bentuk huruf) untuk sel angka invoice.
import assert from "node:assert/strict";
import { test } from "node:test";
import { classify, glyphs, makeTemplates, normalize, readDigits, readLastDigits } from "../src/digits.js";

// Huruf 3×5 sederhana untuk uji: tiap karakter digambar di gambar putih dengan skala 2
const FONT = {
  0: ["###", "#.#", "#.#", "#.#", "###"],
  1: [".#.", "##.", ".#.", ".#.", "###"],
  7: ["###", "..#", ".#.", ".#.", ".#."],
  ".": ["...", "...", "...", "...", ".#."],
};

function draw(text, { gap = 2, start = 4 } = {}) {
  const s = 2;
  const width = start + text.length * (3 * s + gap) + 4;
  const height = 5 * s + 6;
  const data = new Uint8Array(width * height).fill(255);
  [...text].forEach((ch, i) => {
    if (ch === " ") return;
    FONT[ch].forEach((row, y) =>
      [...row].forEach((c, x) => {
        if (c !== "#") return;
        for (let dy = 0; dy < s; dy++) for (let dx = 0; dx < s; dx++) data[(3 + y * s + dy) * width + start + i * (3 * s + gap) + x * s + dx] = 0;
      }),
    );
  });
  return { width, height, data };
}

test("glyphs memisahkan huruf menurut celah kolom kosong", () => {
  const img = draw("10.7");
  const g = glyphs(img, { x0: 0, y0: 0, x1: img.width, y1: img.height });
  assert.equal(g.length, 4);
  assert.ok(g[2].small, "titik ditandai kecil");
  assert.ok(!g[0].small && !g[1].small && !g[3].small);
});

test("readDigits mengenali angka dengan templat buatan dari contoh berlabel", () => {
  const samples = [];
  for (const text of ["10.7", "71.0", "107"]) {
    const img = draw(text);
    const g = glyphs(img, { x0: 0, y0: 0, x1: img.width, y1: img.height });
    [...text].forEach((ch, i) => ch !== "." && samples.push({ label: ch, grid: normalize(img, g[i]) }));
  }
  const templates = makeTemplates(samples);
  assert.deepEqual(Object.keys(templates).sort(), ["0", "1", "7"]);
  const img = draw("701.1");
  assert.equal(readDigits(img, { x0: 0, y0: 0, x1: img.width, y1: img.height }, templates), "701.1");
  assert.equal(classify(normalize(img, glyphs(img, { x0: 0, y0: 0, x1: img.width, y1: img.height })[0]), templates).label, "7");
});

test("readDigits hanya membaca kelompok angka paling kanan (Rp di kiri dilewati)", () => {
  // "Rp" tiruan: dua blok di kiri, dipisah celah lebar dari angkanya
  const img = draw("1  10.0");
  const templates = makeTemplates(
    ["0", "1"].map((label) => {
      const one = draw(label);
      return { label, grid: normalize(one, glyphs(one, { x0: 0, y0: 0, x1: one.width, y1: one.height })[0]) };
    }),
  );
  assert.equal(readDigits(img, { x0: 0, y0: 0, x1: img.width, y1: img.height }, templates), "10.0");
});

test("readLastDigits: n huruf angka terakhir di baris (label di kirinya diabaikan)", () => {
  const img = draw("1 0 7 1 0 0 1");
  const templates = makeTemplates(
    ["0", "1", "7"].map((label) => {
      const one = draw(label);
      return { label, grid: normalize(one, glyphs(one, { x0: 0, y0: 0, x1: one.width, y1: one.height })[0]) };
    }),
  );
  const box = { x0: 0, y0: 0, x1: img.width, y1: img.height };
  assert.equal(readLastDigits(img, box, templates, 4), "1001");
  assert.equal(readLastDigits(img, box, templates, 9), "", "huruf kurang dari n");
});
