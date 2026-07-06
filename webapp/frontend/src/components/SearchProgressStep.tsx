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
                    setStepText(prev => [...prev, `检索计划生成完成 (${event.total_queries} 个检索式)`])
                    break
                  case 'query_start':
                    setStepText(prev => [...prev, `[P${event.priority}] ${event.angle}: ${event.query_string.slice(0, 60)}`])
                    break
                  case 'query_end':
                    setStepText(prev => [...prev, `  \u2192 命中 ${event.hits_raw} 篇 (新增 ${event.hits_new} 篇)`])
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
  }, [voc, onComplete])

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
          {status === 'running' ? 'AI 正在按审查员7步法拆解技术特征、确定分类号、扩展同义词、执行多轮检索' :
           status === 'done' ? `共找到 ${patents.length} 篇相关专利` :
           errorMsg}
        </p>
      </div>

      {/* 进度统计 */}
      {patents.length > 0 && (
        <div className="search-stats-bar">
          <span className="stat-badge stat-total">总计 {patents.length} 篇</span>
          <span className="stat-badge stat-high">高相关 {highScore} 篇</span>
          <span className="stat-badge stat-mid">相关 {midScore} 篇</span>
        </div>
      )}

      {/* 左侧步骤日志 + 右侧实时专利 */}
      <div className="search-progress-layout">
        <div className="search-log-panel">
          <h3>检索步骤日志</h3>
          <div className="search-log-list">
            {stepText.map((text, i) => (
              <div key={i} className="search-log-line">{text}</div>
            ))}
            {status === 'running' && <div className="search-log-line search-log-pending">检索中...</div>}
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