#!/usr/bin/env node
/** 本地预览静态产物：模拟 GitHub Pages 的 /<repo>/ 子路径。用法：NEXT_PUBLIC_BASE_PATH=/AI_CHEMIST npm run preview */
import { readFile, stat } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../out");
const base = process.env.NEXT_PUBLIC_BASE_PATH || "";
const port = Number(process.env.PORT || 4173);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
};

http
  .createServer(async (req, res) => {
    const u = new URL(req.url ?? "/", "http://localhost");
    let p = decodeURIComponent(u.pathname);
    if (base) {
      if (!p.startsWith(base)) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end(`404 — path must start with basePath ${base}`);
        return;
      }
      p = p.slice(base.length) || "/";
    }
    let file = path.normalize(path.join(root, p));
    if (!file.startsWith(root)) {
      res.writeHead(403);
      res.end();
      return;
    }
    try {
      let st = await stat(file);
      if (st.isDirectory()) {
        file = path.join(file, "index.html");
        st = await stat(file);
      }
      const data = await readFile(file);
      res.writeHead(200, { "Content-Type": MIME[path.extname(file)] ?? "application/octet-stream" });
      res.end(data);
    } catch {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("404");
    }
  })
  .listen(port, () => {
    console.log(`preview: http://localhost:${port}${base}/`);
  });
