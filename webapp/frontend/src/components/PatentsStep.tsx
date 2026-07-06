import { useState } from 'react'
import { T } from '../i18n'
import type { Lang } from '../i18n'
import type { Patent, SearchStrategy } from '../types'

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

  function toggle(p: Patent) {
    if (selectedSet.has(p.patent_number)) {
      onSelectedChange(selected.filter((s) => s.patent_number !== p.patent_number))
    } else {
      onSelectedChange([...selected, p])
    }
  }

  const top8Nums = new Set(patents.slice(0, 8).map((p) => p.patent_number))
  const isTop8Selected =
    selected.length === Math.min(8, patents.length) &&
    selected.every((p) => top8Nums.has(p.patent_number))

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

  const REAL_SOURCES = new Set(['local_cache', 'uspto_patentsview', 'google_patents'])
  function sourceBadge(src: string): { label: string; cls: string } {
    if (src === 'llm_generated' || src === 'llm') {
      return { label: '⚠ AI Generated · Unverified', cls: 'badge-fabricated' }
    }
    if (REAL_SOURCES.has(src)) {
      return { label: '✓ Real Search', cls: 'badge-real' }
    }
    return { label: src || 'Unknown', cls: 'badge-unknown' }
  }

  return (
    <div className="step-container">
      <div className="step-hero">
        <h1 className="hero-title">{T.patentsTitle[lang]}</h1>
        <p className="hero-sub">{T.patentsSub[lang]} {patents.length}</p>
      </div>

      <div className="voc-recap">
        <span className="recap-label">{T.patentsVocLabel[lang]}:</span>
        <span className="recap-text">{voc.slice(0, 120)}{voc.length > 120 ? '...' : ''}</span>
      </div>

      {strategies.length > 0 && (
        <div className="strategies-block">
          <div className="strategies-title">{T.patentsStrategiesTitle[lang]}</div>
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
            {isTop8Selected ? '✅ ' + T.patentsTop8Selected[lang] : '⭐ ' + T.patentsSelectTop8[lang]}
          </button>
          <button
            className={`ghost-btn ${isAllSelected ? 'ghost-btn-active' : 'primary-ghost'}`}
            onClick={selectAll}
            disabled={isAllSelected}
          >
            {isAllSelected ? '✅ ' + T.patentsAllSelected[lang] + ' (' + patents.length + ')' : '☑ ' + T.patentsSelectAll[lang] + ' (' + patents.length + ')'}
          </button>
          <button className="ghost-btn" onClick={clearAll}>{T.patentsClear[lang]}</button>
          <span className="patent-count">
            {T.patentsSelected[lang]} <strong>{selected.length}</strong> / {patents.length}
          </span>
        </div>
        <div className="patent-quick-nav">
          <button className="ghost-btn home-btn" onClick={onHome}>{T.patentsHome[lang]}</button>
          <button className="primary-btn" onClick={onGenerate} disabled={selected.length === 0}>
            {T.patentsGenerate[lang]} ({selected.length}) →
          </button>
        </div>
      </div>

      <div className="patent-list">
        {patents.map((p, i) => {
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
                <h3 className="patent-title">{p.title || '(no title)'}</h3>
                <p className="patent-assignee">{p.assignee || '(no assignee)'}</p>
                <p className="patent-snippet">{p.snippet || '(no abstract)'}</p>
                {p.url && (
                  <a href={p.url} target="_blank" rel="noopener noreferrer" className="patent-link" onClick={(e) => e.stopPropagation()}>
                    {T.patentsViewOriginal[lang]}
                  </a>
                )}
              </div>
            </div>
          )
        })}
      </div>

      <div className="step-nav">
        <div className="step-nav-left">
          <button className="ghost-btn" onClick={onBack}>{T.patentsBack[lang]}</button>
          <button className="ghost-btn home-btn" onClick={onHome}>{T.patentsHome[lang]}</button>
        </div>
        <button className="primary-btn" onClick={onGenerate} disabled={selected.length === 0}>
          {T.patentsGenerate[lang]} ({selected.length}) →
        </button>
      </div>
    </div>
  )
}
