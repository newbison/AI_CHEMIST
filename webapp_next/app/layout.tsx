import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AI Chemist — 从客户 VOC 到研发决策 | From Customer VOC to R&D Decisions",
  description:
    "以真实、可追溯的专利为证据的 R&D 情报助手：VOC → CTQ → X-Y → DOE → 报告。纯静态站点，浏览器直连 DeepSeek。An R&D intelligence assistant grounded in real, traceable patents.",
  applicationName: "AI Chemist",
};

export const viewport: Viewport = {
  themeColor: "#0f766e",
};

/** 纯静态站不能设响应头，CSP 用 <meta>（仅生产环境注入，避免影响 next dev 的 HMR）。 */
const PROD_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' https://api.deepseek.com",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <head>{process.env.NODE_ENV === "production" && <meta httpEquiv="Content-Security-Policy" content={PROD_CSP} />}</head>
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased">{children}</body>
    </html>
  );
}
