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
    # 基于检索式类别而非 snippet 文本匹配（分类号不会出现在 snippet 中）
    search_query = patent.get("_search_query", "")
    query_category = patent.get("_query_category", "")
    if query_category == "class_search":
        breakdown.class_match = 10
        reasons.append("通过分类号检索命中（块检索）")
    elif query_category == "assignee":
        breakdown.class_match = 6
        reasons.append("通过申请人+分类号检索命中")
    elif "cpc:" in search_query or "ipc:" in search_query:
        breakdown.class_match = 8
        reasons.append("检索式包含分类号限定")
    else:
        # 回退：检查 snippet 中是否包含分类号
        ipc_cpc_classes = plan.get("ipc_cpc_classes", [])
        for cls in ipc_cpc_classes:
            code = cls.get("code", "")
            if code and code.lower() in snippet:
                if cls.get("is_core", False):
                    breakdown.class_match = min(10, breakdown.class_match + 5)
                    reasons.append(f"命中核心分类号 {code}")
                else:
                    breakdown.class_match = min(10, breakdown.class_match + 2)
                    reasons.append(f"命中副分类号 {code}")
        if breakdown.class_match == 0:
            breakdown.class_match = 2  # 基础分：至少是真实专利
            reasons.append("Google Patents 真实专利")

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
    if query_priority <= 1:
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