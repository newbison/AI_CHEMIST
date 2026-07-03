"""Google Patents 真实浏览器引擎 — 基于 Playwright

替代直接 httpx 请求，使用 headless Chromium 获取真实的浏览器 TLS 指纹、
Cookie 管理和 JS 执行环境，大幅降低被 Google 识别为机器人的概率。

⚠️ 线程安全：使用 thread-local 浏览器实例。每个线程拥有独立的 Playwright +
Chromium 进程，避免 greenlet 跨线程切换崩溃。

用法：
    from patent_google_search import PLAYWRIGHT_ENGINE
    data = PLAYWRIGHT_ENGINE.search_patents("acrylic PSA", num=50)
    html = PLAYWRIGHT_ENGINE.fetch_detail("US20240000123A1")
"""
import logging
import random
import threading
from urllib.parse import quote

from playwright.sync_api import sync_playwright

logger = logging.getLogger(__name__)

# ── 用于浏览器的 UA 池（与限速器中的一致） ──
USER_AGENTS = [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 "
    "(KHTML, like Gecko) Version/17.5 Safari/605.1.15",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:127.0) Gecko/20100101 Firefox/127.0",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36 Edg/125.0.0.0",
]

_CHROMIUM_ARGS = [
    "--disable-blink-features=AutomationControlled",
    "--no-sandbox",
    "--disable-dev-shm-usage",
    "--disable-web-security",
]


class _ThreadState:
    """每个线程独立的 Playwright + Chromium 状态"""
    def __init__(self):
        self.playwright = None
        self.browser = None

    def ensure_browser(self):
        if self.browser is None:
            self.playwright = sync_playwright().start()
            self.browser = self.playwright.chromium.launch(
                headless=True,
                args=_CHROMIUM_ARGS,
            )
            logger.info("Playwright Chromium launched [thread=%s]",
                        threading.current_thread().name)
        return self.browser

    def cleanup(self):
        if self.browser:
            try:
                self.browser.close()
            except Exception:
                pass
            self.browser = None
        if self.playwright:
            try:
                self.playwright.stop()
            except Exception:
                pass
            self.playwright = None


class GooglePatentsPlaywright:
    """Playwright 浏览器引擎 — thread-local，线程安全"""

    def __init__(self):
        self._local = threading.local()

    def _get_state(self) -> _ThreadState:
        """获取当前线程的 Playwright 状态"""
        if not hasattr(self._local, 'state'):
            self._local.state = _ThreadState()
        return self._local.state

    def get_browser(self):
        """获取当前线程的 Chromium 实例（懒加载）"""
        return self._get_state().ensure_browser()

    def shutdown(self):
        """关闭当前线程的浏览器（应用退出时每个线程各调一次）"""
        if hasattr(self._local, 'state'):
            self._local.state.cleanup()
            del self._local.state
            logger.info("Playwright shut down [thread=%s]",
                        threading.current_thread().name)

    # ── 核心搜索方法 ──

    def search_patents(self, query: str, num: int = 50) -> dict | None:
        """通过真实浏览器搜索 Google Patents XHR API

        打开 patents.google.com 页面，拦截浏览器发出的 XHR 请求，
        返回与 httpx 版本结构一致的 JSON 结果。

        Args:
            query: 搜索关键词
            num: 返回结果数量

        Returns:
            dict (XHR JSON 原始结构) 或 None（失败/503）
        """
        browser = self.get_browser()
        ua = random.choice(USER_AGENTS)
        ctx = browser.new_context(
            user_agent=ua,
            viewport={"width": 1920, "height": 1080},
            locale="en-US",
        )
        page = ctx.new_page()
        result: dict | None = None

        def on_response(resp):
            nonlocal result
            if "/xhr/query" in resp.url:
                try:
                    result = resp.json()
                except Exception as e:
                    logger.warning("XHR response parse error: %s", e)

        page.on("response", on_response)

        search_url = (
            f"https://patents.google.com/?q={quote(query)}"
            f"&num={num}&oq={quote(query)}"
        )

        try:
            page.goto(search_url, wait_until="networkidle", timeout=30000)
            page.wait_for_timeout(2000)  # 等待异步 XHR 完成
        except Exception as e:
            logger.warning("Playwright goto error: %s", e)
        finally:
            ctx.close()

        return result

    def fetch_detail(self, patent_number: str) -> str | None:
        """通过 Playwright 获取专利详情 HTML

        Args:
            patent_number: 专利号（如 "US20240000123A1"）

        Returns:
            HTML 页面内容，或 None（失败）
        """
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
            logger.warning("Playwright detail error for %s: %s", patent_number, e)
        finally:
            ctx.close()

        return html

    def search_scholar(self, query: str) -> str | None:
        """通过 Playwright 搜索 Google Scholar

        Args:
            query: 搜索关键词

        Returns:
            HTML 页面内容，或 None（失败）
        """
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
            logger.warning("Playwright scholar error: %s", e)
        finally:
            ctx.close()

        return html


# 全局单例 — thread-local，每个线程有独立浏览器
PLAYWRIGHT_ENGINE = GooglePatentsPlaywright()
