/**
 * FR-04 文档导入的对外入口（PRD §7.2 约定 `lib/doc.ts::parseDocFile / analyzeDoc`）。
 * 实现拆在 lib/doc/ 下：parse.ts（纯浏览器解析）+ analyze.ts（LLM 分析）。
 */
export * from "./doc/parse";
export * from "./doc/analyze";
