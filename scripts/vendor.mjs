// Salin PDF.js dan Tesseract (OCR) dari node_modules ke vendor/ untuk dipakai browser.
// Jalankan ulang (npm run vendor) setelah memperbarui pdfjs-dist atau tesseract.js.
import { copyFileSync, mkdirSync } from "node:fs";

const copy = (fromDir, toDir, files) => {
  const from = new URL(fromDir, import.meta.url);
  const to = new URL(toDir, import.meta.url);
  mkdirSync(to, { recursive: true });
  for (const [source, target] of files) copyFileSync(new URL(source, from), new URL(target, to));
};

copy("../node_modules/pdfjs-dist/", "../vendor/pdfjs/", [
  ["legacy/build/pdf.min.mjs", "pdf.min.js"],
  ["legacy/build/pdf.worker.min.mjs", "pdf.worker.min.js"],
  ["LICENSE", "LICENSE"],
]);
copy("../node_modules/tesseract.js/", "../vendor/tesseract/", [
  ["dist/tesseract.esm.min.js", "tesseract.esm.min.js"],
  ["dist/worker.min.js", "worker.min.js"],
  ["LICENSE.md", "LICENSE.md"],
]);
// Mesin OCR (WebAssembly): browser memilih sendiri versi yang didukungnya
copy("../node_modules/tesseract.js-core/", "../vendor/tesseract/core/", [
  ["tesseract-core-relaxedsimd-lstm.wasm.js", "tesseract-core-relaxedsimd-lstm.wasm.js"],
  ["tesseract-core-simd-lstm.wasm.js", "tesseract-core-simd-lstm.wasm.js"],
  ["tesseract-core-lstm.wasm.js", "tesseract-core-lstm.wasm.js"],
  ["LICENSE", "LICENSE"],
]);
// Data bahasa Inggris versi "best_int" (lebih teliti membaca angka), sama dengan yang dipakai tes
copy("../node_modules/@tesseract.js-data/eng/4.0.0_best_int/", "../vendor/tesseract/lang/", [["eng.traineddata.gz", "eng.traineddata.gz"]]);
