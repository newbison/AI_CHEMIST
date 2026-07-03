# Google Patents 防封实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 通过缓存 + 限速 + Playwright 真实浏览器，大幅降低 Google Patents 搜索被 IP 封禁的概率。

**Architecture:** 三个独立模块（cache / rate limiter / Playwright engine）+ 修改 patent_search.py 中 Google 源的调用处，将所有 Google 搜索通过限速器 → Playwright → 缓存 的管道执行。

**Tech Stack:** Python 3.10+, httpx, playwright, hashlib, json, random, time

---

### Task 1: 创建缓存模块 patent_cache.py

**Files:**
- Create: `webapp/backend/patent_cache.py`

- [ ] **Step 1: 实现 patent_cache.py**

```python
"""专利搜索缓存模块 - 文件级缓存，MD5 键控 + TTL"""
import hashlib
import json
import os
import time
from pathlib import Path

CACHE_DIR = Path(__file__).parent / "patent_cache"
TEMP_DIR = CACHE_DIR / "__tmp__"

# 默认 TTL（小时）
TTL = {
    "google_patents": 168,
    "patentsview": 168,
    "epo_ops": 168,
    "wipo": 168,
    "google_scholar": 24,
    "patent_detail": 87600,  # 10年，即永久
}

def _ensure_dir():
    CACHE_DIR.mkdir(parents=True, exist_ok=True)

def cache_key(params: dict) -> str:
    """生成确定性 MD5 缓存键"""
    raw = json.dumps(params, sort_keys=True, ensure_ascii=False)
    return hashlib.md5(raw.encode()).hexdigest()

def _path(key: str, source: str) -> Path:
    return CACHE_DIR / f"{source}_{key}.json"

def get(params: dict, source: str) -> dict | None:
    """读取缓存，过期返回 None"""
    key = cache_key(params)
    p = _path(key, source)
    if not p.exists():
        return None
    ttl = TTL.get(source, 168)
    age = time.time() - p.stat().st_mtime
    if age > ttl * 3600:
        p.unlink(missing_ok=True)
        return None
    return json.loads(p.read_text(encoding="utf-8"))

def set(params: dict, source: str, data) -> None:
    """写入缓存"""
    _ensure_dir()
    key = cache_key(params)
    p = _path(key, source)
    tmp = p.with_suffix(".tmp")
    tmp.write_text(
        json.dumps(data, ensure_ascii=False, indent=2),
        encoding="utf-8"
    )
    tmp.rename(p)

def delete(source: str = None, pattern: str = None) -> int:
    """清除缓存（支持通配符），返回删除数"""
    _ensure_dir()
    count = 0
    for f in CACHE_DIR.iterdir():
        if f.suffix != ".json":
            continue
        if source and not f.name.startswith(f"{source}_"):
            continue
        if pattern and pattern not in f.name:
            continue
        f.unlink()
        count += 1
    return count
```

- [ ] **Step 2: 验证**

```bash
cd d:/coding_is_fun/AI_CHEMIST_SKILL_2
python -c "
from webapp.backend.patent_cache import get, set, delete, cache_key
# 写缓存
set({'q': 'acrylic PSA', 'num': 50}, 'google_patents', {'test': True})
# 读缓存
data = get({'q': 'acrylic PSA', 'num': 50}, 'google_patents')
assert data and data['test'] == True, 'Cache read failed'
# 清除
n = delete(source='google_patents')
assert n > 0, 'Cache delete failed'
print(f'OK: {n} cache files deleted')
"
```
Expected: `OK: N cache files deleted`

---

### Task 2: 创建限速器 patent_rate_limiter.py

**Files:**
- Create: `webapp/backend/patent_rate_limiter.py`

- [ ] **Step 1: 实现 patent_rate_limiter.py**

```python
"""专利搜索限速器 - 随机延迟 + 503 退避 + UA 轮换"""
import random
import time

USER_AGENTS = [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_4) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:127.0) Gecko/20100101 Firefox/127.0",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:126.0) Gecko/20100101 Firefox/126.0",
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36 Edg/125.0.0.0",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 Edg/124.0.0.0",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
    "Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36 OPR/111.0.0.0",
    "Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:126.0) Gecko/20100101 Firefox/126.0",
]

NON_GOOGLE_UA = [
    "WIPO-PatentScope/1.0",
    "EPO-OPS-Client/1.0",
]

class PatentRateLimiter:
    def __init__(self, min_delay: float = 5.0, max_delay: float = 10.0):
        self._last_time: dict[str, float] = {}
        self._min = min_delay
        self._max = max_delay
        self._consecutive_503: dict[str, int] = {}
        self._ua_idx = 0

    def wait(self, source: str = "google_patents"):
        """阻塞直到允许向 source 发送请求"""
        now = time.time()
        last = self._last_time.get(source, 0.0)
        delay = random.uniform(self._min, self._max)

        # 如果有退避，累加
        n_503 = self._consecutive_503.get(source, 0)
        if n_503 > 0:
            backoff = min(30 * (2 ** (n_503 - 1)), 120)
            delay += backoff
            elapsed = now - last
            if elapsed < delay:
                time.sleep(delay - elapsed)
        else:
            elapsed = now - last
            if elapsed < delay:
                time.sleep(delay - elapsed)

        self._last_time[source] = time.time()

    def record_503(self, source: str = "google_patents"):
        """记录 503，触发退避"""
        n = self._consecutive_503.get(source, 0) + 1
        self._consecutive_503[source] = n

    def reset(self, source: str = None):
        """重置退避。source=None 重置全部"""
        if source:
            self._consecutive_503.pop(source, None)
        else:
            self._consecutive_503.clear()

    def get_headers(self, source: str = "google_patents") -> dict:
        """返回包含随机 UA 的请求头"""
        if source in ("epo_ops", "wipo", "patentsview"):
            ua = random.choice(NON_GOOGLE_UA)
        else:
            ua = random.choice(USER_AGENTS)
        return {
            "User-Agent": ua,
            "Accept": "application/json, text/plain, */*",
            "Accept-Language": "en-US,en;q=0.9",
        }

# 全局单例
RATE_LIMITER = PatentRateLimiter()
```

- [ ] **Step 2: 验证**

```bash
cd d:/coding_is_fun/AI_CHEMIST_SKILL_2
python -c "
from webapp.backend.patent_rate_limiter import PatentRateLimiter
rl = PatentRateLimiter(0.1, 0.2)  # 测试用短延迟
import time
t0 = time.time()
rl.wait('test')
t1 = time.time()
assert 0.1 <= t1 - t0 <= 0.3, f'Delay out of range: {t1-t0}'
# 测试 503 退避
rl.record_503('test')
t2 = time.time()
rl.wait('test')
t3 = time.time()
assert t3 - t2 >= 30, f'Backoff too short: {t3-t2}'
rl.reset('test')
# 测试 UA 轮换
headers = rl.get_headers()
assert 'User-Agent' in headers
print(f'OK: delay={t1-t0:.2f}s, headers_ua={headers[\"User-Agent\"][:40]}...')
"
```
Expected: `OK: delay=0.XXs, headers_ua=...`

---

### Task 3: 创建 Playwright 引擎 patent_google_search.py

**Files:**
- Create: `webapp/backend/patent_google_search.py`

- [ ] **Step 1: 确认 playwright 已安装**

```bash
cd d:/coding_is_fun/AI_CHEMIST_SKILL_2
pip install playwright 2>&1 | tail -1
playwright install chromium 2>&1 | tail -3
```
Expected: `chromium vXXX downloaded to ...` or `already installed`

- [ ] **Step 2: 实现 patent_google_search.py**

```python
"""Google Patents 真实浏览器引擎 — 基于 Playwright"""
import json
import logging
import random
from urllib.parse import quote

from playwright.sync_api import sync_playwright

logger = logging.getLogger(__name__)

USER_AGENTS = [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:127.0) Gecko/20100101 Firefox/127.0",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36 Edg/125.0.0.0",
]

_SOURCES = {
    "google_patents": "https://patents.google.com",
    "google_scholar": "https://scholar.google.com",
}


class GooglePatentsPlaywright:
    """持久化 Playwright 浏览器，用于访问 Google Patents / Google Scholar"""

    _playwright = None
    _browser = None

    @classmethod
    def get_browser(cls):
        if cls._browser is None:
            cls._playwright = sync_playwright().start()
            cls._browser = cls._playwright.chromium.launch(
                headless=True,
                args=[
                    "--disable-blink-features=AutomationControlled",
                    "--no-sandbox",
                    "--disable-dev-shm-usage",
                ],
            )
            logger.info("Playwright Chromium launched")
        return cls._browser

    @classmethod
    def shutdown(cls):
        if cls._browser:
            try:
                cls._browser.close()
            except Exception:
                pass
            cls._browser = None
        if cls._playwright:
            try:
                cls._playwright.stop()
            except Exception:
                pass
            cls._playwright = None
        logger.info("Playwright Chromium shut down")

    def search_patents(self, query: str, num: int = 50) -> dict | None:
        """通过真实浏览器搜索 Google Patents XHR API"""
        browser = self.get_browser()
        ua = random.choice(USER_AGENTS)
        ctx = browser.new_context(
            user_agent=ua,
            viewport={"width": 1920, "height": 1080},
            locale="en-US",
        )
        page = ctx.new_page()
        result = {"data": None}

        def on_response(resp):
            if "/xhr/query" in resp.url:
                try:
                    result["data"] = resp.json()
                except Exception as e:
                    logger.warning(f"XHR parse error: {e}")

        page.on("response", on_response)

        search_url = (
            f"https://patents.google.com/?q={quote(query)}"
            f"&num={num}&oq={quote(query)}"
        )

        try:
            page.goto(search_url, wait_until="networkidle", timeout=30000)
            page.wait_for_timeout(2000)
        except Exception as e:
            logger.warning(f"Playwright goto error: {e}")
        finally:
            ctx.close()

        return result["data"]

    def fetch_detail(self, patent_number: str) -> str | None:
        """通过 Playwright 获取专利详情 HTML"""
        browser = self.get_browser()
        ctx = browser.new_context(
            user_agent=random.choice(USER_AGENTS),
            viewport={"width": 1920, "height": 1080},
        )
        page = ctx.new_page()
        html = None

        try:
            resp = page.goto(
                f"https://patents.google.com/patent/{patent_number}/en",
                wait_until="domcontentloaded",
                timeout=30000,
            )
            if resp and resp.ok:
                html = page.content()
        except Exception as e:
            logger.warning(f"Playwright detail error: {e}")
        finally:
            ctx.close()

        return html

    def search_scholar(self, query: str) -> str | None:
        """通过 Playwright 搜索 Google Scholar"""
        browser = self.get_browser()
        ctx = browser.new_context(
            user_agent=random.choice(USER_AGENTS),
            viewport={"width": 1920, "height": 1080},
        )
        page = ctx.new_page()
        html = None

        try:
            resp = page.goto(
                f"https://scholar.google.com/scholar?q={quote(query)}",
                wait_until="domcontentloaded",
                timeout=30000,
            )
            if resp and resp.ok:
                html = page.content()
        except Exception as e:
            logger.warning(f"Playwright scholar error: {e}")
        finally:
            ctx.close()

        return html


# 全局单例
PLAYWRIGHT_ENGINE = GooglePatentsPlaywright()
```

- [ ] **Step 3: 验证 Playwright 引擎**

```bash
cd d:/coding_is_fun/AI_CHEMIST_SKILL_2
python -c "
from webapp.backend.patent_google_search import PLAYWRIGHT_ENGINE
result = PLAYWRIGHT_ENGINE.search_patents('acrylic pressure sensitive adhesive', 5)
if result and 'results' in result:
    print(f'OK: got {len(result.get(\"results\", []))} results')
else:
    print(f'OK: no results but no error (may need proxy) - type={type(result).__name__}')
PLAYWRIGHT_ENGINE.shutdown()
"
```
Expected: `OK: got N results` or `OK: no results but no error`

---

### Task 4: 修改 patent_search.py 集成 Playwright

**Files:**
- Modify: `webapp/backend/patent_search.py`

- [ ] **Step 1: 读取当前 patent_search.py**

Read `webapp/backend/patent_search.py` to understand the current import section and function signatures.

- [ ] **Step 2: 在文件顶部添加导入**

```python
# 在文件顶部 imports 区域添加
from webapp.backend.patent_cache import get as cache_get, set as cache_set
from webapp.backend.patent_rate_limiter import RATE_LIMITER
from webapp.backend.patent_google_search import PLAYWRIGHT_ENGINE
```

- [ ] **Step 3: 修改 `search_google_patents()` 函数**

找到 `search_google_patents(query_text, ...)` 函数，将其内部 httpx 请求逻辑替换为：

```python
def search_google_patents(query_text, num_results=50, proxy=None, timeout=30):
    """通过 Playwright 真实浏览器搜索 Google Patents"""
    # 1. 查缓存
    cache_params = {"query": query_text, "num": num_results, "source": "google_patents"}
    cached = cache_get(cache_params, "google_patents")
    if cached is not None:
        logger.info(f"[CACHE HIT] google_patents: {query_text[:60]}")
        return cached

    # 2. 限速
    RATE_LIMITER.wait("google_patents")

    # 3. 搜索
    data = PLAYWRIGHT_ENGINE.search_patents(query_text, num_results)

    # 4. 处理 503 — Playwright 返回的数据为空或 None
    if data is None:
        RATE_LIMITER.record_503("google_patents")
        return {"results": [], "total_results": 0, "source": "google_patents"}

    # 5. 解析结果（保持与原格式兼容）
    results = []
    total = 0
    try:
        if "results" in data:
            for r in data["results"]:
                results.append({
                    "patent_number": r.get("patent", {}).get("publication_number", ""),
                    "title": r.get("patent", {}).get("title", ""),
                    "assignee": r.get("patent", {}).get("assignee", ""),
                    "inventor": r.get("patent", {}).get("inventor", ""),
                    "filing_date": r.get("patent", {}).get("filing_date", ""),
                    "publication_date": r.get("patent", {}).get("publication_date", ""),
                    "abstract": r.get("patent", {}).get("abstract", ""),
                    "score": None,
                    "source": "google_patents",
                })
            total = data.get("total_num_results", data.get("total_results", len(results)))
    except Exception as e:
        logger.warning(f"Parse error: {e}")

    # 6. 写入缓存
    cache_set(cache_params, "google_patents", data)

    return {"results": results, "total_results": total, "source": "google_patents"}
```

- [ ] **Step 4: 修改 `fetch_patent_detail()` 中 Google Patents 路径**

找到 `fetch_patent_detail()` 函数中访问 `patents.google.com/patent/{patent_number}/en` 的逻辑，替换为：

```python
# Playwright 方式获取专利详情
detail_cache_params = {"patent_number": patent_number, "source": "patent_detail"}
cached = cache_get(detail_cache_params, "patent_detail")
if cached is not None:
    return cached

RATE_LIMITER.wait("google_patents")
html = PLAYWRIGHT_ENGINE.fetch_detail(patent_number)

if html is None:
    RATE_LIMITER.record_503("google_patents")
    # fallback 到 EPO 路径
    ...

# 解析 HTML（保持原有的 parse 逻辑）
abstract = _extract_by_regex(html, r'<abstract[^>]*>(.*?)</abstract>')
claims = _extract_by_regex(html, r'<section itemprop="claims"[^>]*>(.*?)</section>')
description = _extract_by_regex(html, r'<section itemprop="description"[^>]*>(.*?)</section>')

result = {"abstract": abstract, "claims": claims, "description": description}
cache_set(detail_cache_params, "patent_detail", result)
return result
```

- [ ] **Step 5: 修改 `search_google_scholar()` 函数**

```python
def search_google_scholar(query_text, num_results=10, proxy=None, timeout=30):
    """通过 Playwright 搜索 Google Scholar"""
    cache_params = {"query": query_text, "num": num_results, "source": "google_scholar"}
    cached = cache_get(cache_params, "google_scholar")
    if cached is not None:
        return cached

    RATE_LIMITER.wait("google_scholar")
    html = PLAYWRIGHT_ENGINE.search_scholar(query_text)

    if html is None:
        RATE_LIMITER.record_503("google_scholar")
        return {"results": [], "total_results": 0, "source": "google_scholar"}

    # 解析 HTML（保持原有解析逻辑不变）
    results = _parse_google_scholar_html(html)  # 原有解析函数
    cache_set(cache_params, "google_scholar", html)
    return {"results": results, "total_results": len(results), "source": "google_scholar"}
```

- [ ] **Step 6: 修改 `search_by_strategies()` 中的延迟**

找到 `search_by_strategies()` 函数，将其中的 `time.sleep(0.5)` 替换为 `RATE_LIMITER.wait("google_patents")`（延迟由限速器控制）。

- [ ] **Step 7: 移除旧的 BROWSER_HEADERS（可选清理）**

确认 `BROWSER_HEADERS` 不再被 Playwright 替换后的函数使用，若仍有非 Google 源（USPTO/EPO/WIPO）使用它，保留即可。

- [ ] **Step 8: 验证整体集成**

```bash
cd d:/coding_is_fun/AI_CHEMIST_SKILL_2
# 静态检查：模块可导入
python -c "
from webapp.backend.patent_cache import get, set
from webapp.backend.patent_rate_limiter import RATE_LIMITER
from webapp.backend.patent_google_search import PLAYWRIGHT_ENGINE
# 验证缓存
set({'test': True}, 'test_source', {'msg': 'hello'})
assert get({'test': True}, 'test_source') == {'msg': 'hello'}
print('OK: all modules importable, cache works')
"
```
Expected: `OK: all modules importable, cache works`

- [ ] **Step 9: Commit**

```bash
git add -A
git commit -m "feat: Google Patents search anti-ban (cache + rate limiter + Playwright)

- patent_cache.py: MD5 file cache with per-source TTL (7d search, perm detail)
- patent_rate_limiter.py: 5-10s random delay, 503 exponential backoff, 16-UA pool
- patent_google_search.py: Persistent Playwright Chromium engine for real browser TLS
- patent_search.py: Google sources (search/detail/scholar) via cache -> limiter -> Playwright
- Non-Google sources (USPTO/EPO/WIPO) remain on httpx

Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

### Task 5: 更新 .env 和 .gitignore

**Files:**
- Modify: `.gitignore`

- [ ] **Step 1: 在 `.gitignore` 中添加缓存目录**

```
# Patent search cache
webapp/backend/patent_cache/
```

- [ ] **Step 2: 验证 gitignore**

```bash
cd d:/coding_is_fun/AI_CHEMIST_SKILL_2
echo "test" > webapp/backend/patent_cache/test.txt
git check-ignore webapp/backend/patent_cache/test.txt
rm webapp/backend/patent_cache/test.txt
```
Expected: `webapp/backend/patent_cache/test.txt` (ignored)

- [ ] **Step 3: Commit**

```bash
git add .gitignore
git commit -m "chore: ignore patent_cache/ directory

Co-Authored-By: Claude <noreply@anthropic.com>"
```
