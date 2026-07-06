"""FastAPI 后端 — R&D 智能报告生成器。

路由：
  GET  /api/health              — 健康检查
  POST /api/search              — 专利检索（三级回退）
  POST /api/generate            — 报告生成（SSE 流式）

生产模式：
  - 前端由本后端在 /app 路由挂载静态文件（需先 npm run build）
  - 所有 /api/* 请求由 FastAPI 处理，其他请求返回 index.html
"""
from __future__ import annotations

import json
import os
import re
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, UploadFile, File, Form
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

# 加载 .env（优先项目根目录，再本地目录）
load_dotenv(Path(__file__).resolve().parents[2] / ".env")
load_dotenv()

from patent_search import (  # noqa: E402
    Patent,
    fetch_patent_detail,
    search_patents_with_fallback,
    search_by_strategies,
)
from prompt_builder import build_system_prompt, build_user_prompt  # noqa: E402
from llm_client import stream_report  # noqa: E402
from doc_analyzer import (  # noqa: E402
    analyze_document,
    extract_text_from_docx,
    extract_text_from_pdf,
)
from docx_export import markdown_to_docx  # noqa: E402
from pptx_export import markdown_to_pptx, markdown_to_pptx_via_pptxgenjs  # noqa: E402
from voc_analyzer import (  # noqa: E402
    analyze_voc_to_strategies,
    clarify_voc,
    enrich_voc,
    generate_voc_ideas,
)
# (examiner/scout/deep_search modules removed — simplified)

app = FastAPI(title="R&D Intelligence Report Generator", version="1.0.0")

# CORS — 生产环境下同源部署无需 CORS；开发时需要 Vite 跨域
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.environ.get("CORS_ORIGINS", "http://localhost:5173,http://localhost:3000,http://127.0.0.1:5173").split(","),
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# 数据模型
# ---------------------------------------------------------------------------

class SearchRequest(BaseModel):
    voc: str
    keywords: str | None = None  # 可选自定义关键词，否则从 VOC 提取
    num: int = 20
    # 用户确认后的搜索策略（来自 /api/analyze-voc 的结果，可被用户修改）
    strategies: list[dict] | None = None


class AnalyzeVocRequest(BaseModel):
    voc: str
    num_angles: int = 4


class ClarifyVocRequest(BaseModel):
    voc: str
    num_questions: int = 4


class EnrichVocRequest(BaseModel):
    original_voc: str
    questions: list[dict]
    answers: dict[str, str]


class ExploreVocRequest(BaseModel):
    product: str
    context: str = ""
    direction: str = ""  # "next-gen" | "cost-down" | "adjacent" | ""
    num_ideas: int = 10


class GenerateRequest(BaseModel):
    voc: str
    patents: list[dict]  # 用户确认的入选专利列表
    fetch_details: bool = True  # 是否抓取每篇专利详情
    doc_analysis: str | None = None  # 用户上传文档的分析结果
    language: str = "en"  # "en" or "zh"


class ExportDocxRequest(BaseModel):
    report: str  # Markdown 格式的报告文本
    filename: str | None = None
    title: str | None = None
    language: str = "en"


class ExportPptxRequest(BaseModel):
    report: str  # Markdown 格式的报告文本
    filename: str | None = None
    title: str | None = None
    language: str = "en"


# ---------------------------------------------------------------------------
# 路由
# ---------------------------------------------------------------------------

@app.get("/api/health")
def health() -> dict:
    return {
        "status": "ok",
        "deepseek_key_set": bool(os.environ.get("DEEPSEEK_API_KEY")),
    }


@app.post("/api/analyze-voc")
def analyze_voc(req: AnalyzeVocRequest) -> dict:
    """只做 VOC 分析，返回多角度搜索策略，不执行检索。

    供前端"先生成关键词 → 用户修改/确认 → 再检索"的两阶段流程使用。
    """
    strategies = analyze_voc_to_strategies(req.voc, num_angles=req.num_angles)
    if not strategies:
        # LLM 分析失败，回退到粗暴提取
        kw = _extract_keywords(req.voc)
        return {
            "strategies": [],
            "fallback_keywords": kw,
            "warning": "VOC 分析失败，已回退到关键词提取，可直接使用或手动修改",
        }
    return {
        "strategies": strategies,
        "fallback_keywords": "",
        "warning": "",
    }


@app.post("/api/clarify-voc")
def clarify_voc_endpoint(req: ClarifyVocRequest) -> dict:
    """分析 VOC，生成澄清选择题供用户作答。

    返回 3-5 道单选题，帮助用户明确 VOC 中的信息缺口和矛盾。
    """
    result = clarify_voc(req.voc, num_questions=req.num_questions)
    if not result["questions"]:
        return {
            "questions": [],
            "analysis": "",
            "warning": "VOC 澄清问题生成失败，可直接生成检索关键词",
        }
    return {
        "questions": result["questions"],
        "analysis": result["analysis"],
        "warning": "",
    }


@app.post("/api/upload-doc")
async def upload_doc(
    file: UploadFile = File(...),
    doc_name: str = Form(""),
) -> dict:
    """接收用户上传的 PDF/Word 文件，提取文本并调用 LLM 生成技术分析。

    请求：multipart/form-data
        - file: 文件（二进制）
        - doc_name: 文件名（可选）

    响应：{analysis, doc_name, text_preview}
    """
    from fastapi.responses import JSONResponse

    if not doc_name:
        doc_name = file.filename or "未知文件"

    # 检查文件类型
    ALLOWED_TYPES = {
        "application/pdf": "pdf",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
    }
    content_type = file.content_type or ""
    file_ext = ALLOWED_TYPES.get(content_type)

    # 尝试从文件名判断类型
    if not file_ext and file.filename:
        ext = file.filename.lower().split(".")[-1]
        if ext in ("pdf", "docx"):
            file_ext = ext

    if not file_ext:
        raise HTTPException(
            status_code=400,
            detail="不支持的文件格式，仅支持 PDF 和 Word (.docx)",
        )

    # 读取文件内容
    file_bytes = await file.read()

    # 检查文件大小（10MB）
    MAX_SIZE = 10 * 1024 * 1024
    if len(file_bytes) > MAX_SIZE:
        raise HTTPException(
            status_code=413,
            detail="文件超过 10MB 限制",
        )

    # 提取文本
    try:
        if file_ext == "pdf":
            text = extract_text_from_pdf(file_bytes)
        else:
            text = extract_text_from_docx(file_bytes)
    except ValueError as e:
        return JSONResponse(
            status_code=422,
            content={"error": str(e), "doc_name": doc_name, "text_preview": ""},
        )

    # 文本预览（取前500字符）
    text_preview = text[:500] + ("..." if len(text) > 500 else "")

    # 调用 LLM 分析
    analysis = analyze_document(text, doc_name)

    return {
        "analysis": analysis,
        "doc_name": doc_name,
        "text_preview": text_preview,
    }


@app.post("/api/enrich-voc")
def enrich_voc_endpoint(req: EnrichVocRequest) -> dict:
    """根据用户对澄清问题的答案，生成增强版 VOC。

    把原始 VOC 和用户答案合并，生成结构化的增强版 VOC。
    """
    result = enrich_voc(req.original_voc, req.questions, req.answers)
    return {
        "enriched_voc": result["enriched_voc"],
        "changes": result["changes"],
    }


@app.post("/api/explore-voc")
def explore_voc(req: ExploreVocRequest) -> dict:
    """Generate VOC ideas from product category + industry context."""
    ideas = generate_voc_ideas(
        req.product,
        context=req.context,
        direction=req.direction,
        num_ideas=req.num_ideas,
    )
    if not ideas:
        return {
            "ideas": [],
            "warning": (
                "AI failed to generate ideas. Please try a more specific "
                "product category, or enter your own VOC."
            ),
        }
    return {
        "ideas": [{"voc": i["voc"], "why": i["why"]} for i in ideas],
        "warning": "",
    }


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
            "total": len(patents),
            "patents": [p.to_dict() for p in patents],
            "warning": "" if patents else "未找到专利，Google Patents 可能限流，请稍后重试",
            "search_mode": "keyword",
        }

    # 默认：VOC 驱动的多角度发现
    print("[search] 默认使用专利分析流水线")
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
        }

    patents = search_by_strategies(strategies, num_per_angle=8, total=req.num)
    if not patents:
        fallback_query = strategies[0].get("query", "")
        if fallback_query:
            patents = search_patents_with_fallback(fallback_query, num=req.num, prefer_us=True)

    warning = ""
    if not patents:
        warning = "Google Patents 暂时不可用（可能限流），请等待 1-2 分钟后重试"

    return {
        "keywords": " | ".join(s["query"] for s in strategies),
        "strategies": strategies,
    }


def _extract_keywords(voc: str) -> str:
    """从 VOC 粗提取检索关键词。"""
    text = voc.strip()[:200]
    text = text.replace("\n", " ").replace("，", " ").replace("。", " ")
    return text


# ---------------------------------------------------------------------------

