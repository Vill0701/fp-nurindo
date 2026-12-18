// OCR di browser: gambar invoice dibaca di perangkat ini dengan Tesseract (WebAssembly), tidak di-upload ke mana pun.
// Antarmuka recognize sama dengan scripts/ocr-node.mjs (yang dipakai tes).
import Tesseract from "../vendor/tesseract/tesseract.esm.min.js";
import { toGray } from "../src/grid.js";

const base = new URL("../vendor/tesseract/", import.meta.url).href;

/** File gambar (JPEG/PNG/…) → gambar abu-abu {width, height, data, green} untuk src/read-image.js. */
export async function fileToGray(file) {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0);
    const { data } = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    return toGray(data, bitmap.width, bitmap.height);
  } finally {
    bitmap.close();
  }
}

let ready = null;

/** Satu mesin OCR untuk seluruh sesi; dibuat saat pertama kali dibutuhkan (memuat ±7 MB sekali, lalu disimpan browser). */
export function getRecognize() {
  ready ??= (async () => {
    const worker = await Tesseract.createWorker("eng", 1, {
      workerPath: `${base}worker.min.js`,
      corePath: `${base}core/`,
      langPath: `${base}lang`,
      workerBlobURL: false,
      gzip: true,
    });
    let last = "";
    return async (pgm, { mode, digits = false }) => {
      const key = `${mode}|${digits}`;
      if (key !== last) {
        await worker.setParameters({
          tessedit_pageseg_mode: mode === "line" ? "7" : "6",
          tessedit_char_whitelist: digits ? "Rp0123456789." : "",
          preserve_interword_spaces: "1",
        });
        last = key;
      }
      const { data } = await worker.recognize(pgm);
      return { text: data.text.trim(), confidence: data.confidence };
    };
  })().catch((err) => {
    ready = null; // boleh dicoba lagi
    throw err;
  });
  return ready;
}
