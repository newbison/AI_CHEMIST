"""审查员式流式检索引擎 — SSE实时进度输出，7步检索法全流程。

用法：
    async for event in examiner_search_stream(plan, target_count=30):
        yield f"data: {json.dumps(event)}\\n\\n"
"""
from __future__ import annotations

import asyncio
import json
import time
from typing import AsyncIterator

from examiner_planner import ExaminerSearchPlan, generate_examiner_plan
from patent_scoring import score_patent, get_relevance_label
from patent_search import (
    Patent,
    search_google_patents,
    search_google_scholar,
    search_patents_with_fallback,
)


async def examiner_search_stream(
    plan: ExaminerSearchPlan,
    *,
    target_count: int = 30,
    per_query_limit: int = 10,
    enable_citation_expansion: bool = True,
    enable_detail_fetch: bool = False,
) -> AsyncIterator[dict]:
    """审查员式检索主流程（SSE流式）。

    事件类型：
    - plan_ready: 检索计划已就绪
    - query_start: 开始执行某个检索式
    - query_end: 检索式执行完成
    - patent_found: 找到新专利（去重后，含评分）
    - citation_start: 开始引文追溯
    - citation_found: 引文扩展到新专利
    - step_complete: 一个步骤完成
    - done: 全部完成
    - warning: 警告
    - error: 错误

    Args:
        plan: 审查员检索计划
        target_count: 目标专利总数
        per_query_limit: 每个检索式取前N条
        enable_citation_expansion: 是否启用引文追溯
        enable_detail_fetch: 是否抓取高相关专利详情（Claims等）
    """
    search_queries = plan.get("search_queries", [])
    if not search_queries:
        yield {"type": "error", "message": "检索计划中没有检索式"}
        return

    # 按优先级排序
    sorted_queries = sorted(search_queries, key=lambda q: q.get("priority", 3))

    yield {
        "type": "plan_ready",
        "plan": plan,
        "total_queries": len(sorted_queries),
        "target_count": target_count,
    }

    all_patents: dict[str, dict] = {}  # patent_number -> dict
    search_log: list[dict] = []
    consecutive_empty = 0  # 连续空结果计数

    # ---- 第一轮：按优先级执行检索式 ----
    for idx, q_info in enumerate(sorted_queries):
        query_str = q_info.get("query", "").strip()
        if not query_str:
            continue

        query_priority = q_info.get("priority", 3)
        yield {
            "type": "query_start",
            "query_id": q_info.get("query_id", f"q{idx}"),
            "priority": query_priority,
            "category": q_info.get("category", "keyword"),
            "angle": q_info.get("angle", ""),
            "query_string": query_str[:100],
        }

        # 执行检索（发送限速等待提示）
        total_q = len(sorted_queries)
        yield {
            "type": "rate_limit_wait",
            "current": idx + 1,
            "total": total_q,
            "message": f"第 {idx + 1}/{total_q} 个检索式 — 等待限速中 (~5~10s)",
        }
        try:
            hits = await asyncio.to_thread(
                search_google_patents, query_str, num=per_query_limit, country="", timeout=8.0
            )
            # 如果 503，等 3 秒重试一次
            if not hits and query_priority <= 2:
                yield {
                    "type": "rate_limit_wait",
                    "current": idx + 1,
                    "total": total_q,
                    "message": f"第 {idx + 1}/{total_q} 个检索式 — 503 触发退避重试 (~3s)",
                }
                await asyncio.sleep(3.0)
                hits = await asyncio.to_thread(
                    search_google_patents, query_str, num=per_query_limit, country="", timeout=8.0
                )
        except Exception as e:
            msg = str(e)[:100]
            yield {"type": "warning", "message": f"检索式 {q_info.get('query_id')} 失败: {msg}"}
            hits = []

        # 连续空结果检测：前3个查询都空 → 可能被限流，回退到多源检索
        if not hits:
            consecutive_empty += 1
        else:
            consecutive_empty = 0

        if consecutive_empty >= 3 and not all_patents:
            yield {"type": "warning", "message": "Google Patents 持续限流，切换到多源回退检索..."}
            search_log.append({
                "query_id": "fallback", "query": "multi-source fallback",
                "priority": 3, "hits_raw": 0, "hits_new": 0,
            })
            # 用核心术语做一次多源回退检索
            core_terms = []
            for f in plan.get("necessary_features", [])[:3]:
                eng = f.get("english_terms") or f.get("terms_en") or []
                core_terms.extend(eng[:2])
            fallback_query = " OR ".join(core_terms[:6]) if core_terms else query_str
            fallback_hits = await asyncio.to_thread(
                search_patents_with_fallback, fallback_query, num=target_count, prefer_us=True
            )
            for p in fallback_hits:
                if p.patent_number and p.patent_number not in all_patents:
                    patent_dict = {
                        "patent_number": p.patent_number,
                        "title": p.title,
                        "assignee": p.assignee,
                        "snippet": p.snippet,
                        "publication_date": p.publication_date,
                        "source": p.source,
                        "url": p.url,
                        "country": p.country,
                        "_query_priority": 3,
                        "_query_category": "expansion",
                        "_search_query": fallback_query,
                    }
                    total, breakdown, reasons = score_patent(
                        patent_dict, plan, query_priority=3,
                    )
                    patent_dict["score"] = total
                    patent_dict["score_breakdown"] = breakdown.to_dict()
                    patent_dict["match_reasons"] = reasons
                    label, _ = get_relevance_label(total)
                    patent_dict["relevance_label"] = label
                    all_patents[p.patent_number] = patent_dict
            break  # 回退后直接结束

        new_count = 0
        for p in hits:
            if p.patent_number and p.patent_number not in all_patents:
                patent_dict = {
                    "patent_number": p.patent_number,
                    "title": p.title,
                    "assignee": p.assignee,
                    "snippet": p.snippet,
                    "publication_date": p.publication_date,
                    "source": p.source,
                    "url": p.url,
                    "country": p.country,
                    "_query_priority": query_priority,
                    "_query_category": q_info.get("category", "keyword"),
                    "_search_query": query_str,
                }
                # 实时评分
                total, breakdown, reasons = score_patent(
                    patent_dict, plan, query_priority=query_priority,
                )
                patent_dict["score"] = total
                patent_dict["score_breakdown"] = breakdown.to_dict()
                patent_dict["match_reasons"] = reasons
                label, _ = get_relevance_label(total)
                patent_dict["relevance_label"] = label

                all_patents[p.patent_number] = patent_dict
                new_count += 1

                yield {
                    "type": "patent_found",
                    "patent": patent_dict,
                    "score": total,
                    "match_reasons": reasons,
                    "rank": len(all_patents),
                }

        search_log.append({
            "query_id": q_info.get("query_id"),
            "query": query_str[:80],
            "priority": query_priority,
            "hits_raw": len(hits),
            "hits_new": new_count,
        })

        yield {
            "type": "query_end",
            "query_id": q_info.get("query_id", f"q{idx}"),
            "hits_raw": len(hits),
            "hits_new": new_count,
            "cumulative_unique": len(all_patents),
        }

        # 达到目标数量可提前结束第一轮
        if len(all_patents) >= target_count:
            break

        # 避免触发限流
        await asyncio.sleep(2.0)

    # ---- 第二轮：引文追溯扩展 ----
    if enable_citation_expansion and len(all_patents) < target_count:
        yield {"type": "step_complete", "step": "citation_expansion", "message": "开始引文追溯扩展..."}

        # 取高分专利作为种子
        high_score_patents = sorted(
            all_patents.values(), key=lambda x: x.get("score", 0), reverse=True
        )[:5]

        for seed in high_score_patents:
            if len(all_patents) >= target_count:
                break

            seed_num = seed["patent_number"]
            yield {"type": "citation_start", "source_patent": seed_num, "direction": "backward"}

            # 用种子专利的关键词扩展检索
            seed_title = seed.get("title", "")
            if seed_title:
                title_terms = " ".join([w for w in seed_title.split() if len(w) > 3][:5])
                yield {
                    "type": "rate_limit_wait",
                    "current": high_score_patents.index(seed) + 1,
                    "total": len(high_score_patents),
                    "message": f"引文追溯 {seed_num} — 等待限速中 (~5~10s)",
                }
                try:
                    citation_hits = await asyncio.to_thread(
                        search_google_scholar, title_terms, num=5, timeout=6.0
                    )
                except Exception:
                    citation_hits = []

                new_from_citation = 0
                for p in citation_hits:
                    if p.patent_number and p.patent_number not in all_patents:
                        patent_dict = {
                            "patent_number": p.patent_number,
                            "title": p.title,
                            "assignee": p.assignee,
                            "snippet": p.snippet,
                            "publication_date": p.publication_date,
                            "source": p.source,
                            "url": p.url,
                            "country": p.country,
                            "_query_priority": 3,
                            "_query_category": "expansion",
                            "_search_query": f"citation_from:{seed_num}",
                        }
                        total, breakdown, reasons = score_patent(
                            patent_dict, plan, query_priority=3,
                        )
                        patent_dict["score"] = total
                        patent_dict["score_breakdown"] = breakdown.to_dict()
                        patent_dict["match_reasons"] = reasons
                        label, _ = get_relevance_label(total)
                        patent_dict["relevance_label"] = label

                        all_patents[p.patent_number] = patent_dict
                        new_from_citation += 1

                        yield {
                            "type": "citation_found",
                            "source_patent": seed_num,
                            "patent": patent_dict,
                            "score": total,
                        }

                if new_from_citation:
                    yield {
                        "type": "step_complete",
                        "step": "citation_expansion",
                        "message": f"从 {seed_num} 扩展 {new_from_citation} 篇新专利",
                    }

            await asyncio.sleep(0.3)

    # ---- 最终排序和输出 ----
    all_scored = sorted(all_patents.values(), key=lambda x: x.get("score", 0), reverse=True)

    high_relevance = [p for p in all_scored if p.get("score", 0) >= 35]
    default_selected = [p["patent_number"] for p in high_relevance[:8]]

    yield {
        "type": "done",
        "total_found": len(all_scored),
        "high_relevance": len(high_relevance),
        "selected_default": default_selected,
        "patents": all_scored,
        "search_log": search_log,
        "plan": plan,
    }


async def examiner_search_quick(
    voc: str,
    *,
    target_count: int = 30,
) -> tuple[ExaminerSearchPlan, list[dict]]:
    """非流式快速检索（兼容旧接口）。

    Returns:
        (plan, patents) — 检索计划和专利列表
    """
    plan = await asyncio.to_thread(generate_examiner_plan, voc)
    patents = []
    async for event in examiner_search_stream(plan, target_count=target_count):
        if event["type"] == "done":
            patents = event.get("patents", [])
            break
    return plan, patents