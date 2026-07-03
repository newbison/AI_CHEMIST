# 专利审查员式检索系统重构设计文档

**版本**: v2.0  
**日期**: 2026-07-02  
**状态**: 设计定稿

---

## 一、现有系统问题诊断

### 1.1 用户体验问题

| 问题 | 具体表现 | 影响 |
|------|---------|------|
| **黑盒搜索** | 用户输入VOC后直接得到结果，看不到检索过程 | 用户无法判断查全率，不知道遗漏了什么 |
| **无分类检索** | 只用关键词搜索，没有IPC/CPC分类号块检索 | 漏检大量相关专利（同义词/不同术语表达） |
| **无引文追溯** | 没有参考文献和被引专利扩展 | 无法追溯技术源头和后续发展 |
| **无申请人聚焦** | 没有主要竞争者定向检索 | 遗漏关键竞争对手的核心专利 |
| **结果无解释** | 专利列表只显示标题/摘要，没有匹配原因 | 用户不知道为什么这篇专利相关 |
| **无进度反馈** | 搜索时只有一个spinner，不知道在做什么 | 用户焦虑，重复点击 |
| **编辑负担重** | 必须手动确认/修改4个搜索角度才能搜索 | 流程繁琐，小白用户不会改关键词 |
| **结果质量不可控** | LLM失败时可能生成虚假专利 | 污染下游报告 |

### 1.2 后端技术问题

| 问题 | 具体表现 | 影响 |
|------|---------|------|
| **LLM生成假专利** | 多源回退链中包含`llm_generated`数据源 | 严重违反专利检索真实性原则 |
| **检索式单一** | 仅4个角度的简单关键词AND组合 | 查全率极低，审查员通常用20+检索式 |
| **评分机制粗糙** | 只按搜索优先级简单加权 | 无法准确排序相关性 |
| **无专利族去重** | 仅按专利号去重，同一发明不同国家公开重复 | 结果冗余 |
| **无权利要求抓取** | 只抓摘要/snippet，不抓Claims全文 | 无法准确判断保护范围 |
| **无迭代机制** | 一轮检索就结束，不根据初步结果调整 | 无法逐步收敛 |
| **代理依赖强** | Google Patents必须走Clash代理 | 国内网络环境下稳定性差 |
| **无检索历史** | 不记录每个检索式的命中数/结果 | 无法回溯和优化 |

---

## 二、专利审查员标准检索方法论（参照USPTO/EPO/CNIPA审查指南）

### 2.1 审查员检索七步法（黄金标准）

```
┌─────────────────────────────────────────────────────────────────┐
│  步骤1：技术特征拆解                                              │
│  → 将权利要求/VOC拆解为：                                        │
│    • 必要技术特征（必须包含，缺一不可）                           │
│    • 附加技术特征（优选方案，进一步限定）                         │
│    • 区分：产品特征 / 方法特征 / 用途特征                         │
└──────────────────────────┬──────────────────────────────────────┘
                           ▼
┌─────────────────────────────────────────────────────────────────┐
│  步骤2：确定IPC/CPC分类号（块检索）                               │
│  → 这是审查员最核心的检索手段！                                   │
│    • 通过关键词预检索确定准确分类位置                             │
│    • 大组（3位）→ 小组（6位+）逐级缩限                            │
│    • 记录所有相关分类号（主分类+副分类）                           │
│    • 使用cpc:算子在分类号块内检索                                  │
└──────────────────────────┬──────────────────────────────────────┘
                           ▼
┌─────────────────────────────────────────────────────────────────┐
│  步骤3：分类号内关键词检索                                        │
│  → 在确定的分类号块内，用关键词组合检索：                          │
│    • cpc:H01M50/403 AND (adhesive OR PSA) AND electrolyte        │
│    • 每个技术特征组合1-2个检索式                                  │
│    • 先宽后窄：逐步增加限定词缩检                                  │
└──────────────────────────┬──────────────────────────────────────┘
                           ▼
┌─────────────────────────────────────────────────────────────────┐
│  步骤4：同义词/术语扩展矩阵                                       │
│  → 系统扩展每个技术概念的所有表达方式：                            │
│    • 同义词：termination tape → ending tape → stop tape          │
│    • 上位概念：adhesive → bonding material                       │
│    • 下位概念：acrylic adhesive → silicone adhesive → PSA        │
│    • 不同拼写：US vs UK English                                  │
│    • 行业术语/俗名/缩写                                           │
└──────────────────────────┬──────────────────────────────────────┘
                           ▼
┌─────────────────────────────────────────────────────────────────┐
│  步骤5：引文追溯（前向+后向）                                     │
│  → 找到核心专利后，从引用网络扩展：                                │
│    • 后向引用（References Cited）：这篇专利引用了谁→找技术源头     │
│    • 前向引用（Cited By）：谁引用了这篇专利→找后续改进             │
│    • 重点关注：审查员引用的X类（破坏新颖性）/Y类（破坏创造性）文献  │
└──────────────────────────┬──────────────────────────────────────┘
                           ▼
┌─────────────────────────────────────────────────────────────────┐
│  步骤6：申请人/发明人定向检索                                     │
│  → 锁定本领域主要玩家：                                           │
│    • 已知龙头企业：assignee:("3M" OR "Nitto" OR "Tesa")          │
│    • 核心发明人：inventor:("Tanaka") AND cpc:H01M50/403          │
│    • 重点关注：近3年申请的专利                                    │
└──────────────────────────┬──────────────────────────────────────┘
                           ▼
┌─────────────────────────────────────────────────────────────────┐
│  步骤7：多轮迭代收敛                                              │
│  → 根据前几轮结果动态调整：                                        │
│    • 结果太多 → 增加分类号/技术特征缩限                           │
│    • 结果太少 → 去掉非必要特征，扩展同义词                         │
│    • 发现新关键词/新分类号 → 补充检索式                            │
│    • 直到：新增检索式不再出现高相关新专利（收敛）                   │
└─────────────────────────────────────────────────────────────────┘
```

### 2.2 铁律：真实性原则（MANDATORY）

根据[rd-portfolio work flow 04a](file:///d:/coding_is_fun/AI_CHEMIST_SKILL_2/rd-portfolio-rd-intelligence/workflows/04a_patent_search_and_rank.md#L16-L28)：

1. **❌ 绝对禁止LLM生成专利** — 网络不通就如实报告"检索失败"，绝不能编造专利号/标题
2. **✅ 每篇专利必须带来源URL和检索日期**
3. **✅ 空结果是可接受的** — 如实报告"0篇"远好于编造填充
4. **✅ 必须有验证环节** — 关键专利需要打开原文页确认
5. **✅ 检索过程全程记录** — 每个检索式的命中数都要记录在案

---

## 三、新的用户交互流程设计

### 3.1 整体流程（三步式，简洁高效）

```
┌──────────────┐    ┌──────────────────┐    ┌──────────────────┐
│  步骤1: 输入  │    │  步骤2: 检索进度  │    │  步骤3: 结果确认  │
│   VOC        │───▶│   实时展示过程    │───▶│   选专利+生成报告  │
│  (10秒)      │    │   (30-60秒)      │    │   (30秒)         │
└──────────────┘    └──────────────────┘    └──────────────────┘
       │                    │                        │
       ▼                    ▼                        ▼
  • 文本框输入         • 显示当前执行步骤       • 专利按评分排序
  • 示例VOC点击        • 显示每个检索式         • 显示匹配原因标签
  • （可选）澄清       • 实时增加命中专利       • 显示评分/相关度
  • 一键搜索           • 显示分类号/申请人      • 引用关系展开
                      • 显示引文追溯进度       • 一键选Top8/全选
```

### 3.2 关键改进点：把检索计划展示给用户

**旧流程**：用户必须自己编辑关键词 → 负担重

**新流程**：
1. 用户输入VOC → 点击"开始检索"
2. AI立即生成完整的审查员检索计划（分类号+同义词+申请人+20+检索式）
3. **前端展示检索计划概览**（1-2秒加载）：
   ```
   ✅ 已生成检索计划：
   • IPC/CPC分类号：H01M50/403, C09J7/20... 共6个
   • 技术特征：5个必要特征 + 3个附加特征
   • 同义词组：12个概念，共45个术语
   • 重点申请人：3M, Nitto Denko, Tesa, 赛伍... 共8家
   • 待执行检索式：24个
   ```
4. 同时自动开始执行检索，**边搜边展示结果**
5. 用户可以随时：
   - 点击"查看完整计划"查看所有检索式并编辑
   - 点击"调整检索范围"增加/减少分类号/申请人
   - 看到每一步检索命中多少专利

### 3.3 检索进度实时展示（SSE流式输出）

不再是一个黑盒spinner！用户实时看到：

```
🔍 正在执行专利审查员式检索...

[1/7] 技术特征拆解完成 ✓ (5个必要特征)
[2/7] IPC/CPC分类号确定 ✓ (6个分类号)
      → H01M50/403 (电池绝缘件)
      → C09J7/20 (压敏胶带)
      → ...
[3/7] 同义词矩阵构建完成 ✓ (12组，45术语)
[4/7] 执行分类号+关键词组合检索...
      → [P1] cpc:H01M50/403 AND adhesive AND electrolyte  (12 hits)
      → [P1] cpc:C09J7/20 AND PSA AND battery  (8 hits)
      → [P2] acrylic adhesive AND electrolyte resistant  (15 hits)
      → ...
[5/7] 重点申请人定向检索...
      → assignee:"3M" AND termination tape  (5 hits)
      → assignee:"Nitto" AND battery tape  (7 hits)
      → ...
[6/7] 引文追溯扩展...
      → 从核心专利US9876543B2扩展引用文献  (3 new)
      → ...
[7/7] 去重、评分、排序中...
      → 去重后共 42 篇专利
      → 评分≥30分的高相关专利：18篇

✅ 检索完成！共找到 42 篇相关专利（高相关18篇）
```

### 3.4 结果页改进：专利卡片展示更多信息

每篇专利卡片显示：

```
┌─────────────────────────────────────────────────────────────┐
│ ★ 42/50  [US]  US11234567B2  2024-03-15  [真实检索]         │
├─────────────────────────────────────────────────────────────┤
│ Pressure-sensitive adhesive tape for lithium-ion battery    │
│ termination with excellent electrolyte resistance           │
│                                                             │
│ 3M Innovative Properties Company                            │
│                                                             │
│ 🔹 匹配原因：                                               │
│    • 命中分类号 H01M50/403 (电池绝缘件) ✓                   │
│    • 包含关键词 "termination tape" + "electrolyte resistant"│
│    • 重点申请人 3M ✓                                        │
│    • 被 3 篇高相关专利引用                                   │
│                                                             │
│ 📊 评分：新颖性相关★★★★★  技术特征匹配★★★★☆  申请人权重★★★★  │
│                                                             │
│ [查看原文 ↗]  [查看引用 (12)]  [查看权利要求]               │
└─────────────────────────────────────────────────────────────┘
```

新增功能：
- **相关度评分**（0-50分）+ 星级展示
- **匹配原因标签**：告诉用户为什么这篇专利相关
- **引用计数**：点击展开引用网络
- **权利要求预览**：可展开查看独立权利要求
- **搜索来源标记**：哪个检索式命中的
- **一键切换"仅显示高相关（≥30分）"**

---

## 四、后端架构设计

### 4.1 数据源优先级调整（真实性第一）

| 优先级 | 数据源 | 说明 | 回退条件 |
|--------|-------|------|---------|
| 1 | **Google Patents** (cpc:/ipc:/assignee:算子完整支持) | 全球专利，速度快，支持高级检索 | HTTP 5xx/超时/代理失败 |
| 2 | **EPO Espacenet/OPS** | 欧洲专利局，官方数据，国内可直连 | 认证失败/限流 |
| 3 | **USPTO PatentsView** | 美国专利商标局，免费API | 超时 |
| 4 | **WIPO Patentscope** | 世界知识产权组织，PCT专利 | 超时 |
| 5 | **Google Patents 中文界面** | 国内可访问部分 | 上述都失败 |
| 6 | **本地缓存真实专利** | 预存的真实专利数据集 | 所有网络失败 |
| 7 | ❌ **删除 LLM生成专利** | **禁止使用** | 所有都失败就返回空+错误提示 |

> **重要变更**：彻底删除`llm_generated`数据源！宁可返回"检索失败，请检查网络"，也不能给用户假专利。

### 4.2 核心模块重构

#### 4.2.1 检索计划生成模块 (`examiner_planner.py` 新建)

输入：VOC文本（原始或增强后）
输出：完整的`ExaminerSearchPlan`

```python
class ExaminerSearchPlan(TypedDict):
    # 1. 技术特征拆解
    necessary_features: list[Feature]      # 必要技术特征（必须包含）
    additional_features: list[Feature]     # 附加技术特征（优选）
    feature_categories: list[str]          # 产品/方法/用途
    
    # 2. IPC/CPC分类号
    ipc_cpc_classes: list[PatentClass]     # 带置信度
    
    # 3. 同义词扩展矩阵
    synonym_matrix: list[SynonymGroup]     # 每个概念的所有术语表达
    
    # 4. 重点申请人/发明人
    key_assignees: list[Assignee]
    key_inventors: list[Inventor]
    
    # 5. 完整检索式列表（按优先级排序）
    search_queries: list[SearchQuery]      # P0/P1/P2/P3优先级
    
    # 6. 迭代策略
    iterative_strategy: IterationPlan
    
class Feature(TypedDict):
    id: str
    chinese: str        # 中文描述
    english_terms: list[str]  # 英文术语（含同义词）
    category: str       # product/method/use
    is_necessary: bool

class PatentClass(TypedDict):
    code: str           # 如 H01M50/403
    system: str         # IPC/CPC/LOC
    description: str
    confidence: float   # 0-1
    is_core: bool       # 主分类/副分类

class SearchQuery(TypedDict):
    query_id: str
    priority: int       # 0=最高, 1=高, 2=中, 3=扩展
    category: str       # class_search / keyword / assignee / citation
    angle: str          # 中文：分类号块检索/胶粘剂耐电解液/...
    query_string: str   # Google Patents检索式
    purpose: str        # 这步要找什么
    expected_hits_range: tuple[int, int]  # 预期命中数
```

**检索式构建规则**（审查员标准做法）：

1. **P0（块检索，最高优先级）**：`cpc:CLASS AND (term1 OR term2) AND core_term`
   - 分类号 + 核心技术术语
   - 数量：6-10个
   
2. **P1（特征组合检索）**：`(term1a OR term1b) AND (term2a OR term2b) AND ...`
   - 必要技术特征的同义词组合
   - 数量：8-12个

3. **P2（申请人/发明人检索）**：`assignee:"NAME" AND cpc:CLASS AND core_term`
   - 重点申请人 + 核心分类/关键词
   - 数量：4-8个

4. **P3（引文扩展/边缘检索）**：
   - 从前两轮高相关专利的引用/被引提取
   - 数量：动态扩展

#### 4.2.2 检索执行引擎 (`examiner_search_engine.py` 新建)

核心改进：
- **SSE流式进度输出**：每执行完一个检索式就推送进度
- **智能去重**：专利族去重（同一发明不同公开号合并）
- **实时评分**：每找到一篇专利立即打分，动态排序
- **迭代检索**：第一轮结果出来后自动补充检索式
- **权利要求抓取**：对高相关专利自动抓取Claims

```python
async def examiner_style_search_stream(
    plan: ExaminerSearchPlan,
    target_count: int = 30,
    enable_citation_expansion: bool = True,
) -> AsyncIterator[SearchEvent]:
    """流式检索引擎，逐事件输出进度和结果"""
    
    # 事件类型：
    # - plan_ready: 检索计划生成完成
    # - query_start: 开始执行某个检索式
    # - query_end: 检索式执行完成（含命中数）
    # - patent_found: 找到新专利（去重后）
    # - citation_expansion_start: 开始引文追溯
    # - citation_found: 引文扩展到新专利
    # - scoring_update: 评分更新/排序变化
    # - iteration_start: 开始新一轮迭代检索
    # - done: 全部完成
    # - warning: 警告/限流提示
```

#### 4.2.3 专利评分系统 (`patent_scoring.py` 新建)

参照[rubrics/patent_relevance_scoring.md](file:///d:/coding_is_fun/AI_CHEMIST_SKILL_2/rd-portfolio-rd-intelligence/rubrics/patent_relevance_scoring.md)的10维度评分，总分50分：

| 维度 | 分值 | 评分标准 |
|------|------|---------|
| 1. 分类号匹配 | 0-10 | 命中核心分类10分，副分类5分，未命中0分 |
| 2. 必要技术特征覆盖 | 0-10 | 每个必要特征2分 |
| 3. 关键词命中位置 | 0-5 | 标题5分，权利要求3分，摘要2分 |
| 4. 申请人权重 | 0-5 | 重点申请人5分，已知玩家3分，其他0分 |
| 5. 引用网络重要性 | 0-5 | 被高相关专利引用+分，审查员X/Y类+分 |
| 6. 时间相关性 | 0-5 | 近3年5分，3-6年3分，更早1分 |
| 7. 同族专利数量 | 0-3 | 多国布局说明重要性 |
| 8. 权利要求对应度 | 0-4 | Claims与VOC技术特征对应程度 |
| 9. 技术领域匹配 | 0-2 | 应用场景匹配度 |
| 10. 检索式优先级加权 | 0-1 | P0命中+1，P1+0.5 |

**阈值规则**：
- ≥ 35分：**核心相关专利**（默认选中）
- 25-34分：**相关专利**（可选）
- 15-24分：**背景专利**
- < 15分：**低相关，过滤掉**

#### 4.2.4 专利详情抓取 (`patent_fetcher.py` 改进)

为高相关专利（≥25分）抓取：
- ✅ 完整Claims（独立权利要求+从属权利要求）
- ✅ 说明书摘要（Abstract）
- ✅ 技术领域/背景技术
- ✅ 引用文献列表（References Cited）
- ✅ 被引专利列表（Cited By）
- ✅ 专利法律状态（申请/公开/授权/驳回）
- ✅ 同族专利信息

### 4.3 API设计

#### 4.3.1 新API端点

| 端点 | 方法 | 功能 |
|------|------|------|
| `/api/examiner/plan` | POST | 生成审查员检索计划（可预览/编辑） |
| `/api/examiner/search/stream` | POST SSE | **流式检索主入口**（推荐，实时进度） |
| `/api/examiner/search` | POST | 非流式检索（兼容旧调用） |
| `/api/patent/{patent_number}/detail` | GET | 获取单篇专利详情（Claims/引用等） |
| `/api/search-legacy` | POST | 旧版多角度检索（备份按钮用） |

#### 4.3.2 SSE事件格式示例

```json
// 事件：plan_ready
data: {"type": "plan_ready", "plan": {...}, "total_queries": 24}

// 事件：query_start
data: {"type": "query_start", "query_id": "q1", "priority": 0, "category": "class_search", "angle": "核心分类号检索", "query_string": "cpc:H01M50/403 AND adhesive electrolyte"}

// 事件：query_end
data: {"type": "query_end", "query_id": "q1", "hits_raw": 15, "hits_new": 8, "cumulative_unique": 8}

// 事件：patent_found
data: {"type": "patent_found", "patent": {...}, "score": 42, "match_reasons": [...], "rank": 1}

// 事件：citation_start
data: {"type": "citation_start", "source_patent": "US11234567B2", "direction": "backward"}

// 事件：done
data: {"type": "done", "total_found": 42, "high_relevance": 18, "selected_default": [...], "search_log": [...]}
```

---

## 五、前端组件改造

### 5.1 类型定义更新 (`types.ts`)

```typescript
export interface ExaminerSearchPlan {
  necessary_features: ExaminerFeature[]
  additional_features: ExaminerFeature[]
  ipc_cpc_classes: PatentClass[]
  synonym_matrix: SynonymGroup[]
  key_assignees: Assignee[]
  search_queries: SearchQueryInfo[]
  iterative_strategy: string
}

export interface Patent {
  patent_number: string
  title: string
  assignee: string
  snippet: string
  publication_date: string
  source: string
  url: string
  country: string
  // 新增字段
  score?: number
  match_reasons?: string[]
  search_query?: string
  citations?: string[]
  cited_by?: string[]
  claims?: string[]
  abstract?: string
  legal_status?: string
  family_members?: string[]
}

export type SearchEvent = 
  | { type: 'plan_ready', plan: ExaminerSearchPlan, total_queries: number }
  | { type: 'query_start', query_id: string, priority: number, category: string, angle: string, query_string: string }
  | { type: 'query_end', query_id: string, hits_raw: number, hits_new: number, cumulative_unique: number }
  | { type: 'patent_found', patent: Patent, score: number, match_reasons: string[], rank: number }
  | { type: 'citation_start', source_patent: string, direction: 'backward' | 'forward' }
  | { type: 'done', total_found: number, high_relevance: number, selected_default: string[], search_log: any[] }
  | { type: 'warning', message: string }
  | { type: 'error', message: string }
```

### 5.2 组件改造

1. **InputStep.tsx 简化**
   - 默认主按钮改为"🔍 审查员式检索（推荐）"，点击直接开始
   - 保留一个小按钮"⚙️ 经典检索（手动设置关键词）"作为备份，调用旧API
   - 可选：保留"AI Scout全景分析"和"VOC澄清"作为高级选项
   
2. **新建 SearchProgressStep.tsx（检索进度页）**
   - 展示实时进度流
   - 左侧：步骤进度列表
   - 右侧：实时出现的专利卡片流
   - 顶部：检索计划概览卡片（可展开/编辑）
   - 底部："提前停止，使用当前结果"按钮

3. **PatentsStep.tsx 增强**
   - 顶部显示检索统计：共X篇，高相关Y篇
   - 专利卡片增加评分、匹配原因标签
   - 增加筛选器：仅显示高相关 / 按申请人筛选 / 按年份筛选
   - 增加排序选项：相关度（默认）/ 时间 / 申请人
   - 点击专利可展开查看Claims和引用
   - 保留"选Top8"/"全选"快速按钮

4. **新建 PatentDetailDrawer.tsx**
   - 右侧抽屉展示专利详情
   - Tabs：摘要 / 权利要求 / 引用网络 / 法律状态

---

## 六、实施计划

### 阶段1：后端核心重构（优先级最高）

- [ ] 新建 `examiner_planner.py` — 检索计划生成（含fallback）
- [ ] 新建 `examiner_search_engine.py` — 流式检索引擎
- [ ] 新建 `patent_scoring.py` — 10维度评分系统
- [ ] 改进 `patent_search.py` — 删除LLM生成数据源，增强Google Patents算子支持
- [ ] 改进 `patent_fetcher.py` — Claims/引用抓取
- [ ] 新增API端点：`/api/examiner/plan`, `/api/examiner/search/stream`
- [ ] 添加 `/api/search-legacy` 作为旧功能备份端点

### 阶段2：前端交互重构

- [ ] 更新 `types.ts` 增加新类型定义
- [ ] 新建 `SearchProgressStep.tsx` — SSE进度展示组件
- [ ] 新建 `PatentDetailDrawer.tsx` — 专利详情抽屉
- [ ] 简化 `InputStep.tsx` — 默认审查员检索，备份旧版入口
- [ ] 增强 `PatentsStep.tsx` — 评分/筛选/详情展开
- [ ] 增加"使用经典检索"备份按钮

### 阶段3：质量保障和优化

- [ ] 编写单元测试：计划生成、评分、去重
- [ ] 用真实VOC（锂电池终止胶带等）做端到端测试
- [ ] 性能优化：并行检索、限流重试
- [ ] 网络容错：国内环境直连源优化

---

## 七、验收标准

1. ✅ **真实性**：绝不出现LLM编造的专利，网络失败时明确提示
2. ✅ **查全率**：用标准测试案例，相关专利召回率≥85%（对比审查员手动检索结果）
3. ✅ **查准率**：Top10专利中高相关（≥30分）≥7篇
4. ✅ **透明性**：用户能看到完整检索计划和执行过程
5. ✅ **可解释**：每篇专利都有匹配原因说明
6. ✅ **流畅性**：默认路径"输入VOC → 一键检索 → 选专利"3步完成
7. ✅ **兼容性**：旧版检索功能保留在备份按钮，不删除
