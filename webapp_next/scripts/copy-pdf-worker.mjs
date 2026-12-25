/**
 * 把 pdfjs-dist 的 worker 复制到 public/，供浏览器端 PDF 解析加载（同源，满足 CSP default-src 'self'）。
 * 由 package.json 的 predev / prebuild 自动执行；产物 public/pdf.worker.min.mjs 不入库（见 .gitignore）。
 */
import { copyFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = path.join(root, "node_modules", "pdfjs-dist", "legacy", "build", "pdf.worker.min.mjs");
const dir = path.join(root, "public");
const dest = path.join(dir, "pdf.worker.min.mjs");

if (!existsSync(src)) {
  console.error(`[copy-pdf-worker] 找不到 ${src} —— 请先 npm ci`);
  process.exit(1);
}

mkdirSync(dir, { recursive: true });
copyFileSync(src, dest);
console.log(`[copy-pdf-worker] public/pdf.worker.min.mjs (${(statSync(dest).size / 1024).toFixed(0)} KB)`);
