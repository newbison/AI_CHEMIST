import { useState } from 'react'
import { T } from '../i18n'
import type { Lang } from '../i18n'
import type { Patent, SearchStrategy } from '../types'
import PatentDetailDrawer from './PatentDetailDrawer'

export default function PatentsStep({
  lang,
  voc,
  patents,
  selected,
  strategies,
  onSelectedChange,
  onBack,
  onHome,
  onGenerate,
}: {
  lang: Lang
  voc: string
  patents: Patent[]
  selected: Patent[]
  strategies: SearchStrategy[]
  onSelectedChange: (p: Patent[]) => void
  onBack: () => void
  onHome: () => void
  onGenerate: () => void
}) {
  const selectedSet = new Set(selected.map((p) => p.patent_number))

  const [filterMode, setFilterMode] = useState<'all' | 'high' | 'selected'>('all')
  const [sortMode, setSortMode] = useState<'score' | 'date' | 'assignee'>('score')
  const [detailPatent, setDetailPatent] = useState<Patent | null>(null)

  // 筛选和排序
  let filtered = patents
  if (filterMode === 'high') {
    filtered = patents.filter(p => (p.score || 0) >= 35)
  } else if (filterMode === 'selected') {
    filtered = patents.filter(p => selectedSet.has(p.patent_number))
  }

  if (sortMode === 'score') {
    filtered = [...filtered].sort((a, b) => (b.score || 0) - (a.score || 0))
  } else if (sortMode === 'date') {
    filtered = [...filtered].sort((a, b) => (b.publication_date || '').localeCompare(a.publication_date || ''))
  } else if (sortMode === 'assignee') {
    filtered = [...filtered].sort((a, b) => (a.assignee || '').localeCompare(b.assignee || ''))
  }

  function toggle(p: Patent) {
    if (selectedSet.has(p.patent_number)) {
      onSelectedChange(selected.filter((s) => s.patent_number !== p.patent_number))
    } else {
      onSelectedChange([...selected, p])
    }
  }

  // 判断"前8篇"是否已全选（用于按钮状态提示）
  const top8Nums = new Set(patents.slice(0, 8).map((p) => p.patent_number))
  const isTop8Selected =
    selected.length === Math.min(8, patents.length) &&
    selected.every((p) => top8Nums.has(p.patent_number))

  // 判断是否已全选所有专利
  const isAllSelected = selected.length === patents.length && patents.length > 0

  function selectTop8() {
    onSelectedChange(patents.slice(0, 8))
  }

  function selectAll() {
    onSelectedChange([...patents])
  }

  function clearAll() {
    onSelectedChange([])
  }

  // 来源可信度标签：真实检索 vs AI生成(未核实)
  const REAL_SOURCES = new Set(['local_cache', 'uspto_patentsview', 'google_patents'])
  function sourceBadge(src: string): { label: string; cls: string } {
    if (src === 'llm_generated' || src === 'llm') {
      return { label: '⚠ AI生成·未核实', cls: 'badge-fabricated' }
    }
    if (REAL_SOURCES.has(src)) {
      return { label: '✓ 真实检索', cls: 'badge-real' }
    }
    return { label: src || '未知来源', cls: 'badge-unknown' }
  }

  return (
    <div className="step-container">
      <div className="step-hero">
        <h1 className="hero-title">确认入选专利</h1>
        <p className="hero-sub">
          共检索到 {patents.length} 篇专利，已默认选择前 8 篇。请勾选要纳入报告的专利。
        </p>
      </div>

      <div className="voc-recap">
        <span className="recap-label">VOC 摘要:</span>
        <span className="recap-text">{voc.slice(0, 120)}{voc.length > 120 ? '...' : ''}</span>
      </div>

      {strategies.length > 0 && (
        <div className="strategies-block">
          <div className="strategies-title">
            AI 从 VOC 拆解的 {strategies.length} 个搜索角度
          </div>
          <div className="strategies-list">
            {strategies.map((s, i) => (
              <div key={i} className="strategy-card">
                <div className="strategy-angle">{i + 1}. {s.angle}</div>
                <code className="strategy-query">{s.query}</code>
                {s.rationale && <div className="strategy-rationale">{s.rationale}</div>}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="patent-actions-top">
        <div className="patent-actions">
          <button
            className={`ghost-btn ${isTop8Selected ? 'ghost-btn-active' : ''}`}
            onClick={selectTop8}
            disabled={isTop8Selected}
          >
            {isTop8Selected ? '✅ 已选前8篇' : '⭐ 选前8篇（推荐）'}
          </button>
          <button
          className={`ghost-btn ${isAllSelected ? 'ghost-btn-active' : 'primary-ghost'}`}
          onClick={selectAll}
          disabled={isAllSelected}
        >
          {isAllSelected ? '✅ 已全选（' + patents.length + ' 篇）' : '☑ 全选（' + patents.length + ' 篇）'}
        </button>
          <button className="ghost-btn" onClick={clearAll}>✕ 清空</button>
          <span className="patent-count">
            已选 <strong>{selected.length}</strong> / {patents.length} 篇
          </span>
        </div>
        <div className="patent-quick-nav">
          <button className="ghost-btn home-btn" onClick={onHome}>🏠 回到主页</button>
          <button
            className="primary-btn"
            onClick={onGenerate}
            disabled={selected.length === 0}
          >
            生成报告（{selected.length} 篇专利）→
          </button>
        </div>
      </div>

      {/* 评分统计 + 筛选/排序 */}
      {patents.some(p => p.score !== undefined) && (
        <div className="patent-toolbar">
          <div className="patent-stats">
            <span className="stat-badge stat-total">共 {patents.length} 篇</span>
            <span className="stat-badge stat-high">高相关 {patents.filter(p => (p.score || 0) >= 35).length} 篇</span>
            <span className="stat-badge stat-mid">相关 {patents.filter(p => (p.score || 0) >= 25 && (p.score || 0) < 35).length} 篇</span>
          </div>
          <div className="patent-filters">
            <select value={filterMode} onChange={e => setFilterMode(e.target.value as any)} className="filter-select">
              <option value="all">全部专利</option>
              <option value="high">仅高相关 (&ge;35分)</option>
              <option value="selected">仅已选中</option>
            </select>
            <select value={sortMode} onChange={e => setSortMode(e.target.value as any)} className="filter-select">
              <option value="score">按相关度排序</option>
              <option value="date">按日期排序</option>
              <option value="assignee">按申请人排序</option>
            </select>
          </div>
        </div>
      )}

      <div className="patent-list">
        {filtered.map((p, i) => {
          const checked = selectedSet.has(p.patent_number)
          return (
            <div
              key={p.patent_number + i}
              className={`patent-card ${checked ? 'checked' : ''}`}
              onClick={() => toggle(p)}
            >
              <div className="patent-check">
                <input type="checkbox" checked={checked} readOnly />
              </div>
              <div className="patent-body">
                <div className="patent-header">
                  <span className="patent-num">{p.patent_number}</span>
                  <span className="patent-country">{p.country}</span>
                  <span className={`patent-source ${sourceBadge(p.source).cls}`}>
                    {sourceBadge(p.source).label}
                  </span>
                  <span className="patent-date">{p.publication_date}</span>
                </div>
                <h3 className="patent-title">{p.title || '(无标题)'}</h3>
                <p className="patent-assignee">{p.assignee || '(未标注受让人)'}</p>
                {/* 评分和匹配原因 */}
                {p.score !== undefined && (
                  <div className="patent-score-row">
                    <span className={`patent-score-badge ${(p.score || 0) >= 35 ? 'score-high' : (p.score || 0) >= 25 ? 'score-mid' : 'score-low'}`}>
                      {p.score}/50 {p.relevance_label || ''}
                    </span>
                  </div>
                )}
                {p.match_reasons && p.match_reasons.length > 0 && (
                  <div className="patent-match-reasons">
                    {p.match_reasons.slice(0, 3).map((r, i) => (
                      <span key={i} className="match-reason-tag">{r}</span>
                    ))}
                  </div>
                )}
                <p className="patent-snippet">{p.snippet || '(无摘要)'}</p>
                {p.url && (
                  <a
                    href={p.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="patent-link"
                    onClick={(e) => e.stopPropagation()}
                  >
                    查看原文 ↗
                  </a>
                )}
                <button
                  className="patent-detail-btn"
                  onClick={(e) => { e.stopPropagation(); setDetailPatent(p) }}
                  type="button"
                >
                  查看详情
                </button>
              </div>
            </div>
          )
        })}
      </div>

      <div className="step-nav">
        <div className="step-nav-left">
          <button className="ghost-btn" onClick={onBack}>← 返回修改 VOC</button>
          <button className="ghost-btn home-btn" onClick={onHome}>🏠 返回主页</button>
        </div>
        <button
          className="primary-btn"
          onClick={onGenerate}
          disabled={selected.length === 0}
        >
          生成报告（{selected.length} 篇专利）→
        </button>
      </div>

      {detailPatent && (
        <PatentDetailDrawer
          patent={detailPatent}
          onClose={() => setDetailPatent(null)}
        />
      )}
    </div>
  )
}
