import { useState } from 'react'
import type { Patent, ScoreBreakdown } from '../types'

interface Props {
  patent: Patent | null
  onClose: () => void
}

export default function PatentDetailDrawer({ patent, onClose }: Props) {
  const [activeTab, setActiveTab] = useState<'info' | 'claims' | 'citations' | 'score'>('info')

  if (!patent) return null

  const score = patent.score || 0
  const breakdown: ScoreBreakdown | undefined = patent.score_breakdown

  return (
    <div className="drawer-overlay" onClick={onClose}>
      <div className="drawer-panel" onClick={e => e.stopPropagation()}>
        <div className="drawer-header">
          <h2 className="drawer-title">{patent.title || '专利详情'}</h2>
          <button className="drawer-close" onClick={onClose}>&#10005;</button>
        </div>

        <div className="drawer-meta">
          <span className="patent-num">{patent.patent_number}</span>
          <span className="patent-country">{patent.country}</span>
          <span className="patent-date">{patent.publication_date}</span>
          <span className="patent-assignee">{patent.assignee}</span>
          {patent.url && (
            <a href={patent.url} target="_blank" rel="noopener noreferrer" className="patent-link">
              查看原文 &nearr;
            </a>
          )}
        </div>

        {/* 相关度评分 */}
        <div className="drawer-score-section">
          <div className="drawer-score-main">
            <span className={`drawer-score-value ${score >= 35 ? 'score-high' : score >= 25 ? 'score-mid' : 'score-low'}`}>
              {score}/50
            </span>
            <span className="drawer-score-label">
              {score >= 35 ? '核心相关' : score >= 25 ? '相关' : score >= 15 ? '背景参考' : '低相关'}
            </span>
          </div>
          {breakdown && (
            <div className="drawer-score-bars">
              {[
                { label: '分类号匹配', value: breakdown.class_match, max: 10 },
                { label: '技术特征覆盖', value: breakdown.feature_coverage, max: 10 },
                { label: '关键词位置', value: breakdown.keyword_position, max: 5 },
                { label: '申请人权重', value: breakdown.assignee_weight, max: 5 },
                { label: '引用影响力', value: breakdown.citation_importance, max: 5 },
                { label: '时间相关性', value: breakdown.time_relevance, max: 5 },
                { label: '同族规模', value: breakdown.family_size, max: 3 },
                { label: '权利要求对应', value: breakdown.claims_match, max: 4 },
                { label: '领域匹配', value: breakdown.domain_match, max: 2 },
                { label: '检索式加权', value: breakdown.priority_bonus, max: 1 },
              ].map(item => (
                <div key={item.label} className="score-bar-row">
                  <span className="score-bar-label">{item.label}</span>
                  <div className="score-bar-track">
                    <div className="score-bar-fill" style={{ width: `${(item.value / item.max) * 100}%` }} />
                  </div>
                  <span className="score-bar-value">{item.value}/{item.max}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 匹配原因 */}
        {patent.match_reasons && patent.match_reasons.length > 0 && (
          <div className="drawer-match-reasons">
            <h4>匹配原因</h4>
            <ul>
              {patent.match_reasons.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Tabs */}
        <div className="drawer-tabs">
          {(['info', 'claims', 'citations', 'score'] as const).map(tab => (
            <button
              key={tab}
              className={`drawer-tab ${activeTab === tab ? 'active' : ''}`}
              onClick={() => setActiveTab(tab)}
            >
              {tab === 'info' ? '摘要' : tab === 'claims' ? '权利要求' : tab === 'citations' ? '引用' : '评分'}
            </button>
          ))}
        </div>

        <div className="drawer-tab-content">
          {activeTab === 'info' && (
            <div className="drawer-abstract">
              {patent.snippet || '(无摘要)'}
            </div>
          )}
          {activeTab === 'claims' && (
            <div className="drawer-claims">
              {patent.claims && patent.claims.length > 0
                ? patent.claims.map((c, i) => <p key={i} className="claim-item">{i + 1}. {c}</p>)
                : '(权利要求未抓取，点击"查看原文"获取)'}
            </div>
          )}
          {activeTab === 'citations' && (
            <div className="drawer-citations">
              <h4>引用专利 ({patent.citations?.length || 0})</h4>
              {patent.citations?.length ? patent.citations.map((c, i) => <div key={i}>{c}</div>) : '(无引用数据)'}
              <h4>被引专利 ({patent.cited_by?.length || 0})</h4>
              {patent.cited_by?.length ? patent.cited_by.map((c, i) => <div key={i}>{c}</div>) : '(无被引数据)'}
            </div>
          )}
          {activeTab === 'score' && breakdown && (
            <div className="drawer-score-detail">
              <pre>{JSON.stringify(breakdown, null, 2)}</pre>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}