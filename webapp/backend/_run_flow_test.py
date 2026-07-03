"""测试专利审查员式检索完整流程"""
import asyncio, json, sys, time

from dotenv import load_dotenv
load_dotenv()

sys.path.insert(0, '.')

from examiner_planner import generate_examiner_plan
from examiner_search_engine import examiner_search_quick

VOC = "折叠屏幕用光学压敏胶"

print("=" * 60)
print("  专利审查员式检索 - 完整流程测试")
print(f"  VOC: {VOC}")
print("=" * 60)

# Step 1: 生成检索计划
print()
print("[1/3] 生成审查员检索计划...")
t0 = time.time()
plan = generate_examiner_plan(VOC)
t1 = time.time()
print(f"  耗时: {t1-t0:.1f}s")
print(f"  必要技术特征: {len(plan['necessary_features'])} 项")
for f in plan["necessary_features"][:5]:
    print(f"    - {f['chinese']} ({f['category']})")
    terms = ", ".join(f["english_terms"][:3])
    print(f"      EN: {terms}")
print(f"  IPC/CPC分类号: {len(plan['ipc_cpc_classes'])} 个")
for c in plan["ipc_cpc_classes"][:4]:
    core = "核心" if c.get("is_core") else "副"
    print(f"    - {c['code']} ({c['system']}) [{core}] {c['description']}")
print(f"  同义词组: {len(plan['synonym_matrix'])} 组")
for g in plan["synonym_matrix"][:3]:
    print(f"    - {g['concept']}: {', '.join(g['terms'][:4])}")
print(f"  重点申请人: {len(plan['key_assignees'])} 家")
for a in plan["key_assignees"][:5]:
    print(f"    - {a['name']} ({a['country']}): {a['reason']}")
print(f"  检索式: {len(plan['search_queries'])} 个")
for q in sorted(plan["search_queries"], key=lambda x: x.get("priority", 3))[:5]:
    cat_map = {"class_search": "分", "keyword": "关", "assignee": "申", "expansion": "扩"}
    print(f"    [P{q['priority']}][{cat_map.get(q['category'], '?')}] {q['angle']}: {q['query'][:80]}")
its = plan.get("iterative_strategy", "")
print(f"  迭代策略: {its[:100]}...")

# Step 2: 执行检索
print()
print("[2/3] 执行审查员式检索...")
t0 = time.time()
result_plan, patents = asyncio.run(examiner_search_quick(VOC, target_count=30))
t1 = time.time()
print(f"  耗时: {t1-t0:.1f}s")
print(f"  找到专利: {len(patents)} 篇")

if patents:
    high = [p for p in patents if p.get("score", 0) >= 35]
    mid = [p for p in patents if 25 <= p.get("score", 0) < 35]
    print(f"  高相关(>=35分): {len(high)} 篇")
    print(f"  相关(25-34分): {len(mid)} 篇")

    # Step 3: 展示结果
    print()
    print("[3/3] 检索结果（按相关度排序）:")
    print()
    for i, p in enumerate(patents[:15]):
        score = p.get("score", 0)
        bar = "#" * min(int(score), 50)
        print(f"  {i+1:2d}. [{score:2d}/50 {bar}")
        print(f"      [{p['country']}] {p['patent_number']}  {p.get('publication_date', '')}")
        title = p.get("title", "(no title)")[:90]
        print(f"      {title}")
        print(f"      {p.get('assignee', '(no assignee)')}")
        if p.get("match_reasons"):
            for r in p["match_reasons"][:3]:
                print(f"      + {r}")
        print(f"      {p.get('url', '')}")
        snippet = p.get("snippet", "")
        if snippet:
            print(f"      {snippet[:120]}...")
        print()
else:
    print("  (无结果，可能网络问题或LLM无法生成计划)")
    print(f"  检索计划中的检索式数量: {len(plan['search_queries'])}")

print("=" * 60)
print("  完整流程测试结束")
print("=" * 60)