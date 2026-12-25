#!/usr/bin/env node
/**
 * 校验 data/patents.json（CI 构建前强制执行）
 * 规则：
 *  - version === 2；topics 非空；每个 topic 的 strong_keywords / patents 非空
 *  - 每条专利：patent_number / title / source_url / retrieved_date 必填
 *  - source 只能是 local_cache | user_document；source_url 必须是 http(s)
 *  - verified 必须为 boolean；专利号全局唯一
 *  - 同一 strong_keyword 不得出现在两个主题（防止主题串味）
 * 任何 error → 退出码 1（阻断部署）；warning 只提示
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const storePath = path.resolve(here, "../data/patents.json");

const ALLOWED_SOURCES = ["local_cache", "user_document"];
const errors = [];
const warnings = [];

let store;
try {
  store = JSON.parse(readFileSync(storePath, "utf8"));
} catch (e) {
  console.error(`✗ 无法读取 ${storePath}: ${e.message}`);
  process.exit(1);
}

if (store.version !== 2) errors.push(`version 必须为 2，实际: ${JSON.stringify(store.version)}`);
if (!Array.isArray(store.topics) || store.topics.length === 0) {
  errors.push("topics 必须为非空数组");
}

const seenNumbers = new Map();
const keywordOwner = new Map();

for (const [ti, topic] of (store.topics ?? []).entries()) {
  const label = `topics[${ti}] ${JSON.stringify(topic?.topic)}`;
  if (!topic || typeof topic.topic !== "string" || !topic.topic.trim()) errors.push(`${label}: 缺少 topic 名称`);
  if (!Array.isArray(topic?.strong_keywords) || topic.strong_keywords.length === 0) errors.push(`${label}: strong_keywords 不能为空`);
  if (!Array.isArray(topic?.patents) || topic.patents.length === 0) errors.push(`${label}: patents 不能为空`);

  for (const kw of topic?.strong_keywords ?? []) {
    const k = String(kw).trim().toLowerCase();
    if (!k) {
      errors.push(`${label}: 存在空关键词`);
      continue;
    }
    if (keywordOwner.has(k) && keywordOwner.get(k) !== topic.topic) {
      errors.push(`${label}: 关键词 "${kw}" 同时出现在主题 "${keywordOwner.get(k)}"（主题串味风险）`);
    } else {
      keywordOwner.set(k, topic.topic);
    }
  }

  for (const [pi, p] of (topic?.patents ?? []).entries()) {
    const pl = `${label} patents[${pi}] ${p?.patent_number ?? "(no number)"}`;
    if (!p || typeof p !== "object") {
      errors.push(`${pl}: 不是对象`);
      continue;
    }
    for (const field of ["patent_number", "title", "source_url", "retrieved_date"]) {
      if (typeof p[field] !== "string" || !p[field].trim()) errors.push(`${pl}: 缺少必填字段 ${field}`);
    }
    if (!ALLOWED_SOURCES.includes(p.source)) {
      errors.push(`${pl}: source "${p.source}" 非法（只允许 ${ALLOWED_SOURCES.join(" / ")}）`);
    }
    if (p.source_url && !/^https?:\/\//.test(p.source_url)) errors.push(`${pl}: source_url 必须是 http(s) 链接`);
    if (typeof p.verified !== "boolean") errors.push(`${pl}: verified 必须是 boolean`);

    if (p.patent_number) {
      if (seenNumbers.has(p.patent_number)) {
        errors.push(`${pl}: 专利号重复（已在主题 "${seenNumbers.get(p.patent_number)}"）`);
      } else {
        seenNumbers.set(p.patent_number, topic?.topic ?? "");
      }
    }
    if (!p.assignee) warnings.push(`${pl}: assignee 为空（如属未公开可接受）`);
  }
}

for (const [kw, owner] of keywordOwner) {
  if (kw.length <= 1) warnings.push(`关键词 "${kw}"（${owner}）过短，可能误命中`);
}

if (warnings.length) {
  console.log("⚠ warnings:");
  for (const w of warnings) console.log("  - " + w);
}

if (errors.length) {
  console.error(`\n✗ data/patents.json 校验失败（${errors.length} 项）:`);
  for (const e of errors) console.error("  - " + e);
  process.exit(1);
}

console.log(`✓ data/patents.json OK — ${store.topics.length} topics, ${seenNumbers.size} patents, 全部带 source_url 与来源字段`);
