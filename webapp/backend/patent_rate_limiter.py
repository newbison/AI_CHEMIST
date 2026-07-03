"""专利搜索限速器 — 随机延迟 + 503 指数退避 + UA 轮换

用法：
    from patent_rate_limiter import RATE_LIMITER
    RATE_LIMITER.wait("google_patents")
    headers = RATE_LIMITER.get_headers("google_patents")
"""
import random
import time

# ── 16 个真实浏览器 User-Agent ──
USER_AGENTS = [
    # Chrome Windows
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
    # Safari macOS
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 "
    "(KHTML, like Gecko) Version/17.5 Safari/605.1.15",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_4) AppleWebKit/605.1.15 "
    "(KHTML, like Gecko) Version/17.4 Safari/605.1.15",
    # Firefox
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:127.0) Gecko/20100101 Firefox/127.0",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:126.0) Gecko/20100101 Firefox/126.0",
    # Linux Chrome
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
    # Edge
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36 Edg/125.0.0.0",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 Edg/124.0.0.0",
    # iOS Safari
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 "
    "(KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
    "Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 "
    "(KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
    # macOS Chrome
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
    # Opera
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36 OPR/111.0.0.0",
    # Ubuntu Firefox
    "Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:126.0) Gecko/20100101 Firefox/126.0",
]

# 非 Google 源可用简洁 UA（API 无机器人检测）
NON_GOOGLE_UA = [
    "PatentSearchBot/1.0",
    "EPO-OPS-Client/1.0",
]


class PatentRateLimiter:
    """限速器 — 每个数据源独立限速"""

    def __init__(self, min_delay: float = 5.0, max_delay: float = 10.0):
        self._min = min_delay
        self._max = max_delay
        self._last_time: dict[str, float] = {}
        self._consecutive_503: dict[str, int] = {}

    # ── 外部接口 ──

    def wait(self, source: str = "google_patents"):
        """阻塞直到允许向 *source* 发送请求"""
        now = time.time()
        last = self._last_time.get(source, 0.0)
        delay = random.uniform(self._min, self._max)

        # 503 退避（累加在基础延迟之上）
        n_503 = self._consecutive_503.get(source, 0)
        if n_503 > 0:
            backoff = min(30 * (2 ** (n_503 - 1)), 120)
            delay += backoff

        elapsed = now - last
        if elapsed < delay:
            time.sleep(delay - elapsed)

        self._last_time[source] = time.time()

    def record_503(self, source: str = "google_patents"):
        """记录一次 503 响应，触发指数退避

        第 1 次 503 → 额外等 30s
        第 2 次     → 额外等 60s
        第 3 次+    → 额外等 120s（上限）
        成功后调用 reset() 清零
        """
        n = self._consecutive_503.get(source, 0) + 1
        self._consecutive_503[source] = n

    def reset(self, source: str | None = None):
        """重置退避计数。*source*=None 重置全部"""
        if source:
            self._consecutive_503.pop(source, None)
        else:
            self._consecutive_503.clear()

    def get_headers(self, source: str = "google_patents") -> dict:
        """返回带随机 UA 的请求头"""
        if source in ("epo_ops", "wipo", "patentsview"):
            ua = random.choice(NON_GOOGLE_UA)
        else:
            ua = random.choice(USER_AGENTS)
        return {
            "User-Agent": ua,
            "Accept": "application/json, text/plain, */*",
            "Accept-Language": "en-US,en;q=0.9",
        }

    # ── 调试/统计 ──

    @property
    def backoff_status(self) -> dict:
        """当前各源的退避状态"""
        return dict(self._consecutive_503)


# 全局单例 — 所有模块共享同一个限速器
RATE_LIMITER = PatentRateLimiter()
