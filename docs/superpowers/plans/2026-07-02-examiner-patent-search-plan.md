# 专利审查员式检索系统重构 — 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将专利搜索从"4角度关键词黑盒搜索"重构为"专利审查员7步检索法"，支持SSE流式进度、10维度评分、引文追溯、权利要求抓取，并删除LLM生成假专利的数据源。

**Architecture:** 后端新建3个模块（`examiner_planner.py` / `patent_scoring.py` / `examiner_search_engine.py`），修改2个现有模块（`patent_search.py`删除LLM回退 / `main.py`新增SSE端点+旧版备份端点）；前端新建2个组件（`SearchProgressStep.tsx` / `PatentDetailDrawer.tsx`），修改3个组件（`InputStep.tsx`简化 / `PatentsStep.tsx`增强 / `App.tsx`路由）。

**Tech Stack:** Python 3.11+ (FastAPI + httpx + OpenAI SDK), TypeScript (React + Vite), SSE (Server-Sent Events)

**依赖关系:** 后端任务必须按顺序执行（planner → scoring → engine → main.py），前端任务可并行；前端类型定义必须先于组件。

---

## 阶段一：后端核心重构（串行依赖）

### Task 1: 新建专利评分系统 `patent_scoring.py`

**Files:**
- Create: `webapp/backend/patent_scoring.py`
- Reference: `rd-portfolio-rd-intelligence/rubrics/patent_relevance_scoring.md`

- [ ] **Step 1: 创建 `patent_scoring.py` — 10维度评分系统**

```python
"""专利相关度评分系统 — 10维度评分，总分50分。

参照 rd-portfolio-rd-intelligence/rubrics/patent_relevance_scoring.md
"""
from __future__ import annotations
from dataclasses import dataclass, field


@dataclass
class ScoreBreakdown:
    """10维度评分明细"""
    class_match: int = 0        # 分类号匹配 0-10
    feature_coverage: int = 0   # 必要技术特征覆盖 0-10
    keyword_position: int = 0   # 关键词命中位置 0-5
    assignee_weight: int = 0    # 申请人权重 0-5
    citation_importance: int = 0  # 引用网络重要性 0-5
    time_relevance: int = 0     # 时间相关性 0-5
    family_size: int = 0        # 同族专利数量 0-3
    claims_match: int = 0       # 权利要求对应度 0-4
    domain_match: int = 0       # 技术领域匹配 0-2
    priority_bonus: int = 0     # 检索式优先级加权 0-1

    @property
    def total(self) -> int:
        return sum([
            self.class_match, self.feature_coverage, self.keyword_position,
            self.assignee_weight, self.citation_importance, self.time_relevance,
            self.family_size, self.claims_match, self.domain_match, self.priority_bonus,
        ])

    def to_dict(self) -> dict:
        return {
            "class_match": self.class_match,
            "feature_coverage": self.feature_coverage,
            "keyword_position": self.keyword_position,
            "assignee_weight": self.assignee_weight,
            "citation_importance": self.citation_importance,
            "time_relevance": self.time_relevance,
            "family_size": self.family_size,
            "claims_match": self.claims_match,
            "domain_match": self.domain_match,
            "priority_bonus": self.priority_bonus,
            "total": self.total,
        }


def score_patent(
    patent: dict,
    plan: dict,
    *,
    query_priority: int = 3,
    citation_count: int = 0,
    family_count: int = 0,
) -> tuple[int, ScoreBreakdown, list[str]]:
    """对单篇专利进行10维度评分。

    Args:
        patent: 专利数据 dict，含 patent_number/title/snippet/assignee/country/publication_date
        plan: 检索计划 dict，含 necessary_features/ipc_cpc_classes/key_assignees/synonym_matrix
        query_priority: 命中此专利的检索式优先级（0-3）
        citation_count: 被引次数（从 Google Patents 抓取）
        family_count: 同族专利数

    Returns:
        (total_score, breakdown, match_reasons) — 总分0-50，评分明细，匹配原因列表
    """
    breakdown = ScoreBreakdown()
    reasons: list[str] = []

    title = (patent.get("title") or "").lower()
    snippet = (patent.get("snippet") or "").lower()
    assignee = (patent.get("assignee") or "").lower()
    pub_date = patent.get("publication_date", "")
    patent_country = (patent.get("country") or "").upper()

    # ---- 维度1: 分类号匹配 (0-10) ----
    ipc_cpc_classes = plan.get("ipc_cpc_classes", [])
    for cls in ipc_cpc_classes:
        code = cls.get("code", "")
        if code and code.lower() in snippet:
            if cls.get("is_core", False):
                breakdown.class_match = min(10, breakdown.class_match + 7)
                reasons.append(f"命中核心分类号 {code} ({cls.get('description', '')})")
            else:
                breakdown.class_match = min(10, breakdown.class_match + 3)
                reasons.append(f"命中副分类号 {code} ({cls.get('description', '')})")

    # ---- 维度2: 必要技术特征覆盖 (0-10) ----
    features = plan.get("necessary_features", [])
    if not features:
        features = plan.get("technical_features", [])
    text_combined = f"{title} {snippet}"
    feature_score = 0
    for f in features:
        terms = f.get("english_terms", [])
        if not terms:
            chinese = f.get("chinese", f if isinstance(f, str) else "")
            if isinstance(chinese, str) and chinese.lower() in text_combined:
                feature_score += 2
                continue
        for term in terms:
            if term.lower() in text_combined:
                feature_score += 2
                reasons.append(f"包含技术特征: {term}")
                break
    breakdown.feature_coverage = min(10, feature_score)

    # ---- 维度3: 关键词命中位置 (0-5) ----
    # 从同义词矩阵提取所有术语
    all_terms: list[str] = []
    for group in plan.get("synonym_matrix", []):
        for t in group.get("terms", [])[:5]:
            all_terms.append(t.lower())
    if not all_terms:
        for q in plan.get("search_queries", [])[:3]:
            qs = q.get("query", "")
            all_terms.extend([w.lower() for w in qs.split() if len(w) > 3])

    title_hits = sum(1 for t in all_terms if t in title)
    snippet_hits = sum(1 for t in all_terms if t in snippet)
    if title_hits >= 3:
        breakdown.keyword_position = 5
        reasons.append("关键词命中标题")
    elif title_hits >= 1:
        breakdown.keyword_position = 3
        reasons.append("部分关键词命中标题")
    elif snippet_hits >= 2:
        breakdown.keyword_position = 2
        reasons.append("关键词命中摘要")

    # ---- 维度4: 申请人权重 (0-5) ----
    key_assignees = plan.get("key_assignees", [])
    for a in key_assignees:
        name = a.get("name", "").lower()
        if name and name in assignee:
            breakdown.assignee_weight = 5
            reasons.append(f"重点申请人: {a.get('name', name)}")
            break
    if breakdown.assignee_weight == 0 and assignee:
        # 非重点申请人但有大公司特征
        for big in ["3m", "dupont", "basf", "dow", "nitto", "tesa", "lg", "samsung", "panasonic", "toray", "teijin", "sumitomo", "hitachi", "sony", "bosch", "siemens", "saint-gobain", "henkel", "lintec", "zeon", "soken"]:
            if big in assignee:
                breakdown.assignee_weight = 3
                reasons.append(f"已知行业申请人: {assignee}")
                break

    # ---- 维度5: 引用网络重要性 (0-5) ----
    if citation_count >= 20:
        breakdown.citation_importance = 5
        reasons.append(f"被引{citation_count}次（高影响力专利）")
    elif citation_count >= 10:
        breakdown.citation_importance = 4
        reasons.append(f"被引{citation_count}次")
    elif citation_count >= 5:
        breakdown.citation_importance = 3
    elif citation_count >= 1:
        breakdown.citation_importance = 1

    # ---- 维度6: 时间相关性 (0-5) ----
    import datetime
    try:
        if pub_date and len(pub_date) >= 4:
            year = int(pub_date[:4])
            current_year = datetime.datetime.now().year
            age = current_year - year
            if age <= 3:
                breakdown.time_relevance = 5
            elif age <= 6:
                breakdown.time_relevance = 3
            elif age <= 10:
                breakdown.time_relevance = 1
            else:
                breakdown.time_relevance = 0
            if age <= 3:
                reasons.append(f"近3年专利 ({year})")
        else:
            breakdown.time_relevance = 1
    except (ValueError, TypeError):
        breakdown.time_relevance = 1

    # ---- 维度7: 同族专利数量 (0-3) ----
    if family_count >= 5:
        breakdown.family_size = 3
        reasons.append(f"同族专利{family_count}件（多国布局）")
    elif family_count >= 2:
        breakdown.family_size = 2
    elif family_count >= 1:
        breakdown.family_size = 1

    # ---- 维度8: 权利要求对应度 (0-4) ----
    claims_text = (patent.get("claims_text") or "").lower()
    if claims_text:
        claims_hits = sum(1 for t in all_terms if t in claims_text)
        if claims_hits >= 4:
            breakdown.claims_match = 4
            reasons.append("权利要求与VOC高度对应")
        elif claims_hits >= 2:
            breakdown.claims_match = 2
            reasons.append("权利要求部分对应VOC")

    # ---- 维度9: 技术领域匹配 (0-2) ----
    domain_keywords = ["battery", "adhesive", "tape", "film", "coating", "membrane", "electrode", "electrolyte", "polymer", "resin", "composite", "ceramic", "metal", "alloy", "semiconductor", "solar", "fuel cell", "sensor", "catalyst", "separator"]
    domain_hits = sum(1 for dk in domain_keywords if dk in title or dk in snippet)
    if domain_hits >= 3:
        breakdown.domain_match = 2
    elif domain_hits >= 1:
        breakdown.domain_match = 1

    # ---- 维度10: 检索式优先级加权 (0-1) ----
    if query_priority <= 0:
        breakdown.priority_bonus = 1
    elif query_priority == 1:
        breakdown.priority_bonus = 1

    return breakdown.total, breakdown, reasons


def get_relevance_label(score: int) -> tuple[str, str]:
    """根据分数返回相关度标签和CSS类名。

    Returns:
        (label, css_class): 如 ("核心相关", "relevance-core")
    """
    if score >= 35:
        return ("核心相关", "relevance-core")
    elif score >= 25:
        return ("相关", "relevance-high")
    elif score >= 15:
        return ("背景参考", "relevance-medium")
    else:
        return ("低相关", "relevance-low")


def score_and_rank(
    patents: list[dict],
    plan: dict,
    *,
    min_score: int = 0,
) -> list[dict]:
    """批量评分并排序专利列表。

    Args:
        patents: 专利列表
        plan: 检索计划
        min_score: 最低分阈值，低于此分不返回（默认0=全部返回）

    Returns:
        按总分降序排列的专利列表，每项增加 score/score_breakdown/match_reasons/relevance_label
    """
    scored = []
    for p in patents:
        total, breakdown, reasons = score_patent(
            p, plan,
            query_priority=p.get("_query_priority", 3),
            citation_count=p.get("_citation_count", 0),
            family_count=p.get("_family_count", 0),
        )
        label, _ = get_relevance_label(total)
        p["score"] = total
        p["score_breakdown"] = breakdown.to_dict()
        p["match_reasons"] = reasons
        p["relevance_label"] = label
        if total >= min_score:
            scored.append(p)

    scored.sort(key=lambda x: x["score"], reverse=True)
    return scored
```

- [ ] **Step 2: 验证语法**

Run: `python -m py_compile webapp/backend/patent_scoring.py`
Expected: 无输出（编译成功）

- [ ] **Step 3: 快速功能验证**

Run: `cd webapp/backend && python -c "from patent_scoring import score_patent, score_and_rank, get_relevance_label; print('OK')"`
Expected: `OK`

---

### Task 2: 新建检索计划生成模块 `examiner_planner.py`

**Files:**
- Create: `webapp/backend/examiner_planner.py`
- Reference: `webapp/backend/voc_analyzer.py` (fallback JSON解析模式)
- Reference: `webapp/backend/common/json_utils.py` (`parse_json_with_fallback`)

- [ ] **Step 1: 创建 `examiner_planner.py` — 审查员检索计划生成**

```python
"""审查员检索计划生成模块 — 从VOC生成完整的7步检索法计划。

输入：VOC文本（中英文均可）
输出：ExaminerSearchPlan — 包含技术特征、IPC/CPC分类号、同义词矩阵、
      重点申请人、20+检索式、迭代策略
"""
from __future__ import annotations

import json
import logging
import os
import re
from typing import TypedDict

from openai import OpenAI

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# 类型定义
# ---------------------------------------------------------------------------

class Feature(TypedDict):
    id: str
    chinese: str
    english_terms: list[str]
    category: str       # product / method / use
    is_necessary: bool


class PatentClass(TypedDict):
    code: str
    system: str         # IPC / CPC / LOC
    description: str
    confidence: float
    is_core: bool


class SynonymGroup(TypedDict):
    concept: str
    terms: list[str]


class Assignee(TypedDict):
    name: str
    country: str
    reason: str


class SearchQuery(TypedDict):
    query_id: str
    priority: int       # 0=P0(块检索), 1=P1(特征组合), 2=P2(申请人), 3=P3(引文扩展)
    category: str       # class_search / keyword / assignee / expansion
    angle: str
    query: str          # Google Patents 检索式
    purpose: str
    rationale: str


class ExaminerSearchPlan(TypedDict):
    necessary_features: list[Feature]
    additional_features: list[Feature]
    ipc_cpc_classes: list[PatentClass]
    synonym_matrix: list[SynonymGroup]
    key_assignees: list[Assignee]
    search_queries: list[SearchQuery]
    iterative_strategy: str


# ---------------------------------------------------------------------------
# 内部辅助
# ---------------------------------------------------------------------------

def _get_client() -> OpenAI:
    key = os.environ.get("DEEPSEEK_API_KEY", "")
    if not key:
        raise RuntimeError("未设置 DEEPSEEK_API_KEY")
    return OpenAI(
        api_key=key,
        base_url=os.environ.get("DEEPSEEK_BASE_URL", "https://api.deepseek.com"),
        timeout=60.0,
    )


def _parse_json_with_fallback(text: str, expected_keys: list[str]) -> dict | None:
    """从LLM响应中提取JSON，失败返回None。"""
    # 尝试直接解析
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        pass
    # 尝试提取 ```json ... ``` 块
    m = re.search(r'```(?:json)?\s*\n?(.*?)\n?```', text, re.DOTALL)
    if m:
        try:
            return json.loads(m.group(1))
        except json.JSONDecodeError:
            pass
    # 尝试提取 { ... } 块
    m = re.search(r'\{.*\}', text, re.DOTALL)
    if m:
        try:
            return json.loads(m.group())
        except json.JSONDecodeError:
            pass
    return None


def _get_fallback_plan(voc: str) -> ExaminerSearchPlan:
    """LLM不可用时的兜底计划。"""
    return ExaminerSearchPlan(
        necessary_features=[Feature(
            id="f1", chinese="核心技术需求", english_terms=[voc],
            category="product", is_necessary=True,
        )],
        additional_features=[],
        ipc_cpc_classes=[],
        synonym_matrix=[],
        key_assignees=[],
        search_queries=[SearchQuery(
            query_id="fallback_1", priority=3, category="keyword",
            angle="兜底关键词检索", query=voc,
            purpose="LLM不可用时的基础关键词检索",
            rationale="直接使用原始VOC进行搜索",
        )],
        iterative_strategy="如结果不足请尝试简化关键词或检查网络连接",
    )


# ---------------------------------------------------------------------------
# 主函数
# ---------------------------------------------------------------------------

def generate_examiner_plan(voc: str) -> ExaminerSearchPlan:
    """用LLM生成完整的专利审查员检索计划。

    Args:
        voc: 客户需求描述（中英文均可）

    Returns:
        ExaminerSearchPlan — 包含完整的7步检索法所需信息
        失败时返回 fallback 计划
    """
    client = _get_client()

    prompt = f"""你是资深专利审查员，精通USPTO/EPO/CNIPA检索指南。请根据以下技术需求(VOC)，
生成完整的专利审查员检索计划。

VOC:
{voc}

请严格按照以下JSON格式返回（不要任何额外文字）：

```json
{{
  "necessary_features": [
    {{"id": "f1", "chinese": "中文特征描述", "english_terms": ["english term1", "synonym2"], "category": "product|method|use", "is_necessary": true}}
  ],
  "additional_features": [],
  "ipc_cpc_classes": [
    {{"code": "H01M50/403", "system": "CPC", "description": "电池绝缘件", "confidence": 0.9, "is_core": true}}
  ],
  "synonym_matrix": [
    {{"concept": "终止胶带", "terms": ["termination tape", "end tape", "stop tape", "adhesive tape", "PSA tape"]}}
  ],
  "key_assignees": [
    {{"name": "Nitto Denko", "country": "JP", "reason": "电池胶带领域龙头"}}
  ],
  "search_queries": [
    {{"query_id": "q1", "priority": 0, "category": "class_search", "angle": "核心分类号检索", "query": "cpc:H01M50/403 AND (adhesive OR PSA) AND electrolyte", "purpose": "在电池绝缘件分类下检索耐电解液胶带", "rationale": "块检索，查全率最高"}}
  ],
  "iterative_strategy": "如结果不足，去掉分类号限制扩展检索；如结果过多，增加技术特征限定"
}}
```

要求：
1. **necessary_features**：拆解5-8个必要技术特征（缺一不可），区分产品/方法/用途。每个特征给2-4个英文术语（含同义词）。
2. **ipc_cpc_classes**：给出4-8个最相关的IPC/CPC分类号（带置信度），标注核心/副分类。检索式要优先使用分类号。
3. **synonym_matrix**：为8-12个核心技术概念生成同义词/上位词/下位词/缩写矩阵，每个概念4-8个术语。
4. **key_assignees**：列出5-10个本领域主要申请人，说明原因。
5. **search_queries**：生成20-30个检索式，按优先级分4级：
   - P0(priority=0, 6-10个): 分类号块检索 `cpc:CLASS AND (term1 OR term2) AND core_term`
   - P1(priority=1, 8-12个): 特征组合检索 `(term1a OR term1b) AND (term2a OR term2b)`
   - P2(priority=2, 4-8个): 申请人定向检索 `assignee:"NAME" AND cpc:CLASS AND core_term`
   - P3(priority=3, 2-4个): 扩展检索（宽泛关键词，用于引文扩展）
6. **iterative_strategy**：给出检索范围调整策略（结果太多/太少时如何调整）

检索式注意：
- 使用 Google Patents 高级搜索算子：cpc:/ipc:/assignee:/inventor:/before:/after:
- 优先美国专利，英文术语
- 分类号+关键词组合优于纯关键词
- 使用 OR 连接同义词，AND 连接不同技术特征
"""

    try:
        resp = client.chat.completions.create(
            model=os.environ.get("DEEPSEEK_MODEL", "deepseek-v4-pro"),
            messages=[{"role": "user", "content": prompt}],
            temperature=0.2,
            max_tokens=4096,
        )
        text = resp.choices[0].message.content.strip()
    except Exception as e:
        logger.error(f"[examiner_planner] LLM调用失败: {e}")
        return _get_fallback_plan(voc)

    data = _parse_json_with_fallback(text, [
        "necessary_features", "ipc_cpc_classes", "synonym_matrix",
        "key_assignees", "search_queries", "iterative_strategy",
    ])
    if not data or not isinstance(data, dict):
        logger.warning(f"[examiner_planner] JSON解析失败: {text[:200]}")
        return _get_fallback_plan(voc)

    plan = ExaminerSearchPlan(
        necessary_features=[
            Feature(
                id=str(f.get("id", f"f{i}")),
                chinese=str(f.get("chinese", "")),
                english_terms=[str(t) for t in f.get("english_terms", []) if t],
                category=str(f.get("category", "product")),
                is_necessary=bool(f.get("is_necessary", True)),
            )
            for i, f in enumerate(data.get("necessary_features", [])[:10])
            if f.get("english_terms")
        ],
        additional_features=[
            Feature(
                id=str(f.get("id", f"af{i}")),
                chinese=str(f.get("chinese", "")),
                english_terms=[str(t) for t in f.get("english_terms", []) if t],
                category=str(f.get("category", "product")),
                is_necessary=False,
            )
            for i, f in enumerate(data.get("additional_features", [])[:8])
            if f.get("english_terms")
        ],
        ipc_cpc_classes=[
            PatentClass(
                code=str(c.get("code", "")),
                system=str(c.get("system", "CPC")),
                description=str(c.get("description", "")),
                confidence=float(c.get("confidence", 0.5)),
                is_core=bool(c.get("is_core", False)),
            )
            for c in data.get("ipc_cpc_classes", [])[:12]
            if c.get("code")
        ],
        synonym_matrix=[
            SynonymGroup(
                concept=str(g.get("concept", "")),
                terms=[str(t) for t in g.get("terms", [])[:10] if t],
            )
            for g in data.get("synonym_matrix", [])[:15]
            if g.get("terms")
        ],
        key_assignees=[
            Assignee(
                name=str(a.get("name", "")),
                country=str(a.get("country", "")),
                reason=str(a.get("reason", "")),
            )
            for a in data.get("key_assignees", [])[:15]
            if a.get("name")
        ],
        search_queries=[
            SearchQuery(
                query_id=str(q.get("query_id", f"q{i}")),
                priority=int(q.get("priority", 3)),
                category=str(q.get("category", "keyword")),
                angle=str(q.get("angle", "检索")),
                query=str(q.get("query", "")),
                purpose=str(q.get("purpose", "")),
                rationale=str(q.get("rationale", "")),
            )
            for i, q in enumerate(data.get("search_queries", [])[:30])
            if q.get("query")
        ],
        iterative_strategy=str(data.get("iterative_strategy", "")),
    )
    return plan
```

- [ ] **Step 2: 验证语法**

Run: `python -m py_compile webapp/backend/examiner_planner.py`
Expected: 无输出（编译成功）

- [ ] **Step 3: 测试fallback计划**

Run:
```
cd webapp/backend && python -c "
from examiner_planner import _get_fallback_plan, generate_examiner_plan
fb = _get_fallback_plan('test voc')
print(f'fallback: {len(fb[\"search_queries\"])} queries, {len(fb[\"necessary_features\"])} features')
print('OK')
"
```
Expected: `fallback: 1 queries, 1 features` + `OK`

---

### Task 3: 新建流式检索引擎 `examiner_search_engine.py`

**Files:**
- Create: `webapp/backend/examiner_search_engine.py`
- Depends on: `examiner_planner.py`, `patent_scoring.py`, `patent_search.py`

- [ ] **Step 1: 创建 `examiner_search_engine.py` — SSE流式检索引擎**

```python
"""审查员式流式检索引擎 — SSE实时进度输出，7步检索法全流程。

用法：
    async for event in examiner_search_stream(plan, target_count=30):
        yield f"data: {json.dumps(event)}\n\n"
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
    search_patentsview,
    search_google_scholar,
    search_patents_with_fallback,
    fetch_patent_detail,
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

        # 执行检索（分类号检索用Google Patents，关键词也用Google Patents）
        try:
            hits = await asyncio.to_thread(
                search_google_patents, query_str, num=per_query_limit, country="", timeout=6.0
            )
        except Exception as e:
            msg = str(e)[:100]
            yield {"type": "warning", "message": f"检索式 {q_info.get('query_id')} 失败: {msg}"}
            hits = []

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
        await asyncio.sleep(0.3)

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
            seed_assignee = seed.get("assignee", "")

            # 方案1: 用种子标题关键词扩展
            if seed_title:
                title_terms = " ".join([w for w in seed_title.split() if len(w) > 3][:5])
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
    # 按评分降序排列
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
```

- [ ] **Step 2: 验证语法**

Run: `python -m py_compile webapp/backend/examiner_search_engine.py`
Expected: 无输出（编译成功）

---

### Task 4: 修改 `patent_search.py` — 删除LLM生成回退，增强算子支持

**Files:**
- Modify: `webapp/backend/patent_search.py` — 多处修改

- [ ] **Step 1: 删除 `search_via_llm` 函数（第806-885行）**

Edit `webapp/backend/patent_search.py`:
- 删除 `search_via_llm` 整个函数（第806行到第885行）
- 删除上方的注释块 `# 6. LLM 生成候选专利...`

- [ ] **Step 2: 修改 `search_patents_with_fallback` — 删除第7级LLM回退（第1122-1126行）**

Edit `webapp/backend/patent_search.py`:
Replace:
```python
    # ---- 第 7 级：LLM 生成 ----
    if os.environ.get("PATENTS_ALLOW_LLM_FALLBACK", "0") == "1":
        llm_pats = search_via_llm(keywords, num=num)
        if collect(llm_pats, "LLM Generated"):
            return list(all_candidates.values())[:num]
```
With:
```python
    # 第 7 级已删除（LLM 生成专利违反真实性原则）
    # 所有网络源均失败时，返回已收集到的结果（即使 < 5 条）
```

- [ ] **Step 3: 修改 `search_patents_with_fallback` 注释 — 更新回退链描述（第1054-1063行）**

Edit `webapp/backend/patent_search.py`:
Replace:
```python
    """多级回退检索 — 6 级自动切换，优先 Google，被墙自动跳下一级。

    回退链（每级拿 >= 5 条结果就提前返回）：
      1. Google Patents xhr/query（US first → global）
         └─ 含中文关键词 → 自动翻译英文重试
      2. USPTO PatentsView API（美国政府，国内可能可达）
      3. EPO OPS API（欧洲专利局，国内可达，需免费注册）
      4. WIPO Patentscope（联合国 WIPO，国内可达）
      5. Google Scholar Patents（谷歌学术，国内常可通）
      6. 中国专利过滤（via Google Patents，如果还能通）
      7. LLM 生成（需 PATENTS_ALLOW_LLM_FALLBACK=1）
      8. 本地真实专利缓存（纯保底）
    """
```
With:
```python
    """多级回退检索 — 6 级自动切换，优先 Google，被墙自动跳下一级。

    回退链（每级拿 >= 5 条结果就提前返回）：
      1. Google Patents xhr/query（US first → global）
         └─ 含中文关键词 → 自动翻译英文重试
      2. USPTO PatentsView API（美国政府，国内可能可达）
      3. EPO OPS API（欧洲专利局，国内可达，需免费注册）
      4. WIPO Patentscope（联合国 WIPO，国内可达）
      5. Google Scholar Patents（谷歌学术，国内常可通）
      6. 中国专利过滤（via Google Patents，如果还能通）
      7. 本地真实专利缓存（纯保底）

    注意：已删除 LLM 生成回退 — 违反专利检索真实性原则。
    所有网络源均失败时，如实返回空结果。
    """
```

- [ ] **Step 4: 增强 `search_google_patents` — 支持高级搜索算子**

在 `search_google_patents` 函数开头添加算子检测逻辑。在 `query_str = f"q={urllib.parse.quote(keywords)}"` 之前插入：

```python
    # 检测高级搜索算子（cpc:/ipc:/assignee:/inventor:/before:/after:）
    # 有算子时不用 country 过滤，让算子本身控制范围
    has_operator = any(
        kw in keywords for kw in
        ["cpc:", "ipc:", "assignee:", "inventor:", "before:", "after:"]
    )
    if has_operator:
        country = ""  # 算子检索不限制国家
```

- [ ] **Step 5: 修改 `Patent` dataclass 的 `to_dict` — 新增字段**

在 `Patent` 类定义（第62-74行）中增加 `to_dict` 方法返回新字段：

```python
    def to_dict(self) -> dict:
        d = asdict(self)
        # 新增字段（兼容前端）
        d.setdefault("score", None)
        d.setdefault("match_reasons", [])
        d.setdefault("search_query", "")
        d.setdefault("citations", [])
        d.setdefault("cited_by", [])
        d.setdefault("claims", [])
        d.setdefault("abstract", "")
        d.setdefault("legal_status", "")
        d.setdefault("family_members", [])
        return d
```

- [ ] **Step 6: 验证语法**

Run: `python -m py_compile webapp/backend/patent_search.py`
Expected: 无输出（编译成功）

- [ ] **Step 7: 验证 LLM 回退已被删除**

Run:
```
cd webapp/backend && python -c "
import patent_search as ps
# 确认 search_via_llm 不存在
assert not hasattr(ps, 'search_via_llm'), 'search_via_llm should be removed'
# 确认 llm_generated 不在回退链中
import inspect
src = inspect.getsource(ps.search_patents_with_fallback)
assert 'llm_generated' not in src, 'llm_generated should not appear in fallback'
print('OK: LLM fallback removed')
"
```
Expected: `OK: LLM fallback removed`

---

### Task 5: 修改 `main.py` — 新增SSE端点 + 旧版备份端点

**Files:**
- Modify: `webapp/backend/main.py`

- [ ] **Step 1: 添加新模块导入**

在 `main.py` 顶部导入区域（第31-51行附近），在 `from voc_analyzer import` 之后添加：

```python
from examiner_planner import generate_examiner_plan  # noqa: E402
from examiner_search_engine import examiner_search_stream, examiner_search_quick  # noqa: E402
```

- [ ] **Step 2: 添加 `from fastapi.responses import StreamingResponse` 确认已存在**

检查第23行是否已有 `from fastapi.responses import StreamingResponse`。

- [ ] **Step 3: 新增请求模型 `ExaminerSearchRequest`**

在 `SearchRequest` 类（第83行）之后添加：

```python
class ExaminerSearchRequest(BaseModel):
    voc: str
    num: int = 30
    enable_citation_expansion: bool = True
    plan: dict | None = None  # 可选：用户编辑后的计划
```

- [ ] **Step 4: 新增 `/api/examiner/plan` 端点**

在 `/api/search-examiner` 端点之后（或任意合适位置）添加：

```python
@app.post("/api/examiner/plan")
def examiner_plan(req: AnalyzeVocRequest) -> dict:
    """生成审查员检索计划（供用户预览/编辑）。"""
    try:
        plan = generate_examiner_plan(req.voc)
        return {
            "plan": plan,
            "total_queries": len(plan.get("search_queries", [])),
            "warning": "",
        }
    except Exception as e:
        return {
            "plan": None,
            "total_queries": 0,
            "warning": f"计划生成失败: {str(e)}",
        }
```

- [ ] **Step 5: 新增 `/api/examiner/search/stream` SSE端点**

```python
@app.post("/api/examiner/search/stream")
async def examiner_search_stream_endpoint(req: ExaminerSearchRequest):
    """审查员式检索 — SSE流式进度输出（推荐）。

    实时推送检索进度、命中专利、评分和最终结果。
    """
    async def event_generator():
        # 生成或使用传入的计划
        if req.plan:
            plan = req.plan
        else:
            try:
                plan = await asyncio.to_thread(generate_examiner_plan, req.voc)
            except Exception as e:
                yield f"data: {json.dumps({'type': 'error', 'message': f'计划生成失败: {str(e)}'})}\n\n"
                return

        async for event in examiner_search_stream(
            plan,
            target_count=req.num,
            enable_citation_expansion=req.enable_citation_expansion,
        ):
            yield f"data: {json.dumps(event, ensure_ascii=False)}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
```

注意：需要在文件顶部添加 `import asyncio`（如果还没有）。

- [ ] **Step 6: 新增 `/api/search-legacy` 旧版备份端点**

```python
@app.post("/api/search-legacy")
def search_patents_legacy(req: SearchRequest) -> dict:
    """旧版多角度检索（备份按钮用）。

    保留旧的 VOC 拆解 → 4角度关键词检索流程。
    """
    if req.keywords and req.keywords.strip():
        patents = search_patents_with_fallback(req.keywords.strip(), num=req.num, prefer_us=True)
        return {
            "keywords": req.keywords.strip(),
            "strategies": [],
            "total": len(patents),
            "patents": [p.to_dict() for p in patents],
            "warning": "" if patents else "未找到专利，Google Patents 可能限流，请稍后重试",
            "search_mode": "legacy",
        }

    strategies = analyze_voc_to_strategies(req.voc)
    if not strategies:
        kw = _extract_keywords(req.voc)
        patents = search_patents_with_fallback(kw, num=req.num, prefer_us=True)
        return {
            "keywords": kw,
            "strategies": [],
            "total": len(patents),
            "patents": [p.to_dict() for p in patents],
            "warning": "" if patents else "VOC 分析失败且未找到专利，请稍后重试",
            "search_mode": "legacy",
        }

    patents = search_by_strategies(strategies, num_per_angle=8, total=req.num)
    if not patents:
        fallback_query = strategies[0].get("query", "")
        if fallback_query:
            patents = search_patents_with_fallback(fallback_query, num=req.num, prefer_us=True)

    return {
        "keywords": " | ".join(s["query"] for s in strategies),
        "strategies": strategies,
        "total": len(patents),
        "patents": [p.to_dict() for p in patents],
        "warning": "" if patents else "Google Patents 暂时不可用（可能限流），请等待 1-2 分钟后重试",
        "search_mode": "legacy",
    }
```

- [ ] **Step 7: 修改 `/api/search` 默认端点 — 使用审查员式检索**

将 `/api/search` 端点改为默认调用审查员式检索（非流式）：

```python
@app.post("/api/search")
def search_patents(req: SearchRequest) -> dict:
    """专利检索 — 默认使用审查员式7步检索法。

    流程：
    1. 默认：审查员式检索（分类号+关键词+申请人+引文追溯）
    2. 若用户给了 keywords → 走单次回退检索
    3. 若审查员式检索失败 → 自动回退到旧版多角度检索
    """
    # 用户显式给了关键词 → 走快速单次检索
    if req.keywords and req.keywords.strip():
        patents = search_patents_with_fallback(req.keywords.strip(), num=req.num, prefer_us=True)
        return {
            "keywords": req.keywords.strip(),
            "strategies": [],
            "examiner_plan": None,
            "total": len(patents),
            "patents": [p.to_dict() for p in patents],
            "warning": "" if patents else "未找到专利，Google Patents 可能限流，请稍后重试",
            "search_mode": "keyword",
        }

    # 默认：审查员式检索
    print("[search] 默认使用专利审查员式7步检索法")
    try:
        import asyncio as _asyncio
        plan, patents = _asyncio.run(examiner_search_quick(req.voc, target_count=req.num))

        if patents:
            # 转换为 Patent 对象列表
            patent_objs = []
            for p_dict in patents:
                p = Patent(
                    patent_number=p_dict.get("patent_number", ""),
                    title=p_dict.get("title", ""),
                    assignee=p_dict.get("assignee", ""),
                    snippet=p_dict.get("snippet", ""),
                    publication_date=p_dict.get("publication_date", ""),
                    source=p_dict.get("source", ""),
                    url=p_dict.get("url", ""),
                    country=p_dict.get("country", ""),
                )
                patent_objs.append(p)

            return {
                "keywords": " | ".join(
                    q["query"][:60] for q in sorted(
                        plan.get("search_queries", []),
                        key=lambda x: x.get("priority", 3)
                    )[:3]
                ),
                "strategies": [],
                "examiner_plan": plan,
                "total": len(patent_objs),
                "patents": [p.to_dict() for p in patent_objs],
                "warning": "",
                "search_mode": "examiner",
            }
        else:
            print("[search] 审查员式检索无结果，回退到旧版多角度检索")
    except Exception as e:
        print(f"[search] 审查员式检索失败: {e}，回退到旧版检索")

    # 回退：旧版多角度检索
    strategies = analyze_voc_to_strategies(req.voc)
    if not strategies:
        kw = _extract_keywords(req.voc)
        patents = search_patents_with_fallback(kw, num=req.num, prefer_us=True)
        return {
            "keywords": kw,
            "strategies": [],
            "examiner_plan": None,
            "total": len(patents),
            "patents": [p.to_dict() for p in patents],
            "warning": "" if patents else "VOC 分析失败且未找到专利，请稍后重试",
            "search_mode": "strategies_fallback",
        }

    patents = search_by_strategies(strategies, num_per_angle=8, total=req.num)
    if not patents:
        fallback_query = strategies[0].get("query", "")
        if fallback_query:
            patents = search_patents_with_fallback(fallback_query, num=req.num, prefer_us=True)

    return {
        "keywords": " | ".join(s["query"] for s in strategies),
        "strategies": strategies,
        "examiner_plan": None,
        "total": len(patents),
        "patents": [p.to_dict() for p in patents],
        "warning": "" if patents else "Google Patents 暂时不可用（可能限流），请等待 1-2 分钟后重试",
        "search_mode": "strategies_fallback",
    }
```

- [ ] **Step 8: 验证语法**

Run: `python -m py_compile webapp/backend/main.py`
Expected: 无输出（编译成功）

- [ ] **Step 9: 验证新端点注册**

Run:
```
cd webapp/backend && python -c "
from dotenv import load_dotenv; load_dotenv()
from main import app
routes = [(r.path, list(r.methods)) for r in app.routes if hasattr(r, 'path')]
for path, methods in sorted(routes):
    if 'examiner' in path or 'legacy' in path:
        print(f'{path}: {methods}')
print('---')
assert any('examiner/plan' in p for p, _ in routes), 'Missing /api/examiner/plan'
assert any('examiner/search/stream' in p for p, _ in routes), 'Missing /api/examiner/search/stream'
assert any('search-legacy' in p for p, _ in routes), 'Missing /api/search-legacy'
print('OK: All new endpoints registered')
"
```
Expected: prints 3 new endpoints + `OK: All new endpoints registered`

---

## 阶段二：前端类型定义

### Task 6: 更新 `types.ts` — 新类型定义

**Files:**
- Modify: `webapp/frontend/src/types.ts`

- [ ] **Step 1: 更新 `Patent` 接口 — 新增可选字段**

在 `Patent` 接口（第1-11行）中，在 `country: string` 之后添加：

```typescript
export interface Patent {
  patent_number: string
  title: string
  assignee: string
  snippet: string
  publication_date: string
  source: string
  url: string
  country: string
  detail_text?: string
  // 新增：审查员式检索字段
  score?: number
  score_breakdown?: ScoreBreakdown
  match_reasons?: string[]
  relevance_label?: string
  search_query?: string
  citations?: string[]
  cited_by?: string[]
  claims?: string[]
  abstract?: string
  legal_status?: string
  family_members?: string[]
}
```

- [ ] **Step 2: 新增 `ScoreBreakdown` 接口**

在 `Patent` 接口之后添加：

```typescript
export interface ScoreBreakdown {
  class_match: number
  feature_coverage: number
  keyword_position: number
  assignee_weight: number
  citation_importance: number
  time_relevance: number
  family_size: number
  claims_match: number
  domain_match: number
  priority_bonus: number
  total: number
}
```

- [ ] **Step 3: 新增审查员检索相关类型**

在 `SearchResponse` 接口之后添加：

```typescript
export interface ExaminerSearchPlan {
  necessary_features: ExaminerFeature[]
  additional_features: ExaminerFeature[]
  ipc_cpc_classes: PatentClass[]
  synonym_matrix: SynonymGroup[]
  key_assignees: AssigneeInfo[]
  search_queries: SearchQueryInfo[]
  iterative_strategy: string
}

export interface ExaminerFeature {
  id: string
  chinese: string
  english_terms: string[]
  category: string
  is_necessary: boolean
}

export interface PatentClass {
  code: string
  system: string
  description: string
  confidence: number
  is_core: boolean
}

export interface SynonymGroup {
  concept: string
  terms: string[]
}

export interface AssigneeInfo {
  name: string
  country: string
  reason: string
}

export interface SearchQueryInfo {
  query_id: string
  priority: number
  category: string
  angle: string
  query: string
  purpose: string
  rationale: string
}

export type SearchEvent =
  | { type: 'plan_ready'; plan: ExaminerSearchPlan; total_queries: number; target_count: number }
  | { type: 'query_start'; query_id: string; priority: number; category: string; angle: string; query_string: string }
  | { type: 'query_end'; query_id: string; hits_raw: number; hits_new: number; cumulative_unique: number }
  | { type: 'patent_found'; patent: Patent; score: number; match_reasons: string[]; rank: number }
  | { type: 'citation_start'; source_patent: string; direction: 'backward' | 'forward' }
  | { type: 'citation_found'; source_patent: string; patent: Patent; score: number }
  | { type: 'step_complete'; step: string; message: string }
  | { type: 'done'; total_found: number; high_relevance: number; selected_default: string[]; patents: Patent[]; search_log: any[]; plan: ExaminerSearchPlan }
  | { type: 'warning'; message: string }
  | { type: 'error'; message: string }
```

- [ ] **Step 4: 更新 `SearchResponse` — 新增 `examiner_plan` 字段**

```typescript
export interface SearchResponse {
  keywords: string
  strategies: SearchStrategy[]
  total: number
  patents: Patent[]
  warning?: string
  examiner_plan?: ExaminerSearchPlan | null
  search_mode?: string
}
```

- [ ] **Step 5: 验证 TypeScript 编译**

Run: `cd webapp/frontend && npx tsc --noEmit`
Expected: 无错误（或仅已存在的旧错误）

---

## 阶段三：前端组件（可并行开发）

### Task 7: 新建 `SearchProgressStep.tsx` — SSE进度展示组件

**Files:**
- Create: `webapp/frontend/src/components/SearchProgressStep.tsx`

- [ ] **Step 1: 创建 `SearchProgressStep.tsx`**

```tsx
import { useState, useEffect, useRef } from 'react'
import type { Lang } from '../i18n'
import type { Patent, SearchEvent, ExaminerSearchPlan } from '../types'

interface Props {
  lang: Lang
  voc: string
  onComplete: (patents: Patent[], plan: ExaminerSearchPlan) => void
  onBack: () => void
}

export default function SearchProgressStep({ lang, voc, onComplete, onBack }: Props) {
  const [events, setEvents] = useState<SearchEvent[]>([])
  const [patents, setPatents] = useState<Patent[]>([])
  const [stepText, setStepText] = useState<string[]>([])
  const [status, setStatus] = useState<'running' | 'done' | 'error'>('running')
  const [errorMsg, setErrorMsg] = useState('')
  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    abortRef.current = controller

    async function run() {
      try {
        const resp = await fetch('/api/examiner/search/stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ voc, num: 30, enable_citation_expansion: true }),
          signal: controller.signal,
        })

        if (!resp.ok) throw new Error(`HTTP ${resp.status}`)

        const reader = resp.body?.getReader()
        if (!reader) throw new Error('No response body')

        const decoder = new TextDecoder()
        let buffer = ''

        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          const lines = buffer.split('\n')
          buffer = lines.pop() || ''

          for (const line of lines) {
            if (line.startsWith('data: ')) {
              try {
                const event: SearchEvent = JSON.parse(line.slice(6))
                setEvents(prev => [...prev, event])

                switch (event.type) {
                  case 'plan_ready':
                    setStepText(prev => [...prev, `检索计划生成完成 (${event.total_queries} 个检索式)`])
                    break
                  case 'query_start':
                    setStepText(prev => [...prev, `[P${event.priority}] ${event.angle}: ${event.query_string.slice(0, 60)}`])
                    break
                  case 'query_end':
                    setStepText(prev => [...prev, `  → 命中 ${event.hits_raw} 篇 (新增 ${event.hits_new} 篇)`])
                    break
                  case 'patent_found':
                    setPatents(prev => {
                      const exists = prev.find(p => p.patent_number === event.patent.patent_number)
                      if (exists) return prev
                      return [...prev, event.patent]
                    })
                    break
                  case 'done':
                    setStatus('done')
                    setPatents(event.patents || [])
                    setTimeout(() => onComplete(event.patents || [], event.plan), 500)
                    return
                  case 'error':
                    setStatus('error')
                    setErrorMsg(event.message)
                    return
                }
              } catch {
                // skip parse errors
              }
            }
          }
        }
      } catch (e: any) {
        if (e.name !== 'AbortError') {
          setStatus('error')
          setErrorMsg(e.message || 'Search failed')
        }
      }
    }

    run()
    return () => controller.abort()
  }, [voc])

  const highScore = patents.filter(p => (p.score || 0) >= 35).length
  const midScore = patents.filter(p => (p.score || 0) >= 25 && (p.score || 0) < 35).length

  return (
    <div className="step-container">
      <div className="step-hero">
        <h1 className="hero-title">
          {status === 'running' ? '正在执行专利审查员式检索...' :
           status === 'error' ? '检索出错' : '检索完成'}
        </h1>
        <p className="hero-sub">
          {status === 'running' ? 'AI 正在按审查员7步法拆解技术特征、确定分类号、扩展同义词、执行多轮检索' :
           status === 'done' ? `共找到 ${patents.length} 篇相关专利` :
           errorMsg}
        </p>
      </div>

      {/* 进度统计 */}
      {patents.length > 0 && (
        <div className="search-stats-bar">
          <span className="stat-badge stat-total">总计 {patents.length} 篇</span>
          <span className="stat-badge stat-high">高相关 {highScore} 篇</span>
          <span className="stat-badge stat-mid">相关 {midScore} 篇</span>
        </div>
      )}

      {/* 左侧步骤日志 + 右侧实时专利 */}
      <div className="search-progress-layout">
        <div className="search-log-panel">
          <h3>检索步骤日志</h3>
          <div className="search-log-list">
            {stepText.map((text, i) => (
              <div key={i} className="search-log-line">{text}</div>
            ))}
            {status === 'running' && <div className="search-log-line search-log-pending">检索中...</div>}
          </div>
        </div>

        <div className="search-live-patents">
          <h3>实时发现的专利 ({patents.length})</h3>
          <div className="patent-list">
            {patents.slice(0, 10).map((p, i) => (
              <div key={p.patent_number + i} className="patent-card patent-card-mini">
                <div className="patent-header">
                  <span className="patent-num">{p.patent_number}</span>
                  <span className={`patent-score-badge ${(p.score || 0) >= 35 ? 'score-high' : (p.score || 0) >= 25 ? 'score-mid' : 'score-low'}`}>
                    {p.score || 0}分
                  </span>
                </div>
                <h3 className="patent-title">{p.title || '(无标题)'}</h3>
                <p className="patent-assignee">{p.assignee || '(未标注)'}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {status === 'running' && (
        <div className="search-progress-actions">
          <button className="ghost-btn" onClick={onBack} type="button">← 返回修改 VOC</button>
        </div>
      )}
    </div>
  )
}
```

- [ ] **Step 2: 验证 TypeScript 编译**

Run: `cd webapp/frontend && npx tsc --noEmit`
Expected: 无新增错误

---

### Task 8: 新建 `PatentDetailDrawer.tsx` — 专利详情抽屉

**Files:**
- Create: `webapp/frontend/src/components/PatentDetailDrawer.tsx`

- [ ] **Step 1: 创建 `PatentDetailDrawer.tsx`**

```tsx
import { useState } from 'react'
import type { Patent, ScoreBreakdown } from '../types'

interface Props {
  patent: Patent | null
  onClose: () => void
}

export default function PatentDetailDrawer({ patent, onClose }: Props) {
  const [activeTab, setActiveTab] = useState<'info' | 'claims' | 'citations' | 'score'>('info')

  if (!patent) return null

  const score = patent.score || 0
  const breakdown: ScoreBreakdown | undefined = patent.score_breakdown

  return (
    <div className="drawer-overlay" onClick={onClose}>
      <div className="drawer-panel" onClick={e => e.stopPropagation()}>
        <div className="drawer-header">
          <h2 className="drawer-title">{patent.title || '专利详情'}</h2>
          <button className="drawer-close" onClick={onClose}>✕</button>
        </div>

        <div className="drawer-meta">
          <span className="patent-num">{patent.patent_number}</span>
          <span className="patent-country">{patent.country}</span>
          <span className="patent-date">{patent.publication_date}</span>
          <span className="patent-assignee">{patent.assignee}</span>
          {patent.url && (
            <a href={patent.url} target="_blank" rel="noopener noreferrer" className="patent-link">
              查看原文 ↗
            </a>
          )}
        </div>

        {/* 相关度评分 */}
        <div className="drawer-score-section">
          <div className="drawer-score-main">
            <span className={`drawer-score-value ${score >= 35 ? 'score-high' : score >= 25 ? 'score-mid' : 'score-low'}`}>
              {score}/50
            </span>
            <span className="drawer-score-label">
              {score >= 35 ? '核心相关' : score >= 25 ? '相关' : score >= 15 ? '背景参考' : '低相关'}
            </span>
          </div>
          {breakdown && (
            <div className="drawer-score-bars">
              {[
                { label: '分类号匹配', value: breakdown.class_match, max: 10 },
                { label: '技术特征覆盖', value: breakdown.feature_coverage, max: 10 },
                { label: '关键词位置', value: breakdown.keyword_position, max: 5 },
                { label: '申请人权重', value: breakdown.assignee_weight, max: 5 },
                { label: '引用影响力', value: breakdown.citation_importance, max: 5 },
                { label: '时间相关性', value: breakdown.time_relevance, max: 5 },
                { label: '同族规模', value: breakdown.family_size, max: 3 },
                { label: '权利要求对应', value: breakdown.claims_match, max: 4 },
                { label: '领域匹配', value: breakdown.domain_match, max: 2 },
                { label: '检索式加权', value: breakdown.priority_bonus, max: 1 },
              ].map(item => (
                <div key={item.label} className="score-bar-row">
                  <span className="score-bar-label">{item.label}</span>
                  <div className="score-bar-track">
                    <div className="score-bar-fill" style={{ width: `${(item.value / item.max) * 100}%` }} />
                  </div>
                  <span className="score-bar-value">{item.value}/{item.max}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 匹配原因 */}
        {patent.match_reasons && patent.match_reasons.length > 0 && (
          <div className="drawer-match-reasons">
            <h4>匹配原因</h4>
            <ul>
              {patent.match_reasons.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Tabs */}
        <div className="drawer-tabs">
          {(['info', 'claims', 'citations', 'score'] as const).map(tab => (
            <button
              key={tab}
              className={`drawer-tab ${activeTab === tab ? 'active' : ''}`}
              onClick={() => setActiveTab(tab)}
            >
              {tab === 'info' ? '摘要' : tab === 'claims' ? '权利要求' : tab === 'citations' ? '引用' : '评分'}
            </button>
          ))}
        </div>

        <div className="drawer-tab-content">
          {activeTab === 'info' && (
            <div className="drawer-abstract">
              {patent.abstract || patent.snippet || '(无摘要)'}
            </div>
          )}
          {activeTab === 'claims' && (
            <div className="drawer-claims">
              {patent.claims && patent.claims.length > 0
                ? patent.claims.map((c, i) => <p key={i} className="claim-item">{i + 1}. {c}</p>)
                : '(权利要求未抓取，点击"查看原文"获取)'}
            </div>
          )}
          {activeTab === 'citations' && (
            <div className="drawer-citations">
              <h4>引用专利 ({patent.citations?.length || 0})</h4>
              {patent.citations?.length ? patent.citations.map((c, i) => <div key={i}>{c}</div>) : '(无引用数据)'}
              <h4>被引专利 ({patent.cited_by?.length || 0})</h4>
              {patent.cited_by?.length ? patent.cited_by.map((c, i) => <div key={i}>{c}</div>) : '(无被引数据)'}
            </div>
          )}
          {activeTab === 'score' && breakdown && (
            <div className="drawer-score-detail">
              <pre>{JSON.stringify(breakdown, null, 2)}</pre>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
```

- [ ] **Step 2: 验证 TypeScript 编译**

Run: `cd webapp/frontend && npx tsc --noEmit`
Expected: 无新增错误

---

### Task 9: 简化 `InputStep.tsx` — 默认审查员检索，备份旧版入口

**Files:**
- Modify: `webapp/frontend/src/components/InputStep.tsx`

- [ ] **Step 1: 导入新组件**

在 `InputStep.tsx` 顶部导入区域（第2-5行）添加：

```tsx
import SearchProgressStep from './SearchProgressStep'
```

- [ ] **Step 2: 新增 `searchProgress` 阶段**

在 `phase` 状态（第161行）的类型定义中，添加 `'searchprogress'`：

```tsx
const [phase, setPhase] = useState<'input' | 'scout' | 'deepsearch' | 'clarify' | 'enriched' | 'explore' | 'keywords' | 'searchprogress'>('input')
```

- [ ] **Step 3: 新增快捷检索处理函数**

在 `handleSearch` 函数之后、`useEffect` 之前添加：

```tsx
  // 一键审查员式检索（默认路径）
  async function handleQuickSearch() {
    if (!voc.trim()) {
      setError('请输入 VOC')
      return
    }
    setPhase('searchprogress')
  }

  // 经典检索（备份按钮）
  function handleClassicSearch() {
    setPhase('keywords')
    setTimeout(() => handleAnalyze(), 0)
  }
```

- [ ] **Step 4: 修改输入阶段按钮布局**

在 `phase === 'input'` 的按钮区域（第629-658行），替换 `input-phase-buttons` div 为：

```tsx
      {phase === 'input' && (
        <div className="input-phase-buttons" style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
          <button
            className="primary-btn primary-btn-large"
            onClick={handleQuickSearch}
            disabled={!voc.trim()}
            type="button"
          >
            🔍 审查员式检索（推荐）
          </button>
          <button
            className="ghost-btn"
            onClick={handleClassicSearch}
            disabled={!voc.trim()}
            type="button"
          >
            ⚙️ 经典检索（手动设置关键词）
          </button>
          <button
            className="ghost-btn"
            onClick={() => setPhase('scout')}
            disabled={!voc.trim()}
            type="button"
          >
            AI Scout: 浏览技术全景
          </button>
          <button
            className="ghost-btn"
            onClick={handleClarify}
            disabled={clarifying || analyzing || !voc.trim()}
            type="button"
          >
            {clarifying ? 'AI 分析中...' : 'AI 澄清 VOC'}
          </button>
        </div>
      )}
```

- [ ] **Step 5: 在组件渲染区添加 `searchprogress` 阶段**

在 JSX 返回中，在 `phase === 'deepsearch'` 块之前添加：

```tsx
      {/* 审查员式检索进度 */}
      {phase === 'searchprogress' && (
        <SearchProgressStep
          lang={lang}
          voc={voc}
          onComplete={(patents, plan) => {
            onSearched(patents, patents.slice(0, 8), [])
          }}
          onBack={() => setPhase('input')}
        />
      )}
```

- [ ] **Step 6: 验证 TypeScript 编译**

Run: `cd webapp/frontend && npx tsc --noEmit`
Expected: 无新增错误

---

### Task 10: 增强 `PatentsStep.tsx` — 评分筛选/详情展开

**Files:**
- Modify: `webapp/frontend/src/components/PatentsStep.tsx`

- [ ] **Step 1: 导入 PatentDetailDrawer**

在 `PatentsStep.tsx` 顶部（第1-3行）添加：

```tsx
import { useState } from 'react'
import PatentDetailDrawer from './PatentDetailDrawer'
```

- [ ] **Step 2: 添加筛选和排序状态**

在组件函数开头（第26行后）添加：

```tsx
  const [filterMode, setFilterMode] = useState<'all' | 'high' | 'selected'>('all')
  const [sortMode, setSortMode] = useState<'score' | 'date' | 'assignee'>('score')
  const [detailPatent, setDetailPatent] = useState<Patent | null>(null)

  // 筛选
  let filtered = patents
  if (filterMode === 'high') {
    filtered = patents.filter(p => (p.score || 0) >= 35)
  } else if (filterMode === 'selected') {
    filtered = patents.filter(p => selectedSet.has(p.patent_number))
  }

  // 排序
  if (sortMode === 'score') {
    filtered = [...filtered].sort((a, b) => (b.score || 0) - (a.score || 0))
  } else if (sortMode === 'date') {
    filtered = [...filtered].sort((a, b) => (b.publication_date || '').localeCompare(a.publication_date || ''))
  } else if (sortMode === 'assignee') {
    filtered = [...filtered].sort((a, b) => (a.assignee || '').localeCompare(b.assignee || ''))
  }
```

- [ ] **Step 3: 在专利列表上方添加筛选/排序工具栏**

在 `patent-actions-top` div 之后、`patent-list` 之前添加：

```tsx
      {/* 评分统计 + 筛选/排序 */}
      {patents.some(p => p.score !== undefined) && (
        <div className="patent-toolbar">
          <div className="patent-stats">
            <span className="stat-badge stat-total">共 {patents.length} 篇</span>
            <span className="stat-badge stat-high">高相关 {patents.filter(p => (p.score || 0) >= 35).length} 篇</span>
            <span className="stat-badge stat-mid">相关 {patents.filter(p => (p.score || 0) >= 25 && (p.score || 0) < 35).length} 篇</span>
          </div>
          <div className="patent-filters">
            <select value={filterMode} onChange={e => setFilterMode(e.target.value as any)} className="filter-select">
              <option value="all">全部专利</option>
              <option value="high">仅高相关 (≥35分)</option>
              <option value="selected">仅已选中</option>
            </select>
            <select value={sortMode} onChange={e => setSortMode(e.target.value as any)} className="filter-select">
              <option value="score">按相关度排序</option>
              <option value="date">按日期排序</option>
              <option value="assignee">按申请人排序</option>
            </select>
          </div>
        </div>
      )}
```

- [ ] **Step 4: 增强专利卡片 — 添加评分和匹配原因**

在现有专利卡片中（第137-170行），在 `patent-body` 内部、`patent-snippet` 之前添加：

```tsx
                {/* 评分和匹配原因 */}
                {p.score !== undefined && (
                  <div className="patent-score-row">
                    <span className={`patent-score-badge ${(p.score || 0) >= 35 ? 'score-high' : (p.score || 0) >= 25 ? 'score-mid' : 'score-low'}`}>
                      {p.score}/50 {p.relevance_label || ''}
                    </span>
                  </div>
                )}
                {p.match_reasons && p.match_reasons.length > 0 && (
                  <div className="patent-match-reasons">
                    {p.match_reasons.slice(0, 3).map((r, i) => (
                      <span key={i} className="match-reason-tag">{r}</span>
                    ))}
                  </div>
                )}
```

- [ ] **Step 5: 在专利卡片上添加点击查看详情**

在专利链接后面添加详情按钮：

```tsx
                {p.url && (
                  <a
                    href={p.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="patent-link"
                    onClick={(e) => e.stopPropagation()}
                  >
                    查看原文 ↗
                  </a>
                )}
                <button
                  className="patent-detail-btn"
                  onClick={(e) => { e.stopPropagation(); setDetailPatent(p) }}
                  type="button"
                >
                  查看详情
                </button>
```

- [ ] **Step 6: 在组件末尾添加 PatentDetailDrawer**

在 `</div>` 闭合标签前（第188行）添加：

```tsx
      {detailPatent && (
        <PatentDetailDrawer
          patent={detailPatent}
          onClose={() => setDetailPatent(null)}
        />
      )}
```

- [ ] **Step 7: 验证 TypeScript 编译**

Run: `cd webapp/frontend && npx tsc --noEmit`
Expected: 无新增错误

---

### Task 11: 修改 `App.tsx` — 调整状态传递

**Files:**
- Modify: `webapp/frontend/src/App.tsx`

- [ ] **Step 1: 确认 `App.tsx` 无需修改**

检查 `App.tsx` 中的 `onSearched` 回调签名（第47-53行）：
```tsx
onSearched={(all, selected, strats) => {
  setPatents(all)
  setSelectedPatents(selected)
  setStrategies(strats)
  ...
}}
```

`SearchProgressStep` 的 `onComplete` 回调签名是 `(patents: Patent[], plan: ExaminerSearchPlan) => void`，但 `onSearched` 期望 `(all: Patent[], selected: Patent[], strategies: SearchStrategy[]) => void`。

修改 `InputStep.tsx` 中 `SearchProgressStep` 的 `onComplete` 回调：

```tsx
onComplete={(patents, _plan) => {
  onSearched(patents, patents.slice(0, 8), [])
}}
```

`App.tsx` 本身不需要修改（`strategies` 参数传空数组即可）。

---

## 阶段四：前端样式

### Task 12: 添加新组件样式到 `styles.css`

**Files:**
- Modify: `webapp/frontend/src/styles.css`

- [ ] **Step 1: 追加样式**

在 `styles.css` 文件末尾追加：

```css
/* ================================================================
   审查员式检索进度页
   ================================================================ */
.search-stats-bar {
  display: flex;
  gap: 0.75rem;
  margin-bottom: 1rem;
  flex-wrap: wrap;
}
.stat-badge {
  padding: 0.25rem 0.75rem;
  border-radius: 999px;
  font-size: 0.85rem;
  font-weight: 600;
}
.stat-total { background: #e8e8e8; color: #333; }
.stat-high { background: #d4edda; color: #155724; }
.stat-mid { background: #fff3cd; color: #856404; }

.search-progress-layout {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 1.5rem;
  margin-bottom: 1.5rem;
}
.search-log-panel {
  background: #f8f9fa;
  border-radius: 8px;
  padding: 1rem;
  max-height: 500px;
  overflow-y: auto;
}
.search-log-panel h3 {
  margin: 0 0 0.75rem;
  font-size: 0.9rem;
  color: #666;
}
.search-log-line {
  font-size: 0.8rem;
  color: #555;
  padding: 0.15rem 0;
  border-bottom: 1px solid #eee;
  word-break: break-all;
}
.search-log-pending {
  color: #007bff;
  font-style: italic;
}
.search-live-patents {
  max-height: 500px;
  overflow-y: auto;
}
.search-live-patents h3 {
  margin: 0 0 0.75rem;
  font-size: 0.9rem;
  color: #666;
}

/* 专利评分 */
.patent-score-row {
  margin: 0.25rem 0;
}
.patent-score-badge {
  display: inline-block;
  padding: 0.15rem 0.5rem;
  border-radius: 4px;
  font-size: 0.75rem;
  font-weight: 700;
}
.score-high { background: #d4edda; color: #155724; }
.score-mid { background: #fff3cd; color: #856404; }
.score-low { background: #f8d7da; color: #721c24; }

.patent-match-reasons {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem;
  margin: 0.25rem 0;
}
.match-reason-tag {
  display: inline-block;
  padding: 0.1rem 0.4rem;
  background: #e3f2fd;
  color: #1565c0;
  border-radius: 3px;
  font-size: 0.7rem;
}

.patent-detail-btn {
  background: none;
  border: 1px solid #ddd;
  border-radius: 4px;
  padding: 0.2rem 0.5rem;
  font-size: 0.75rem;
  cursor: pointer;
  margin-left: 0.5rem;
}
.patent-detail-btn:hover {
  background: #f0f0f0;
}

/* 筛选工具栏 */
.patent-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.75rem;
  margin-bottom: 1rem;
  padding: 0.75rem;
  background: #f8f9fa;
  border-radius: 8px;
}
.patent-stats {
  display: flex;
  gap: 0.5rem;
  flex-wrap: wrap;
}
.patent-filters {
  display: flex;
  gap: 0.5rem;
}
.filter-select {
  padding: 0.3rem 0.5rem;
  border: 1px solid #ddd;
  border-radius: 4px;
  font-size: 0.8rem;
  background: white;
}

/* 检索按钮 */
.primary-btn-large {
  font-size: 1.1rem;
  padding: 0.75rem 2rem;
}

/* 抽屉 */
.drawer-overlay {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  background: rgba(0,0,0,0.4);
  z-index: 1000;
  display: flex;
  justify-content: flex-end;
}
.drawer-panel {
  width: 520px;
  max-width: 90vw;
  background: white;
  height: 100%;
  overflow-y: auto;
  padding: 1.5rem;
  box-shadow: -4px 0 20px rgba(0,0,0,0.15);
}
.drawer-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  margin-bottom: 1rem;
}
.drawer-title {
  margin: 0;
  font-size: 1.1rem;
  flex: 1;
}
.drawer-close {
  background: none;
  border: none;
  font-size: 1.3rem;
  cursor: pointer;
  padding: 0.25rem;
}
.drawer-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin-bottom: 1rem;
  font-size: 0.8rem;
}
.drawer-score-section {
  background: #f8f9fa;
  border-radius: 8px;
  padding: 1rem;
  margin-bottom: 1rem;
}
.drawer-score-main {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  margin-bottom: 0.75rem;
}
.drawer-score-value {
  font-size: 2rem;
  font-weight: 800;
}
.drawer-score-label {
  font-size: 1rem;
  color: #666;
}
.score-bar-row {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin: 0.2rem 0;
}
.score-bar-label {
  width: 100px;
  font-size: 0.75rem;
  color: #666;
  text-align: right;
}
.score-bar-track {
  flex: 1;
  height: 6px;
  background: #ddd;
  border-radius: 3px;
  overflow: hidden;
}
.score-bar-fill {
  height: 100%;
  background: #4caf50;
  border-radius: 3px;
  transition: width 0.3s;
}
.score-bar-value {
  font-size: 0.7rem;
  color: #999;
  width: 35px;
}
.drawer-match-reasons {
  margin-bottom: 1rem;
}
.drawer-match-reasons h4 {
  margin: 0 0 0.5rem;
  font-size: 0.9rem;
}
.drawer-match-reasons ul {
  margin: 0;
  padding-left: 1.2rem;
  font-size: 0.8rem;
}
.drawer-tabs {
  display: flex;
  gap: 0;
  border-bottom: 2px solid #eee;
  margin-bottom: 1rem;
}
.drawer-tab {
  padding: 0.5rem 1rem;
  background: none;
  border: none;
  border-bottom: 2px solid transparent;
  margin-bottom: -2px;
  cursor: pointer;
  font-size: 0.85rem;
  color: #666;
}
.drawer-tab.active {
  color: #007bff;
  border-bottom-color: #007bff;
}
.drawer-tab-content {
  font-size: 0.85rem;
  line-height: 1.6;
}
.claim-item {
  margin: 0.3rem 0;
  padding: 0.3rem 0;
  border-bottom: 1px solid #f0f0f0;
}
```

---

## 阶段五：验证

### Task 13: 端到端验证

**Files:**
- No new files

- [ ] **Step 1: 验证后端启动无错误**

Run:
```
cd webapp/backend && python -c "
from dotenv import load_dotenv; load_dotenv()
from main import app
print('OK: Backend imports successfully')
print(f'Routes: {len(app.routes)}')
"
```
Expected: `OK: Backend imports successfully`

- [ ] **Step 2: 验证前端编译**

Run: `cd webapp/frontend && npx tsc --noEmit`
Expected: 无新增错误

- [ ] **Step 3: 验证前端构建**

Run: `cd webapp/frontend && npm run build`
Expected: 构建成功

- [ ] **Step 4: 清理 `voc_analyzer.py` 中旧的 examiner 相关代码（如果存在）**

Check if `voc_analyzer.py` has `analyze_voc_to_examiner_plan` and `_get_fallback_plan` — these are now in `examiner_planner.py`. Remove duplicates from `voc_analyzer.py` if they exist (keep the file clean).

---

## 文件清单总结

| 文件 | 操作 | 说明 |
|------|------|------|
| `webapp/backend/patent_scoring.py` | **新建** | 10维度评分系统 |
| `webapp/backend/examiner_planner.py` | **新建** | 审查员检索计划生成 |
| `webapp/backend/examiner_search_engine.py` | **新建** | SSE流式检索引擎 |
| `webapp/backend/patent_search.py` | **修改** | 删除LLM回退，增强算子 |
| `webapp/backend/main.py` | **修改** | 新增3个端点，修改默认端点 |
| `webapp/frontend/src/types.ts` | **修改** | 新增类型定义 |
| `webapp/frontend/src/components/SearchProgressStep.tsx` | **新建** | SSE进度展示 |
| `webapp/frontend/src/components/PatentDetailDrawer.tsx` | **新建** | 专利详情抽屉 |
| `webapp/frontend/src/components/InputStep.tsx` | **修改** | 简化入口，默认审查员检索 |
| `webapp/frontend/src/components/PatentsStep.tsx` | **修改** | 评分筛选/详情展开 |
| `webapp/frontend/src/styles.css` | **修改** | 新增样式 |