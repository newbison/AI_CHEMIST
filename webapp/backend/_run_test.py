"""快速端到端测试：折叠屏幕用光学压敏胶"""
import asyncio, time
from dotenv import load_dotenv
load_dotenv()

from examiner_planner import generate_examiner_plan
from examiner_search_engine import examiner_search_stream

VOC = "折叠屏幕用光学压敏胶"

print("=" * 60)
print(f"VOC: {VOC}")
print("=" * 60)

# Step 1: 生成检索计划
print("\n[Step 1] 生成检索计划...")
t0 = time.time()
plan = generate_examiner_plan(VOC)
t1 = time.time()
print(f"  耗时: {t1 - t0:.1f}s")
print(f"  特征: {len(plan.get('necessary_features', []))} | 分类号: {len(plan.get('ipc_cpc_classes', []))} | 检索式: {len(plan.get('search_queries', []))}")

for f in plan.get("necessary_features", []):
    print(f"    {f.get('chinese', '')}: {f.get('english_terms', [])[:3]}")

print("\n  检索式:")
for q in sorted(plan.get("search_queries", []), key=lambda x: x.get("priority", 3)):
    print(f"    P{q.get('priority', 0)} [{q.get('category')}] {q.get('query', '')[:100]}")

# Step 2: 执行检索
print(f"\n[Step 2] 执行检索...")
t2 = time.time()

result = {"patents": [], "total": 0, "high": 0}

async def run():
    async for event in examiner_search_stream(plan, target_count=30, per_query_limit=10):
        t = event.get("type", "")
        if t == "query_start":
            print(f"  Q {event.get('query_id')} P{event.get('priority')} [{event.get('category')}]: {event.get('angle', '')[:50]}")
        elif t == "query_end":
            print(f"    -> {event.get('hits_new')} new (total {event.get('cumulative_unique')})")
        elif t == "done":
            result["patents"] = event.get("patents", [])
            result["total"] = event.get("total_found", 0)
            result["high"] = event.get("high_relevance", 0)
            print(f"  DONE: {result['total']} total, {result['high']} high-relevance")
        elif t == "warning":
            print(f"  WARN: {event.get('message', '')[:80]}")

asyncio.run(run())
t3 = time.time()
print(f"  检索耗时: {t3 - t2:.1f}s")

# Step 3: 展示
patents = result["patents"]
patents.sort(key=lambda x: x.get("score", 0), reverse=True)

high = [p for p in patents if p.get("score", 0) >= 35]
mid = [p for p in patents if 25 <= p.get("score", 0) < 35]
low = [p for p in patents if p.get("score", 0) < 25]

print(f"\n{'='*60}")
print(f"结果: {len(patents)} 篇 | 高相关(>=35): {len(high)} | 中相关(25-34): {len(mid)} | 低相关(<25): {len(low)}")
print(f"总耗时: {t3 - t0:.1f}s")

if high:
    print(f"\n--- 高相关 ---")
    for i, p in enumerate(high[:8], 1):
        print(f"  #{i} [{p.get('score', 0)}分] {p.get('title', '')[:80]}")
        print(f"      {p.get('patent_number', '')} | {p.get('assignee', '')} | {p.get('publication_date', '')}")
        reasons = p.get("match_reasons", [])
        if reasons:
            print(f"      原因: {', '.join(reasons[:3])}")

if mid:
    print(f"\n--- 中相关 ---")
    for i, p in enumerate(mid[:5], 1):
        print(f"  #{i} [{p.get('score', 0)}分] {p.get('title', '')[:80]}")

if not patents:
    print("\n(无结果 — Google Patents 可能限流中)")

print("\n完成!")