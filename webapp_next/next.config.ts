import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
const projectRoot = path.dirname(fileURLToPath(import.meta.url));

// FR-11：构建信息在构建时注入（静态站没有 /api/health，只能把版本/构建时间/提交号烧进产物）
const pkg = JSON.parse(readFileSync(path.join(projectRoot, "package.json"), "utf8")) as { version?: string };
const buildTime = process.env.NEXT_PUBLIC_BUILD_TIME || new Date().toISOString();
const buildCommit = (process.env.NEXT_PUBLIC_BUILD_COMMIT || process.env.GITHUB_SHA || "").slice(0, 7);
const buildInfo = JSON.stringify({
  version: pkg.version || "0.0.0",
  buildTime,
  commit: buildCommit,
});

const nextConfig: NextConfig = {
  // 仓库根目录另有 package-lock.json，这里显式锁定 Turbopack 根为本工程目录
  turbopack: { root: projectRoot },
  // 纯静态导出 → out/（GitHub Pages 直接托管，无后端）
  output: "export",
  // 项目站点为 /<repo>，用户站点或自定义域名时为空（由 CI 的 configure-pages 输出注入）
  basePath,
  assetPrefix: basePath || undefined,
  images: { unoptimized: true },
  trailingSlash: true,
  env: {
    NEXT_PUBLIC_BASE_PATH: basePath,
    NEXT_PUBLIC_BUILD_TIME: buildTime,
    NEXT_PUBLIC_BUILD_INFO: buildInfo,
  },
};

export default nextConfig;
