# Google Patents 防封设计

**核心问题：** Deep Search 三轮连续搜索（50～70+ 次请求）访问 Google Patents XHR API，由于请求间隔短（0.5～2s）、TLS 指纹为 Python httpx 特征、无浏览器执行环境，导致 Google 识别为机器行为并封禁 IP。

## 方案：智能限速 + 文件缓存 + Playwright 真实浏览器

三条策略组合，不引入付费代理。

---

## 1. 缓存系统（Cache）

### 文件结构

```
webapp/backend/patent_cache.py
webapp/backend/patent_cache/
    ├── search_<md5>.json       # 搜索结果缓存
    ├── detail_<md5>.json       # 专利详情缓存
    └── meta.json               # 可选：元数据
```

### 缓存键设计

以搜索参数的 JSON 确定性序列化后的 MD5 为键：

```python
import hashlib, json

def cache_key(params: dict) -> str:
    raw = json.dumps(params, sort_keys=True, ensure_ascii=False)
    return hashlib.md5(raw.encode()).hexdigest()
```

参数示例：`{"query": "acrylic PSA", "source": "google_patents", "num": 50}`

### TTL 策略

| 数据类型 | TTL | 原因 |
|---------|-----|------|
| Google Patents 搜索结果 | **168 小时（7 天）** | 专利公开后不会消失，新专利追加 |
| USPTO/EPO/WIPO 搜索结果 | **168 小时** | 同上 |
| 专利详情（HTML） | **永久** | 单篇专利文本不会变 |
| Google Scholar 结果 | **24 小时** | 学术更新较快 |

### API 设计

```python
# patent_cache.py
def cached_search(search_func, params: dict, ttl_hours=168):
    """装饰器模式：缓存查询结果"""
    ...

def invalidate_cache(pattern: str = None):
    """清除缓存，支持通配符"""
    ...
```

---

## 2. 限速器（Rate Limiter）

### 文件

`webapp/backend/patent_rate_limiter.py`

### 三层限速

| 层级 | 触发 | 行为 |
|------|------|------|
| **常规限速** | 每次请求前 | `sleep(random.uniform(5, 10))` |
| **503 退避** | 第 N 次 503 | `sleep(30 * 2^(N-1))`，上限 120s，计数器在成功后重置 |
| **请求分散** | 同一目标源的连续请求 | 引入 ±1s 的随机抖动，避免整秒集群 |

### UA 池

每次请求从 20+ 个真实浏览器 UA 中随机选取，覆盖 Chrome/Edge/Firefox/Safari 的最近两个大版本。

### API 设计

```python
class PatentRateLimiter:
    def wait(self, source: str):
        """阻塞直到允许发送请求"""
    
    def record_503(self, source: str):
        """记录 503 响应，触发退避"""
    
    def get_headers(self) -> dict:
        """返回包含随机 UA 的请求头"""
    
    def reset(self, source: str = None):
        """重置退避状态"""
```

---

## 3. Playwright 真实浏览器引擎

### 文件

`webapp/backend/patent_google_search.py`

### 设计原理

Python httpx 的 TLS 指纹（JA3）与浏览器完全不同，Google 在 TLS 握手阶段即可识别非浏览器流量。Playwright 驱动真实 Chromium，拥有完整的浏览器 TLS 指纹、JS 引擎、Cookie 管理，完全模拟用户访问行为。

### 浏览器生命周期

```
服务启动 → 首次调用时启动 headless Chromium（常驻）
         → 每次搜索：
           1. 新建浏览器上下文（新 Tab）
           2. 页面加载 patents.google.com，等待 networkidle
           3. 拦截 XHR 响应 /xhr/query → 提取 JSON
           4. 关闭上下文
         → 服务关闭时，关闭浏览器
```

### 搜索流程

```
search_google_patents(query, num)
    ↓
命中缓存？ → 是 → 直接返回
    ↓ 否
rate_limiter.wait("google_patents")
    ↓
Playwright 新建 page → goto("patents.google.com/?q=...&num=...")
    ↓ 拦截 response
/xhr/query → 提取 JSON → 写入缓存
    ↓ 如果 503
rate_limiter.record_503("google_patents") → 返回空结果
```

### 对 Google Scholar 的处理

同样的 Playwright 引擎也用于 Google Scholar（同样有 TLS 指纹检测）。

### API 设计

```python
class GooglePatentsPlaywright:
    @classmethod
    def get_browser(cls):
        """返回持久化 Chromium 实例（懒加载）"""
    
    def search_patents(self, query: str, num: int = 50) -> dict | None:
        """通过 Playwright 执行 Google Patents XHR 搜索"""
    
    def fetch_detail(self, patent_number: str) -> str | None:
        """通过 Playwright 获取专利详情 HTML"""
    
    def search_scholar(self, query: str) -> str | None:
        """通过 Playwright 搜索 Google Scholar"""
    
    @classmethod
    def shutdown(cls):
        """清理浏览器资源"""
```

---

## 4. 对现有代码的修改

### `patent_search.py` 改动

| 函数 | 改动 |
|------|------|
| `search_google_patents()` | 用 `GooglePatentsPlaywright.search_patents()` 替换 httpx 调用 |
| `fetch_patent_detail()` | Google 路径用 Playwright，EPO 路径保留 httpx |
| `search_google_scholar()` | 用 `GooglePatentsPlaywright.search_scholar()` 替换 httpx |
| `search_by_strategies()` | 在调用 `search_google_patents()` 前通过限速器 |

`search_patentsview()`、`search_epo_ops()`、`search_wipo_patentscope()` **保持 httpx 不变**——USPTO/EPO/WIPO 的 API 没有类 Google 的机器人检测。

### `examiner_search_engine.py` 改动

在循环调用 `search_google_patents()` 之间调用 `rate_limiter.wait()`。

---

## 5. 安装步骤

```bash
pip install playwright
playwright install chromium
```

Chromium 安装约 150MB，一次性。

---

## 6. 风险与限制

| 限制 | 说明 | 缓解 |
|------|------|------|
| Playwright 启动 1～2s | 常驻浏览器后无此开销 | 使用单例模式保持进程常驻 |
| Chromium 内存 ~200MB | 长期运行有内存占用 | headless 模式；定期重启 |
| 仍可能跳 CAPTCHA | 低频时极少出现 | 5～10s 间隔大幅降低概率；如果出现则降级返回空结果 |
| 非 Google 源不限速 | USPTO/EPO/WIPO API 本身无严格限速 | 各源独立限速器，便于后续调整 |

---

## 7. 后续可扩展

- **IP 轮询（方案三）：** 架构不变，只需给 Playwright 加入 `proxy` 参数
- **搜索调度队列：** 请求放入队列，消费者按限速规则从队列取请求执行
- **缓存共享：** 缓存文件可同步到多台机器（如 NAS 或 S3）
