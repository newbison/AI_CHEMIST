import { useState, useEffect, useRef } from 'react'
import type { Patent, SearchEvent, ExaminerSearchPlan } from '../types'

interface Props {
  voc: string
  onComplete: (patents: Patent[], plan: ExaminerSearchPlan) => void
  onBack: () => void
}

export default function SearchProgressStep({ voc, onComplete, onBack }: Props) {
  const [, setEvents] = useState<SearchEvent[]>([])
  const [patents, setPatents] = useState<Patent[]>([])
  const [stepText, setStepText] = useState<string[]>([])
  const [status, setStatus] = useState<'running' | 'done' | 'error'>('running')
  const [errorMsg, setErrorMsg] = useState('')
  const abortRef = useRef<AbortController | null>(null)

  // ---- 新增：进度状态 ----
  const [totalQueries, setTotalQueries] = useState(0)
  const [completedQueries, setCompletedQueries] = useState(0)
  const [currentWait, setCurrentWait] = useState<string | null>(null)
  const [elapsed, setElapsed] = useState(0)       // 已耗时（秒）
  const startRef = useRef(Date.now())
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  // 计时器：每秒更新
  useEffect(() => {
    if (status === 'running') {
      startRef.current = Date.now()
      timerRef.current = setInterval(() => {
        setElapsed(Math.floor((Date.now() - startRef.current) / 1000))
      }, 1000)
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current)
    }
  }, [status])

  // 格式化时间 mm:ss
  function fmtTime(sec: number): string {
    const m = Math.floor(sec / 60)
    const s = sec % 60
    return `${m}:${s.toString().padStart(2, '0')}`
  }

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
                    setTotalQueries(event.total_queries)
                    setStepText(prev => [...prev, `检索计划生成完成 (${event.total_queries} 个检索式)`])
                    break
                  case 'rate_limit_wait':
                    setCurrentWait(event.message)
                    setStepText(prev => [
                      ...prev,
                      `  ⏳ ${event.message} (已耗时 ${fmtTime(Math.floor((Date.now() - startRef.current) / 1000))})`,
                    ])
                    break
                  case 'query_start':
                    setCurrentWait(null)
                    setStepText(prev => [...prev, `[P${event.priority}] ${event.angle}: ${event.query_string.slice(0, 60)}`])
                    break
                  case 'query_end':
                    setCompletedQueries(prev => prev + 1)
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
                    setCompletedQueries(totalQueries)
                    setCurrentWait(null)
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
  }, [voc, onComplete, totalQueries])

  const progressPct = totalQueries > 0 ? Math.round((completedQueries / totalQueries) * 100) : 0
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
          {status === 'running'
            ? `AI 正在按审查员7步法检索 — 已耗时 ${fmtTime(elapsed)}`
            : status === 'done'
              ? `共找到 ${patents.length} 篇相关专利 (耗时 ${fmtTime(elapsed)})`
              : errorMsg}
        </p>
      </div>

      {/* === 新增：进度条 === */}
      {status === 'running' && totalQueries > 0 && (
        <div className="search-progress-bar-wrapper">
          <div className="search-progress-bar-bg">
            <div
              className="search-progress-bar-fill"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <span className="search-progress-text">
            {completedQueries}/{totalQueries} 个检索式 ({progressPct}%)
          </span>
        </div>
      )}

      {/* === 新增：当前等待提示 === */}
      {status === 'running' && currentWait && (
        <div className="search-wait-notice">
          <span className="spinner" /> {currentWait}
        </div>
      )}

      {/* 进度统计 */}
      {patents.length > 0 && (
        <div className="search-stats-bar">
          <span className="stat-badge stat-total">总计 {patents.length} 篇</span>
          <span className="stat-badge stat-high">高相关 {highScore} 篇</span>
          <span className="stat-badge stat-mid">相关 {midScore} 篇</span>
          <span className="stat-badge stat-time">耗时 {fmtTime(elapsed)}</span>
        </div>
      )}

      {/* 左侧步骤日志 + 右侧实时专利 */}
      <div className="search-progress-layout">
        <div className="search-log-panel">
          <h3>检索步骤日志 ({completedQueries}/{totalQueries})</h3>
          <div className="search-log-list">
            {stepText.map((text, i) => (
              <div key={i} className="search-log-line">{text}</div>
            ))}
            {status === 'running' && !currentWait && (
              <div className="search-log-line search-log-pending">检索中... ({fmtTime(elapsed)})</div>
            )}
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
          <button className="ghost-btn" onClick={onBack} type="button">返回修改 VOC</button>
        </div>
      )}
    </div>
  )
}
