"""专利搜索缓存模块 — 文件级缓存，MD5 键控 + 按源 TTL"""
import hashlib
import json
import time
from pathlib import Path

CACHE_DIR = Path(__file__).parent / "patent_cache"

# 默认 TTL（小时）
TTL = {
    "google_patents": 168,      # 7 天
    "patentsview": 168,         # 7 天
    "epo_ops": 168,             # 7 天
    "wipo": 168,                # 7 天
    "google_scholar": 24,       # 1 天（学术更新较快）
    "patent_detail": 87600,     # ~10 年，相当于永久（专利文本不会变）
}


def _ensure_dir():
    CACHE_DIR.mkdir(parents=True, exist_ok=True)


def cache_key(params: dict) -> str:
    """生成确定性 MD5 缓存键

    Args:
        params: 包含搜索参数的 dict（如 {"query": "acrylic PSA", "num": 50}）

    Returns:
        32 字符的 MD5 hex 字符串
    """
    raw = json.dumps(params, sort_keys=True, ensure_ascii=False)
    return hashlib.md5(raw.encode()).hexdigest()


def _path(key: str, source: str) -> Path:
    return CACHE_DIR / f"{source}_{key}.json"


def get(params: dict, source: str) -> dict | None:
    """读取缓存，过期或不存在返回 None"""
    key = cache_key(params)
    p = _path(key, source)
    if not p.exists():
        return None
    ttl_hours = TTL.get(source, 168)
    age = time.time() - p.stat().st_mtime
    if age > ttl_hours * 3600:
        p.unlink(missing_ok=True)
        return None
    return json.loads(p.read_text(encoding="utf-8"))


def set(params: dict, source: str, data) -> None:
    """写入缓存（原子写入：先写 .tmp 再 rename）"""
    _ensure_dir()
    key = cache_key(params)
    p = _path(key, source)
    tmp = p.with_suffix(".tmp")
    tmp.write_text(
        json.dumps(data, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    tmp.rename(p)


def delete(source: str | None = None, pattern: str | None = None) -> int:
    """清除缓存文件

    Args:
        source: 只清除指定源的缓存（如 "google_patents"）
        pattern: 只清除文件名包含此字符串的缓存

    Returns:
        删除的文件数量
    """
    _ensure_dir()
    count = 0
    for f in sorted(CACHE_DIR.iterdir()):
        if f.suffix != ".json":
            continue
        if source is not None and not f.name.startswith(f"{source}_"):
            continue
        if pattern is not None and pattern not in f.name:
            continue
        f.unlink()
        count += 1
    return count
