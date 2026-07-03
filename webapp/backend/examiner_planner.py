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


def _parse_json_with_fallback(text: str) -> dict | None:
    """从LLM响应中提取JSON，失败返回None。

    尝试多种策略提取，包括处理截断JSON。
    """
    if not text or not text.strip():
        return None

    # 策略1: 尝试直接解析
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        pass

    # 策略2: 手动剥离 markdown 代码围栏
    cleaned = text.strip()
    if cleaned.startswith("```"):
        first_newline = cleaned.find("\n")
        if first_newline != -1:
            cleaned = cleaned[first_newline + 1:]
    if cleaned.rstrip().endswith("```"):
        cleaned = cleaned.rstrip()[:-3].strip()

    # 策略3: 解析清理后的文本
    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        pass

    # 策略4: 用大括号计数找到最外层 JSON 对象
    start = cleaned.find("{")
    if start == -1:
        return None

    depth = 0
    in_string = False
    escape = False
    for i in range(start, len(cleaned)):
        ch = cleaned[i]
        if escape:
            escape = False
            continue
        if ch == "\\" and in_string:
            escape = True
            continue
        if ch == '"' and not escape:
            in_string = not in_string
            continue
        if in_string:
            continue
        if ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                try:
                    return json.loads(cleaned[start:i + 1])
                except json.JSONDecodeError:
                    return None

    # 策略5: JSON被截断 — 尝试自动补全缺失的括号/引号
    if depth > 0:
        truncated = _try_fix_truncated_json(cleaned[start:], depth)
        if truncated:
            try:
                return json.loads(truncated)
            except json.JSONDecodeError:
                pass

    return None


def _try_fix_truncated_json(text: str, open_braces: int) -> str | None:
    """尝试修复被截断的JSON：补充缺失的括号和引号。"""
    try:
        # 去掉末尾不完整的行
        fixed = text.rstrip()

        # 如果末尾是不完整的字符串（没有闭合引号），去掉它
        if not fixed.endswith('"'):
            last_quote = fixed.rfind('"')
            last_newline = fixed.rfind('\n')
            if last_quote > last_newline and last_quote > 0:
                # 找到最后一个完整的引号，截断到此
                fixed = fixed[:last_quote + 1]
            else:
                # 找不到，截断到最后一个逗号
                last_comma = fixed.rfind(',')
                if last_comma > 0:
                    fixed = fixed[:last_comma]

        # 补充缺失的括号
        open_brackets = fixed.count("[") - fixed.count("]")
        fixed += "]" * max(0, open_brackets)
        fixed += "}" * open_braces

        return fixed
    except Exception:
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
# 检索式自动生成（基于 LLM 生成的结构化数据）
# ---------------------------------------------------------------------------

def _generate_search_queries(data: dict) -> list[SearchQuery]:
    """根据LLM生成的特征/分类号/同义词/申请人，自动生成检索式。

    生成规则（审查员标准）：
    - P0 块检索：分类号 + 核心技术术语
    - P1 特征组合：必要特征的同义词组合
    - P2 申请人定向：申请人 + 核心分类/关键词
    - P3 扩展检索：宽泛关键词
    """
    queries: list[SearchQuery] = []
    qid = 1

    classes = data.get("ipc_cpc_classes", [])
    features = data.get("necessary_features", [])
    assignees = data.get("key_assignees", [])
    synonyms = data.get("synonym_matrix", [])

    # 收集核心术语
    core_terms: list[str] = []
    for f in features[:5]:
        eng = f.get("english_terms") or f.get("terms_en") or []
        for t in eng[:2]:
            if t and len(t) > 3:
                core_terms.append(t)
    if not core_terms:
        for g in synonyms[:3]:
            for t in g.get("terms", [])[:2]:
                if t and len(t) > 3:
                    core_terms.append(t)
    if not core_terms:
        core_terms = ["adhesive"]

    core_terms = list(dict.fromkeys(core_terms))[:6]

    # P0: 分类号块检索（3-4个）
    # 兼容字典和字符串格式
    def _parse_class(cls):
        if isinstance(cls, dict):
            return cls.get("code", ""), cls.get("is_core", False), cls.get("description", "")
        if isinstance(cls, str):
            m = re.match(r'([A-Z]\d{2}[A-Z]?\s*\d+[A-Z]?/\d+)(.*)', cls)
            if m:
                code = m.group(1).replace(' ', '')
                rest = m.group(2).strip()
                return code, '核心' in rest, rest.replace('(核心)', '').replace('(副)', '').strip()
        return "", False, ""

    core_classes = []
    other_classes = []
    for cls in classes:
        code, is_core, desc = _parse_class(cls)
        if not code:
            continue
        if is_core:
            core_classes.append((code, desc))
        else:
            other_classes.append((code, desc))

    all_classes = core_classes[:2] + other_classes[:2]
    for code, desc in all_classes[:4]:
        term_or = " OR ".join(core_terms[:3])
        # 使用引号包裹分类号作为关键词搜索（cpc: 算子可能在 xhr/query 端点不支持）
        query = f'"{code}" AND ({term_or})'
        queries.append(SearchQuery(
            query_id=f"q{qid}", priority=0, category="class_search",
            angle=f"分类号检索: {desc or code}",
            query=query,
            purpose=f"在{desc or code}分类下检索核心技术",
            rationale="块检索，查全率最高",
        ))
        qid += 1

    # P1: 特征组合检索（4-6个）
    feature_pairs = []
    for i, f1 in enumerate(features[:4]):
        t1 = (f1.get("english_terms") or f1.get("terms_en") or [])[:2]
        for j, f2 in enumerate(features[:4]):
            if j <= i:
                continue
            t2 = (f2.get("english_terms") or f2.get("terms_en") or [])[:2]
            if t1 and t2:
                feature_pairs.append((t1, t2, f1.get("chinese") or f1.get("feature", ""), f2.get("chinese") or f2.get("feature", "")))
    for t1, t2, c1, c2 in feature_pairs[:6]:
        or1 = " OR ".join(t1)
        or2 = " OR ".join(t2)
        query = f"({or1}) AND ({or2})"
        queries.append(SearchQuery(
            query_id=f"q{qid}", priority=1, category="keyword",
            angle=f"特征组合: {c1} × {c2}",
            query=query,
            purpose=f"组合检索{c1}和{c2}",
            rationale="必要技术特征组合，查准率优先",
        ))
        qid += 1

    # 如果没有特征对，用核心术语生成简单检索式
    if not feature_pairs:
        for i, term in enumerate(core_terms[:4]):
            queries.append(SearchQuery(
                query_id=f"q{qid}", priority=1, category="keyword",
                angle=f"关键词检索: {term}",
                query=term,
                purpose=f"搜索{term}相关专利",
                rationale="核心术语检索",
            ))
            qid += 1

    # P2: 申请人定向检索（3-5个）
    core_class_code = core_classes[0][0] if core_classes else ""
    for a in assignees[:5]:
        if isinstance(a, str):
            name = a
        elif isinstance(a, dict):
            name = a.get("name", "")
        else:
            continue
        if not name:
            continue
        # 申请人名中有空格需要加引号
        if " " in name:
            name = f'"{name}"'
        core_term_or = " OR ".join(core_terms[:2])
        if core_class_code:
            query = f'assignee:{name} AND "{core_class_code}" AND ({core_term_or})'
        else:
            query = f'assignee:{name} AND ({core_term_or})'
        queries.append(SearchQuery(
            query_id=f"q{qid}", priority=2, category="assignee",
            angle=f"申请人检索: {a if isinstance(a, str) else a.get('name', '')}",
            query=query,
            purpose=f"检索{a if isinstance(a, str) else a.get('name', '')}在相关领域的专利",
            rationale="重点申请人定向检索",
        ))
        qid += 1

    # P3: 扩展检索（1-2个）
    # 用前两个核心术语做宽泛搜索
    if len(core_terms) >= 2:
        broad = " OR ".join(core_terms[:4])
        queries.append(SearchQuery(
            query_id=f"q{qid}", priority=3, category="expansion",
            angle="宽泛扩展检索",
            query=broad,
            purpose="宽泛搜索，补充可能遗漏的专利",
            rationale="确保查全率",
        ))
        qid += 1

    return queries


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

    prompt = f"""你是资深专利审查员。请根据以下技术需求(VOC)，生成专利检索计划的核心要素。

⚠️ 重要：你只需要生成 necessary_features, ipc_cpc_classes, synonym_matrix, key_assignees, iterative_strategy。
不需要生成 search_queries 字段（系统会自动生成检索式）。

VOC:
{voc}

返回JSON格式（不要额外文字，严格按以下结构）：
{{
  "necessary_features": [
    {{"id": "f1", "chinese": "中文特征", "english_terms": ["term1", "term2", "term3"], "category": "product", "is_necessary": true}}
  ],
  "additional_features": [],
  "ipc_cpc_classes": [
    {{"code": "C09J7/38", "system": "CPC", "description": "压敏胶粘剂", "confidence": 0.9, "is_core": true}}
  ],
  "synonym_matrix": [
    {{"concept": "压敏胶", "terms": ["pressure sensitive adhesive", "PSA", "adhesive tape", "tackifier"]}}
  ],
  "key_assignees": [
    {{"name": "Samsung Electronics", "country": "KR", "reason": "折叠屏手机龙头"}}
  ],
  "iterative_strategy": "..."
}}

要求：
1. necessary_features: 拆解5-8个必要技术特征（缺一不可），每个给2-4个英文术语
2. ipc_cpc_classes: 4-8个IPC/CPC分类号，标注核心/副，带置信度
3. synonym_matrix: 5-7个核心技术概念，每个4-6个术语
4. key_assignees: 5-7个主要申请人，说明原因
5. iterative_strategy: 简短策略说明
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

    data = _parse_json_with_fallback(text)
    if not data or not isinstance(data, dict):
        logger.warning(f"[examiner_planner] JSON解析失败: {text[:200]}")
        return _get_fallback_plan(voc)

    # 规范化 features 字段（兼容 LLM 可能返回的不同字段名）
    def _normalize_feature(f: dict, i: int, is_nec: bool) -> Feature:
        eng_terms = f.get("english_terms") or f.get("terms_en") or []
        cn = f.get("chinese") or f.get("feature") or ""
        return Feature(
            id=str(f.get("id", f"f{i}")),
            chinese=str(cn),
            english_terms=[str(t) for t in eng_terms if t],
            category=str(f.get("category", "product")),
            is_necessary=is_nec,
        )

    # 规范化分类号（兼容 LLM 可能返回字符串的情况）
    def _normalize_class(c, i: int) -> PatentClass | None:
        if isinstance(c, str):
            # 解析 "C09J 7/38 (核心)" 格式
            import re as _re
            m = _re.match(r'([A-Z]\d{2}[A-Z]?\s*\d+[A-Z]?/\d+)(.*)', c)
            if m:
                code = m.group(1).replace(' ', '')
                rest = m.group(2).strip()
                is_core = '核心' in rest
                desc = rest.replace('(核心)', '').replace('(副)', '').strip()
                return PatentClass(
                    code=code, system="CPC", description=desc or code,
                    confidence=0.7, is_core=is_core,
                )
            return None
        if not isinstance(c, dict):
            return None
        code = c.get("code", "")
        if not code:
            return None
        return PatentClass(
            code=str(code),
            system=str(c.get("system", "CPC")),
            description=str(c.get("description", "")),
            confidence=float(c.get("confidence", 0.5)),
            is_core=bool(c.get("is_core", False)),
        )

    # 规范化申请人（兼容 LLM 可能返回字符串的情况）
    def _normalize_assignee(a) -> Assignee | None:
        if isinstance(a, str):
            return Assignee(name=a, country="", reason="")
        if not isinstance(a, dict):
            return None
        name = a.get("name", "")
        if not name:
            return None
        return Assignee(
            name=str(name),
            country=str(a.get("country", "")),
            reason=str(a.get("reason", "")),
        )

    plan = ExaminerSearchPlan(
        necessary_features=[
            feat
            for i, f in enumerate(data.get("necessary_features", [])[:10])
            if isinstance(f, dict) and (f.get("english_terms") or f.get("terms_en"))
            for feat in [_normalize_feature(f, i, True)]
        ],
        additional_features=[
            feat
            for i, f in enumerate(data.get("additional_features", [])[:8])
            if isinstance(f, dict) and (f.get("english_terms") or f.get("terms_en"))
            for feat in [_normalize_feature(f, i, False)]
        ],
        ipc_cpc_classes=[
            cls
            for i, c in enumerate(data.get("ipc_cpc_classes", [])[:12])
            for cls in [_normalize_class(c, i)]
            if cls is not None
        ],
        synonym_matrix=[
            SynonymGroup(
                concept=str(g.get("concept", "")),
                terms=[str(t) for t in g.get("terms", [])[:10] if t],
            )
            for g in data.get("synonym_matrix", [])[:15]
            if isinstance(g, dict) and g.get("terms")
        ],
        key_assignees=[
            a
            for a_raw in data.get("key_assignees", [])[:15]
            for a in [_normalize_assignee(a_raw)]
            if a is not None
        ],
        search_queries=_generate_search_queries(data),
        iterative_strategy=str(data.get("iterative_strategy", "")),
    )
    return plan