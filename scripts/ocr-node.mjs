// OCR di Node (untuk tes dan untuk mencoba satu gambar): sama dengan app/ocr.js, memakai tesseract.js dari node_modules.
// Pakai: node scripts/ocr-node.mjs contoh/gambar.jpeg   → mencetak invoice hasil baca (JSON)
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";
import Tesseract from "tesseract.js";

const require = createRequire(import.meta.url);
const langPath = dirname(require.resolve("@tesseract.js-data/eng/package.json")) + "/4.0.0_best_int";

/** Mesin OCR dengan antarmuka Recognize (lihat src/read-image.js). */
export async function createNodeRecognize() {
  const worker = await Tesseract.createWorker("eng", 1, { langPath, gzip: true, cacheMethod: "none" });
  const recognize = async (pgm, { mode, digits = false }) => {
    await worker.setParameters({
      tessedit_pageseg_mode: mode === "line" ? "7" : "6",
      tessedit_char_whitelist: digits ? "Rp0123456789." : "",
      preserve_interword_spaces: "1",
    });
    const { data } = await worker.recognize(Buffer.from(pgm));
    return { text: data.text.trim(), confidence: data.confidence };
  };
  return { recognize, close: () => worker.terminate() };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { default: jpeg } = await import("jpeg-js");
  const { toGray } = await import("../src/grid.js");
  const { readInvoiceImage } = await import("../src/read-image.js");
  const ocr = await createNodeRecognize();
  for (const file of process.argv.slice(2)) {
    const { width, height, data } = jpeg.decode(readFileSync(file), { useTArray: true });
    const invoice = await readInvoiceImage(toGray(data, width, height), ocr.recognize);
    delete invoice.marks;
    console.log(file, JSON.stringify(invoice, null, 1));
  }
  await ocr.close();
}
