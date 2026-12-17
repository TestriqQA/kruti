// Build-time check (see the Dockerfile): can the OCR worker start from the files
// in this image? lib/ocr.ts treats a worker that will not start as "text check
// skipped", so nothing at run time would fail if a file went missing.
import path from "node:path";
import tesseract from "tesseract.js";

const TIMEOUT_MS = 30_000;

const timer = setTimeout(() => {
  console.error(`[ocr-check] FAILED: the worker did not start within ${TIMEOUT_MS / 1000}s`);
  process.exit(1);
}, TIMEOUT_MS);

// A missing core throws inside the worker thread and never rejects createWorker.
process.on("uncaughtException", (err) => {
  console.error("[ocr-check] FAILED:", err?.message ?? err);
  process.exit(1);
});

try {
  // Same options as lib/ocr.ts.
  const worker = await tesseract.createWorker("eng", tesseract.OEM.LSTM_ONLY, {
    langPath: path.join(process.cwd(), "node_modules", "@tesseract.js-data", "eng", "4.0.0_best_int"),
    gzip: true,
    cacheMethod: "none",
    errorHandler: () => {},
  });
  clearTimeout(timer);
  await worker.terminate();
  console.log("[ocr-check] OK: the OCR worker starts");
  process.exit(0);
} catch (err) {
  console.error("[ocr-check] FAILED:", err?.message ?? err);
  process.exit(1);
}
