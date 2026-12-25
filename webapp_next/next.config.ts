import path from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
const projectRoot = path.dirname(fileURLToPath(import.meta.url));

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
    NEXT_PUBLIC_BUILD_TIME: process.env.NEXT_PUBLIC_BUILD_TIME || new Date().toISOString(),
  },
};

export default nextConfig;
