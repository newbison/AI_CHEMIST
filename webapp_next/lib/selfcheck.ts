import pkg from "@/package.json";
import { getStoreSummary } from "./patents";
import { getApiKey } from "./settings";

export interface SystemStatus {
  version: string;
  buildTime: string;
  llmConfigured: boolean;
  patents: number;
  topics: { topic: string; count: number }[];
}

/** FR-11 客户端系统自检（纯静态站没有 /api/health）。 */
export function getSystemStatus(): SystemStatus {
  const s = getStoreSummary();
  return {
    version: pkg.version,
    buildTime: process.env.NEXT_PUBLIC_BUILD_TIME ?? "",
    llmConfigured: getApiKey().length > 0,
    patents: s.total,
    topics: s.topics,
  };
}
