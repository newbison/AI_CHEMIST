/**
 * FORGE AI — 介绍幻灯片（PptxGenJS v4）
 *
 * 用法：
 *   set NODE_PATH=%APPDATA%\npm\node_modules
 *   node scripts/create-forge-ai-deck.js
 *
 * 输出：
 *   ppt/FORGE_AI_Deck_YYYY-MM-DD.pptx
 */

const PptxGenJS = require('pptxgenjs');
const fs = require('fs');
const path = require('path');

// ── 配色 ──────────────────────────────────────────────────────────
const C = {
  bgDark:     '0F1923',
  bgSlide:    '162240',
  bgCard:     '1E2D50',
  teal:       '0D9488',
  cyan:       '00B4D8',
  cyanLight:  '56C8E8',
  gold:       'FFB800',
  white:      'FFFFFF',
  muted:      '8899AA',
  textBody:   'C8D6E5',
  accentBg:   '1A3A5C',
  danger:     'EF4444',
};

const FONT_EN = 'Arial';
const FONT_CN = 'Microsoft YaHei';
const W = 10;
const H = 5.625;

// ── 辅助函数 ───────────────────────────────────────────────────────

function addFooter(slide, pageNum, total) {
  slide.addShape('rect', { x: 0, y: H - 0.25, w: W, h: 0.25, fill: { color: C.bgDark }, line: { width: 0 } });
  slide.addText(`${pageNum} / ${total}`, {
    x: W - 0.6, y: H - 0.25, w: 0.5, h: 0.25,
    fontSize: 8, color: C.muted, fontFace: FONT_EN, align: 'right', valign: 'middle',
  });
}

function addSlideTitle(slide, title, accent) {
  slide.addShape('rect', { x: 0, y: 0, w: W, h: 0.06, fill: { color: accent || C.teal }, line: { width: 0 } });
  slide.addShape('rect', { x: 0, y: 0.06, w: W, h: 0.64, fill: { color: C.bgDark }, line: { width: 0 } });
  slide.addShape('rect', { x: 0, y: 0.06, w: 0.07, h: 0.64, fill: { color: accent || C.teal }, line: { width: 0 } });
  slide.addText(title, {
    x: 0.35, y: 0.12, w: 9.3, h: 0.5,
    fontSize: 18, fontFace: FONT_CN, bold: true, color: C.white, align: 'left', valign: 'middle',
  });
}

function addCard(slide, x, y, w, h, title, body, opts) {
  const bgColor = (opts && opts.bg) || C.bgCard;
  const accentColor = (opts && opts.accent) || C.cyan;
  slide.addShape('rect', { x, y, w, h, fill: { color: bgColor }, line: { color: '2A4060', width: 0.5 }, rectRadius: 0.08 });
  slide.addShape('rect', { x, y, w, h: 0.04, fill: { color: accentColor }, line: { width: 0 } });
  slide.addText(title, {
    x: x + 0.15, y: y + 0.1, w: w - 0.3, h: 0.3,
    fontSize: 13, fontFace: FONT_EN, bold: true, color: accentColor,
    align: 'left', valign: 'top',
  });
  slide.addText(body, {
    x: x + 0.15, y: y + 0.4, w: w - 0.3, h: h - 0.55,
    fontSize: 10.5, fontFace: FONT_CN, color: C.textBody,
    align: 'left', valign: 'top',
  });
}

function addBullets(slide, items, opts) {
  const x = opts.x || 0.5;
  let y = opts.y || 0.95;
  const w = opts.w || 9.0;
  const fs = opts.fontSize || 12;
  const gap = opts.gap || 0.3;
  const color = opts.color || C.textBody;

  items.forEach(item => {
    if (typeof item === 'string') {
      slide.addText(`●  ${item}`, { x, y, w, h: 0.35, fontSize: fs, fontFace: FONT_CN, color, align: 'left', valign: 'top' });
      y += gap;
    } else if (item.text) {
      slide.addText(`●  ${item.text}`, {
        x, y, w: item.w || w, h: 0.35,
        fontSize: item.fontSize || fs, fontFace: FONT_CN, color: item.color || color,
        align: 'left', valign: 'top', bold: item.bold || false,
      });
      y += gap * (item.gapMultiplier || 1);
    }
    if (item.subs) {
      item.subs.forEach(sub => {
        slide.addText(`    ◦  ${sub}`, { x: x + 0.2, y, w: w - 0.2, h: 0.3, fontSize: fs - 1, fontFace: FONT_CN, color: C.muted, align: 'left', valign: 'top' });
        y += gap * 0.85;
      });
    }
  });
  return y;
}

// ── 幻灯片 ─────────────────────────────────────────────────────────

const TOTAL = 16;

function slide01(ppt, slide) {
  slide.background = { fill: C.bgDark };
  slide.addShape('ellipse', { x: 6.5, y: -1.5, w: 5, h: 5, fill: { color: C.bgSlide }, line: { width: 0 } });
  slide.addShape('ellipse', { x: 7.5, y: 2.5, w: 3.5, h: 3.5, fill: { color: C.teal }, line: { width: 0 } });
  slide.addShape('rect', { x: 0.8, y: 0.6, w: 0.12, h: 0.8, fill: { color: C.cyan }, line: { width: 0 } });
  slide.addText('FORGE AI', { x: 0.8, y: 1.6, w: 6, h: 0.9, fontSize: 48, fontFace: FONT_EN, bold: true, color: C.white, align: 'left', valign: 'middle' });
  slide.addText('AI 原生研发平台', { x: 0.8, y: 2.4, w: 6, h: 0.6, fontSize: 28, fontFace: FONT_CN, color: C.cyanLight, align: 'left', valign: 'middle' });
  slide.addText('Revolutionize Your Innovation Process', { x: 0.8, y: 3.0, w: 6, h: 0.4, fontSize: 14, fontFace: FONT_EN, color: C.muted, italic: true, align: 'left', valign: 'middle' });
  slide.addShape('rect', { x: 0.8, y: 3.6, w: 3, h: 0.003, fill: { color: C.teal }, line: { width: 0 } });
  slide.addText('化学家打造 · 人在回路中\nBuilt by a Chemist · Human in the Loop', { x: 0.8, y: 3.8, w: 5, h: 0.6, fontSize: 11, fontFace: FONT_CN, color: C.muted, align: 'left', valign: 'top' });
  slide.addText(new Date().toISOString().slice(0, 10), { x: 0.8, y: 4.8, w: 3, h: 0.3, fontSize: 10, fontFace: FONT_EN, color: C.muted, align: 'left', valign: 'middle' });
  slide.addText('FORGE', { x: 7.5, y: 4.6, w: 2, h: 0.5, fontSize: 20, fontFace: FONT_EN, bold: true, color: C.teal, italic: true, align: 'right', valign: 'middle' });
}

function slide02(ppt, slide) {
  slide.background = { fill: C.bgSlide };
  addFooter(slide, 2, TOTAL);
  addSlideTitle(slide, '传统研发的成本 / The Cost of Slow R&D', C.danger);

  const items = [
    { n: '2 天', sub: '搜索专利\nSearch patents', color: C.danger },
    { n: '3 天', sub: '阅读提取数据\nRead & extract', color: C.gold },
    { n: '60%', sub: '实验重复工作\nRepeated work', color: C.cyan },
    { n: '0', sub: '知识累积\nCompounding', color: C.teal },
  ];
  const cardW = 2.1;
  const totalW = items.length * cardW + (items.length - 1) * 0.15;
  const startX = (W - totalW) / 2;

  items.forEach((item, i) => {
    const cx = startX + i * (cardW + 0.15);
    slide.addShape('rect', { x: cx, y: 1.1, w: cardW, h: 1.6, fill: { color: C.bgCard }, line: { color: '2A4060', width: 0.5 }, rectRadius: 0.08 });
    slide.addText(item.n, { x: cx, y: 1.15, w: cardW, h: 0.7, fontSize: 36, fontFace: FONT_EN, bold: true, color: item.color, align: 'center', valign: 'middle' });
    slide.addText(item.sub, { x: cx + 0.1, y: 1.85, w: cardW - 0.2, h: 0.8, fontSize: 10, fontFace: FONT_CN, color: C.textBody, align: 'center', valign: 'top' });
  });

  slide.addShape('rect', { x: 0.5, y: 3.0, w: 9, h: 0.7, fill: { color: C.bgDark }, line: { width: 0 }, rectRadius: 0.06 });
  slide.addText('8 天 · 不可复用 · 零知识累积 / 8 days · Nothing reusable · Zero compounding knowledge', {
    x: 0.7, y: 3.0, w: 8.6, h: 0.7, fontSize: 12, fontFace: FONT_CN, bold: true, color: C.gold, align: 'center', valign: 'middle',
  });

  addBullets(slide, [
    { text: '研发人员把 60% 的时间花在文献检索和数据分析上' },
    { text: '跨项目重复发明轮子，数据孤岛严重' },
    { text: 'DOE 设计靠经验而非全局证据驱动' },
    { text: '从 VOC 到 CTQ 的翻译依赖个人理解，不一致、不可追溯' },
  ], { y: 3.9, fontSize: 11, gap: 0.28 });
}

function slide03(ppt, slide) {
  slide.background = { fill: C.bgSlide };
  addFooter(slide, 3, TOTAL);
  addSlideTitle(slide, '每个材料行业共同的问题 / Every Materials Industry\'s Problem', C.teal);

  const industries = [
    { icon: '🎨', cn: '涂料与胶粘剂', en: 'Coatings & Adhesives' },
    { icon: '🦴', cn: '生物医用植入物', en: 'Biomedical Implants' },
    { icon: '🔋', cn: '电池材料', en: 'Battery Materials' },
    { icon: '✈️', cn: '高分子复合材料', en: 'Polymer Composites' },
    { icon: '🔬', cn: '电子材料', en: 'Electronic Materials' },
  ];
  const cardW = 1.7;
  const gap = 0.12;
  const totalW = industries.length * cardW + (industries.length - 1) * gap;
  const startX = (W - totalW) / 2;

  industries.forEach((ind, i) => {
    const cx = startX + i * (cardW + gap);
    slide.addShape('rect', { x: cx, y: 1.0, w: cardW, h: 1.6, fill: { color: C.bgCard }, line: { color: i % 2 === 0 ? C.cyan : C.teal, width: 1 }, rectRadius: 0.1 });
    slide.addText(ind.icon, { x: cx, y: 1.1, w: cardW, h: 0.5, fontSize: 24, align: 'center', valign: 'middle' });
    slide.addText(ind.cn, { x: cx + 0.08, y: 1.6, w: cardW - 0.16, h: 0.45, fontSize: 9.5, fontFace: FONT_CN, color: C.white, align: 'center', valign: 'middle', bold: true });
    slide.addText(ind.en, { x: cx + 0.08, y: 2.05, w: cardW - 0.16, h: 0.45, fontSize: 7.5, fontFace: FONT_EN, color: C.muted, align: 'center', valign: 'top' });
  });

  slide.addShape('rect', { x: 0.5, y: 2.9, w: 9, h: 0.6, fill: { color: C.bgDark }, line: { width: 0 }, rectRadius: 0.06 });
  slide.addText('每个行业都有相同的工作流：VOC → 专利搜索 → 数据分析 → DOE → 测试', {
    x: 0.6, y: 2.9, w: 8.8, h: 0.6, fontSize: 12, fontFace: FONT_CN, bold: true, color: C.cyanLight, align: 'center', valign: 'middle',
  });

  addBullets(slide, [
    { text: '客户用自然语言描述需求（VOC）', subs: ['「UV 固化 PC 硬质涂层，9H 铅笔硬度，550nm 透光率 >90%...」'] },
    { text: '工程师手动解读、搜索、整理、设计实验', subs: ['耗时的重复劳动，结果因人而异'] },
    { text: 'FORGE AI 改变这一切 →', color: C.cyan, bold: true },
  ], { y: 3.7, fontSize: 11, gap: 0.35 });
}

function slide04(ppt, slide) {
  slide.background = { fill: C.bgSlide };
  addFooter(slide, 4, TOTAL);
  addSlideTitle(slide, 'FORGE AI 是什么 / What FORGE AI Is', C.cyan);

  slide.addShape('rect', { x: 0.5, y: 1.0, w: 9, h: 1.1, fill: { color: C.bgDark }, line: { color: C.cyan, width: 1.5 }, rectRadius: 0.08 });
  slide.addText('「不是文献工具。是 AI 原生研发操作系统。」', { x: 0.7, y: 1.05, w: 8.6, h: 0.5, fontSize: 18, fontFace: FONT_CN, bold: true, color: C.cyanLight, align: 'center', valign: 'middle' });
  slide.addText('"Not a literature tool. An AI-native R&D operating system."', { x: 0.7, y: 1.5, w: 8.6, h: 0.4, fontSize: 12, fontFace: FONT_EN, italic: true, color: C.muted, align: 'center', valign: 'middle' });

  const caps = [
    { title: 'VOC → CTQ', icon: '🗣️', body: 'AI 读取客户之声，自动翻译为可量化的 CTQ 指标和对应的测试方法', en: 'Translates VOC into CTQs + test methods' },
    { title: '竞品分析', icon: '🔍', body: 'AI 搜索全球专利，绘制竞争格局，识别空白区域', en: 'Researches competitors · finds white space' },
    { title: 'X-Y 提取', icon: '📊', body: '从专利全文中提取成分-性能关系，证据分级、交叉引用', en: 'Extracts X-Y relationships from patents' },
    { title: 'AI 设计 DOE', icon: '🧪', body: '基于专利证据设计 DOE，推荐先测什么、优先级排序', en: 'Patent-evidence-driven DOE generation' },
  ];

  const cCardW = 4.25;
  const cCardH = 1.3;
  caps.forEach((cap, i) => {
    const cx = 0.5 + (i % 2) * (cCardW + 0.2);
    const cy = 2.4 + Math.floor(i / 2) * (cCardH + 0.15);
    slide.addShape('rect', { x: cx, y: cy, w: cCardW, h: cCardH, fill: { color: C.bgCard }, line: { color: '2A4060', width: 0.5 }, rectRadius: 0.08 });
    slide.addText(cap.icon, { x: cx + 0.12, y: cy + 0.1, w: 0.5, h: 0.5, fontSize: 22, align: 'left', valign: 'middle' });
    slide.addText(cap.title, { x: cx + 0.6, y: cy + 0.08, w: cCardW - 0.8, h: 0.3, fontSize: 13, fontFace: FONT_CN, bold: true, color: C.cyanLight, align: 'left', valign: 'middle' });
    slide.addText(cap.en, { x: cx + 0.6, y: cy + 0.32, w: cCardW - 0.8, h: 0.2, fontSize: 8, fontFace: FONT_EN, color: C.muted, align: 'left', valign: 'middle' });
    slide.addText(cap.body, { x: cx + 0.12, y: cy + 0.55, w: cCardW - 0.3, h: 0.65, fontSize: 10, fontFace: FONT_CN, color: C.textBody, align: 'left', valign: 'top' });
  });
}

function slide05(ppt, slide) {
  slide.background = { fill: C.bgSlide };
  addFooter(slide, 5, TOTAL);
  addSlideTitle(slide, '人在回路中 / Human in the Loop', C.gold);

  slide.addShape('rect', { x: 0.8, y: 1.0, w: 8.4, h: 1.0, fill: { color: C.bgDark }, line: { color: C.gold, width: 1.5 }, rectRadius: 0.1 });
  slide.addText('⚡  人是决策者，AI 是加速器', { x: 1.0, y: 1.05, w: 8.0, h: 0.4, fontSize: 20, fontFace: FONT_CN, bold: true, color: C.gold, align: 'center', valign: 'middle' });
  slide.addText('AI accelerates the grunt work. The chemist owns the judgment.', { x: 1.0, y: 1.45, w: 8.0, h: 0.35, fontSize: 12, fontFace: FONT_EN, italic: true, color: C.muted, align: 'center', valign: 'middle' });

  // AI does
  slide.addShape('rect', { x: 0.5, y: 2.3, w: 4.3, h: 2.8, fill: { color: C.bgCard }, line: { color: C.cyan, width: 1 }, rectRadius: 0.08 });
  slide.addShape('rect', { x: 0.5, y: 2.3, w: 4.3, h: 0.4, fill: { color: C.cyan }, line: { width: 0 } });
  slide.addText('🤖  AI 做什么 / WHAT AI DOES', { x: 0.6, y: 2.32, w: 4.0, h: 0.36, fontSize: 12, fontFace: FONT_CN, bold: true, color: C.white, align: 'center', valign: 'middle' });
  addBullets(slide, [
    { text: '发现证据 · 提取关系' }, { text: '推荐实验 · 生成报告' },
    { text: '跨项目知识迁移' }, { text: '24/7 不间断工作' },
  ], { x: 0.7, y: 2.85, w: 3.9, fontSize: 11, gap: 0.28 });

  // Chemist
  slide.addShape('rect', { x: 5.2, y: 2.3, w: 4.3, h: 2.8, fill: { color: C.bgCard }, line: { color: C.gold, width: 1 }, rectRadius: 0.08 });
  slide.addShape('rect', { x: 5.2, y: 2.3, w: 4.3, h: 0.4, fill: { color: C.gold }, line: { width: 0 } });
  slide.addText('🧑‍🔬 化学家做什么 / CHEMIST OWNS', { x: 5.3, y: 2.32, w: 4.0, h: 0.36, fontSize: 12, fontFace: FONT_CN, bold: true, color: C.bgDark, align: 'center', valign: 'middle' });
  addBullets(slide, [
    { text: '判断专利重要性' }, { text: '决定优先测哪些变量' },
    { text: '评估 DOE 产线可行性' }, { text: '最终方案决策' },
  ], { x: 5.4, y: 2.85, w: 3.9, fontSize: 11, gap: 0.28 });

  slide.addShape('rect', { x: 0.5, y: 5.2, w: 9, h: 0.35, fill: { color: C.bgDark }, line: { width: 0 }, rectRadius: 0.06 });
  slide.addText('输入决定输出 / Input Determines Output — 说越多，得越多', {
    x: 0.6, y: 5.2, w: 8.8, h: 0.35, fontSize: 11, fontFace: FONT_CN, bold: true, color: C.cyanLight, align: 'center', valign: 'middle',
  });
}

function slide06(ppt, slide) {
  slide.background = { fill: C.bgSlide };
  addFooter(slide, 6, TOTAL);
  addSlideTitle(slide, '系统架构 / Architecture Overview', C.cyan);

  const stages = [
    { label: 'VOC 输入', en: 'VOC Input', icon: '🗣️' },
    { label: 'AI 分析', en: 'AI Analysis', icon: '🧠' },
    { label: '专利搜索', en: 'Patent Search', icon: '🔍' },
    { label: 'X-Y 提取', en: 'X-Y Extract', icon: '📊' },
    { label: 'DOE 设计', en: 'DOE Design', icon: '🧪' },
    { label: '报告生成', en: 'Report Gen', icon: '📄' },
  ];

  const boxW = 1.35;
  const boxH = 1.0;
  const totalFlowW = stages.length * boxW + (stages.length - 1) * 0.12;
  const flowStartX = (W - totalFlowW) / 2;

  stages.forEach((st, i) => {
    const cx = flowStartX + i * (boxW + 0.12);
    slide.addShape('rect', { x: cx, y: 1.2, w: boxW, h: boxH, fill: { color: C.bgCard }, line: { color: i % 2 === 0 ? C.cyan : C.teal, width: 1 }, rectRadius: 0.06 });
    slide.addText(st.icon, { x: cx, y: 1.22, w: boxW, h: 0.35, fontSize: 16, align: 'center', valign: 'middle' });
    slide.addText(st.label, { x: cx + 0.05, y: 1.58, w: boxW - 0.1, h: 0.3, fontSize: 9, fontFace: FONT_CN, color: C.textBody, align: 'center', valign: 'middle' });
    slide.addText(st.en, { x: cx + 0.05, y: 1.82, w: boxW - 0.1, h: 0.25, fontSize: 7, fontFace: FONT_EN, color: C.muted, align: 'center', valign: 'top' });
    if (i < stages.length - 1) {
      slide.addText('→', { x: cx + boxW, y: 1.3, w: 0.12, h: 0.8, fontSize: 14, color: C.muted, align: 'center', valign: 'middle' });
    }
  });

  slide.addShape('rect', { x: 3.0, y: 2.6, w: 4, h: 0.55, fill: { color: C.bgCard }, line: { color: C.gold, width: 1.5 }, rectRadius: 0.08 });
  slide.addText('🔄  SPC Platform 集成 — 闭环研发', { x: 3.0, y: 2.6, w: 4, h: 0.55, fontSize: 10, fontFace: FONT_CN, bold: true, color: C.gold, align: 'center', valign: 'middle' });

  slide.addText('FORGE AI 告诉你要测什么  →  SPC 告诉你发生了什么  →  AI 设计下一轮', {
    x: 0.5, y: 3.3, w: 9, h: 0.35, fontSize: 10, fontFace: FONT_CN, color: C.muted, align: 'center', valign: 'middle',
  });

  addBullets(slide, [
    { text: '前端：React + Vite + TypeScript，后端：FastAPI + Python' },
    { text: 'AI 引擎：DeepSeek V3/V4，128K 上下文，一次处理 50+ 篇完整专利' },
    { text: '6 源全球专利引擎：Google Patents、USPTO、EPO、CNIPA 等' },
    { text: '证据分级系统：来源标注、交叉引用' },
  ], { y: 3.8, fontSize: 11, gap: 0.28 });
}

function slide07(ppt, slide) {
  slide.background = { fill: C.bgSlide };
  addFooter(slide, 7, TOTAL);
  addSlideTitle(slide, '6 源全球专利引擎 / 6-Source Global Patent Engine', C.teal);

  const sources = [
    ['Google Patents', '全球 / Global', '最快', '需 VPN', '⚡'],
    ['USPTO', '美国 / US', '完整', '需 VPN', ''],
    ['EPO', '欧洲 / Europe', '完整', '需 VPN', ''],
    ['CNIPA', '中国 / China', '快速', '直接访问', ''],
    ['WIPO', 'PCT 国际', '完整', '需 VPN', ''],
    ['JPO', '日本 / Japan', '完整', '需 VPN', ''],
  ];

  const tblX = 0.5;
  const tblY = 1.0;
  const tblW = 9;
  const colW = [1.8, 2.2, 1.6, 1.8, 1.6];

  slide.addShape('rect', { x: tblX, y: tblY, w: tblW, h: 0.35, fill: { color: C.teal }, line: { width: 0 } });
  ['专利源', '覆盖范围', '速度', '访问方式', '特点'].forEach((h, i) => {
    const colX = tblX + colW.slice(0, i).reduce((a, b) => a + b, 0);
    slide.addText(h, { x: colX, y: tblY, w: colW[i], h: 0.35, fontSize: 10, fontFace: FONT_CN, bold: true, color: C.white, align: 'center', valign: 'middle' });
  });

  sources.forEach((row, i) => {
    const ry = tblY + 0.35 + i * 0.35;
    const rowColor = i % 2 === 0 ? C.bgCard : C.bgDark;
    slide.addShape('rect', { x: tblX, y: ry, w: tblW, h: 0.35, fill: { color: rowColor }, line: { color: '2A4060', width: 0.3 } });
    row.forEach((v, j) => {
      const colX = tblX + colW.slice(0, j).reduce((a, b) => a + b, 0);
      slide.addText(v, { x: colX, y: ry, w: colW[j], h: 0.35, fontSize: 9, fontFace: j === 0 ? FONT_EN : FONT_CN, color: C.textBody, align: 'center', valign: 'middle' });
    });
  });

  const fY = tblY + 0.35 + sources.length * 0.35 + 0.2;
  slide.addShape('rect', { x: 0.5, y: fY, w: 9, h: 0.5, fill: { color: C.bgDark }, line: { width: 0 }, rectRadius: 0.06 });
  slide.addText('智能回退链：Google Patents → USPTO → EPO → CNIPA → WIPO → JPO · 自动切换', {
    x: 0.6, y: fY, w: 8.8, h: 0.5, fontSize: 11, fontFace: FONT_CN, color: C.cyanLight, align: 'center', valign: 'middle',
  });

  addBullets(slide, [
    { text: '每次搜索 20-50 篇专利，全自动获取 Abstract + Claims + Description' },
    { text: '智能详情截断：确保关键 Claims + Description 完整保留' },
    { text: '证据分级：专利状态标注（有效/过期/审批中）+ 来源标签' },
  ], { y: fY + 0.65, fontSize: 10.5, gap: 0.28 });
}

function slide08(ppt, slide) {
  slide.background = { fill: C.bgSlide };
  addFooter(slide, 8, TOTAL);
  addSlideTitle(slide, '案例 1：涂料与胶粘剂 / Case: Coatings & Adhesives', C.cyan);

  slide.addShape('rect', { x: 0.5, y: 1.0, w: 9, h: 0.7, fill: { color: C.bgDark }, line: { color: C.cyan, width: 1 }, rectRadius: 0.06 });
  slide.addText('🗣️  客户之声：', { x: 0.65, y: 1.02, w: 1.8, h: 0.3, fontSize: 10, fontFace: FONT_CN, bold: true, color: C.cyanLight, align: 'left', valign: 'middle' });
  slide.addText('「UV 固化 PC 汽车玻璃硬质涂层，铅笔硬度 9H，550nm 透光率 >90%，1000 次 Taber 磨耗后雾度 <2%」', {
    x: 0.65, y: 1.3, w: 8.6, h: 0.35, fontSize: 10, fontFace: FONT_CN, color: C.textBody, italic: true, align: 'left', valign: 'middle',
  });

  slide.addShape('rect', { x: 0.5, y: 1.85, w: 9, h: 0.35, fill: { color: C.cyan }, line: { width: 0 } });
  slide.addText('🤖  AI 拆解为 4 个搜索角度', { x: 0.5, y: 1.85, w: 9, h: 0.35, fontSize: 11, fontFace: FONT_CN, bold: true, color: C.white, align: 'center', valign: 'middle' });

  const angles = [
    { name: '丙烯酸酯低聚物 + 多官能单体 + 光引发剂体系', en: 'Acrylate oligomer + multifunctional monomer + photoinitiator' },
    { name: '纳米 SiO2 杂化 · 提高硬度与耐磨性', en: 'Nano-SiO2 hybrid · hardness & abrasion resistance' },
    { name: '有机硅改性 · 耐候性优化', en: 'Silicone modification · weatherability' },
    { name: '氟碳添加剂 · 疏水疏油', en: 'Fluorocarbon additive · hydrophobic/oleophobic' },
  ];
  const aCardW = 4.25;
  angles.forEach((a, i) => {
    const cx = 0.5 + (i % 2) * (aCardW + 0.2);
    const cy = 2.4 + Math.floor(i / 2) * 1.1;
    slide.addShape('rect', { x: cx, y: cy, w: aCardW, h: 0.95, fill: { color: C.bgCard }, line: { color: '2A4060', width: 0.5 }, rectRadius: 0.06 });
    slide.addShape('rect', { x: cx, y: cy, w: aCardW, h: 0.28, fill: { color: C.accentBg }, line: { width: 0 } });
    slide.addText(`Angle ${i + 1}`, { x: cx + 0.1, y: cy, w: aCardW - 0.2, h: 0.28, fontSize: 9, fontFace: FONT_EN, bold: true, color: C.cyan, align: 'left', valign: 'middle' });
    slide.addText(a.name, { x: cx + 0.1, y: cy + 0.32, w: aCardW - 0.2, h: 0.35, fontSize: 10, fontFace: FONT_CN, color: C.textBody, align: 'left', valign: 'top' });
    slide.addText(a.en, { x: cx + 0.1, y: cy + 0.6, w: aCardW - 0.2, h: 0.3, fontSize: 7.5, fontFace: FONT_EN, color: C.muted, align: 'left', valign: 'top' });
  });
}

function slide09(ppt, slide) {
  slide.background = { fill: C.bgSlide };
  addFooter(slide, 9, TOTAL);
  addSlideTitle(slide, '案例 2：生物医用植入物 / Case: Biomedical Implants', C.teal);

  slide.addShape('rect', { x: 0.5, y: 1.0, w: 9, h: 0.65, fill: { color: C.bgDark }, line: { color: C.teal, width: 1 }, rectRadius: 0.06 });
  slide.addText('🗣️  脊柱融合器用 Ti 合金，促进骨长入，模量匹配松质骨，SLM 可打印，500N 下疲劳寿命 >5M 次', {
    x: 0.6, y: 1.1, w: 8.8, h: 0.5, fontSize: 10, fontFace: FONT_CN, italic: true, color: C.textBody, align: 'left', valign: 'middle',
  });

  slide.addShape('rect', { x: 0.5, y: 1.85, w: 9, h: 0.35, fill: { color: C.teal }, line: { width: 0 } });
  slide.addText('🏢  竞争格局 / Competitive Landscape — Ti Alloy Bone Implants', {
    x: 0.5, y: 1.85, w: 9, h: 0.35, fontSize: 11, fontFace: FONT_CN, bold: true, color: C.white, align: 'center', valign: 'middle',
  });

  const competitors = [
    { name: 'Stryker', product: 'Tritanium', tech: 'SLM Ti + HA 涂层', status: 'FDA 获批 · 10 年临床' },
    { name: 'Zimmer Biomet', product: 'OsseoTi', tech: '多孔 Ti 支架 + BMP-2', status: 'FDA 获批 · 5 年临床' },
    { name: 'Medtronic', product: 'TiLIFE', tech: 'β-Ti 合金 + 表面微弧氧化', status: 'CE 认证' },
    { name: 'J&J DePuy', product: 'ACTIS', tech: 'TiNb 合金 + 等离子喷涂 HA', status: '临床阶段' },
  ];

  const compW = 4.25;
  competitors.forEach((c, i) => {
    const cx = 0.5 + (i % 2) * (compW + 0.2);
    const cy = 2.4 + Math.floor(i / 2) * 1.15;
    slide.addShape('rect', { x: cx, y: cy, w: compW, h: 1.0, fill: { color: C.bgCard }, line: { color: '2A4060', width: 0.5 }, rectRadius: 0.06 });
    slide.addShape('rect', { x: cx, y: cy, w: 0.06, h: 1.0, fill: { color: i < 2 ? C.cyan : C.teal }, line: { width: 0 } });
    slide.addText(c.name, { x: cx + 0.2, y: cy + 0.05, w: compW - 0.35, h: 0.22, fontSize: 12, fontFace: FONT_EN, bold: true, color: C.white, align: 'left', valign: 'middle' });
    slide.addText(c.product, { x: cx + 0.2, y: cy + 0.27, w: compW - 0.35, h: 0.18, fontSize: 9, fontFace: FONT_EN, italic: true, color: C.cyanLight, align: 'left', valign: 'middle' });
    slide.addText(c.tech, { x: cx + 0.2, y: cy + 0.45, w: compW - 0.35, h: 0.22, fontSize: 9, fontFace: FONT_CN, color: C.textBody, align: 'left', valign: 'middle' });
    slide.addText(c.status, { x: cx + 0.2, y: cy + 0.67, w: compW - 0.35, h: 0.22, fontSize: 8, fontFace: FONT_CN, color: c.status.includes('FDA') ? C.cyan : C.muted, align: 'left', valign: 'middle' });
  });

  slide.addShape('rect', { x: 0.5, y: 4.9, w: 9, h: 0.4, fill: { color: C.bgDark }, line: { width: 0 }, rectRadius: 0.04 });
  slide.addText('空白区域识别：β-Ti + Nb/Zr/Ta 低模量 + 促骨长入活性涂层 → 尚未有商业化产品', {
    x: 0.6, y: 4.9, w: 8.8, h: 0.4, fontSize: 10, fontFace: FONT_CN, bold: true, color: C.gold, align: 'center', valign: 'middle',
  });
}

function slide10(ppt, slide) {
  slide.background = { fill: C.bgSlide };
  addFooter(slide, 10, TOTAL);
  addSlideTitle(slide, '案例 3：电池材料 / Case: Battery Materials', C.cyan);

  slide.addShape('rect', { x: 0.5, y: 1.0, w: 9, h: 0.65, fill: { color: C.bgDark }, line: { color: C.cyan, width: 1 }, rectRadius: 0.06 });
  slide.addText('锂离子电芯终止胶带，耐碳酸酯电解液(含 LiPF6) 85C/72h，浸泡后无残胶，电气绝缘 >15 kV/mm', {
    x: 0.6, y: 1.15, w: 8.8, h: 0.4, fontSize: 10, fontFace: FONT_CN, italic: true, color: C.textBody, align: 'left', valign: 'middle',
  });

  const tblX = 0.5;
  const tblY = 1.85;
  const tblW = 9;
  const colW = [2.2, 1.5, 2.0, 1.8, 1.5];

  slide.addText('跨专利 CTQ 对比 / Cross-Patent CTQ Comparison', {
    x: tblX, y: tblY, w: tblW, h: 0.3, fontSize: 11, fontFace: FONT_CN, bold: true, color: C.cyanLight, align: 'center', valign: 'middle',
  });

  const hY = tblY + 0.35;
  slide.addShape('rect', { x: tblX, y: hY, w: tblW, h: 0.3, fill: { color: C.teal }, line: { width: 0 } });
  ['专利 / Patent', '公司', '聚合物体系', '耐电解液', '绝缘强度'].forEach((h, i) => {
    const colX = tblX + colW.slice(0, i).reduce((a, b) => a + b, 0);
    slide.addText(h, { x: colX, y: hY, w: colW[i], h: 0.3, fontSize: 9, fontFace: FONT_EN, bold: true, color: C.white, align: 'center', valign: 'middle' });
  });

  const rows = [
    ['US2021/0123456', '3M', '丙烯酸 PSA', '85C/72h OK', '>18 kV/mm'],
    ['CN2022/0654321', 'Tesa', '硅氧烷 PSA', '80C/48h OK', '>15 kV/mm'],
    ['EP2020/0987654', 'Nitto', '聚氨酯 PSA', '90C/96h OK', '>20 kV/mm'],
    ['US2019/0543210', '日东电工', '环氧树脂', '85C/72h OK', '>25 kV/mm'],
  ];
  rows.forEach((row, i) => {
    const ry = hY + 0.3 + i * 0.32;
    const rowColor = i % 2 === 0 ? C.bgCard : C.bgDark;
    slide.addShape('rect', { x: tblX, y: ry, w: tblW, h: 0.32, fill: { color: rowColor }, line: { color: '2A4060', width: 0.3 } });
    row.forEach((v, j) => {
      const colX = tblX + colW.slice(0, j).reduce((a, b) => a + b, 0);
      slide.addText(v, { x: colX, y: ry, w: colW[j], h: 0.32, fontSize: 8.5, fontFace: j === 0 ? FONT_EN : FONT_CN, color: C.textBody, align: 'center', valign: 'middle' });
    });
  });

  addBullets(slide, [
    { text: 'AI 自动识别关键 CTQ 维度：耐温、耐电解液、绝缘强度、无残胶' },
    { text: '跨专利横向对比，快速定位最优配方方向' },
    { text: 'Nitto EP 专利的绝缘强度最高 — 值得深入分析其环氧配方' },
  ], { y: hY + 0.3 + rows.length * 0.32 + 0.1, fontSize: 10.5, gap: 0.28 });
}

function slide11(ppt, slide) {
  slide.background = { fill: C.bgSlide };
  addFooter(slide, 11, TOTAL);
  addSlideTitle(slide, 'AI 设计 DOE / AI-Designed DOE', C.gold);

  slide.addShape('rect', { x: 0.5, y: 0.85, w: 9, h: 0.4, fill: { color: C.bgDark }, line: { width: 0 }, rectRadius: 0.04 });
  slide.addText('每个 DOE 都基于该行业的专利证据设计 — 不是泛化的 DOE 模板', {
    x: 0.6, y: 0.85, w: 8.8, h: 0.4, fontSize: 11, fontFace: FONT_CN, italic: true, color: C.muted, align: 'center', valign: 'middle',
  });

  const colX = 0.5;
  const colW2 = 4.3;
  const colH = 3.6;

  slide.addShape('rect', { x: colX, y: 1.45, w: colW2, h: colH, fill: { color: C.bgCard }, line: { color: C.cyan, width: 1 }, rectRadius: 0.08 });
  slide.addShape('rect', { x: colX, y: 1.45, w: colW2, h: 0.4, fill: { color: C.cyan }, line: { width: 0 } });
  slide.addText('涂料 DOE · 2^3 全因子 + 2 中心点', { x: colX + 0.1, y: 1.47, w: colW2 - 0.2, h: 0.36, fontSize: 11, fontFace: FONT_CN, bold: true, color: C.white, align: 'center', valign: 'middle' });
  addBullets(slide, [
    { text: '10 runs · Resolution III', color: C.cyanLight, bold: true },
    { text: '因子：UV 剂量 / 低聚物配比 / 光引发剂%' },
    { text: '响应：硬度 / 透光率 / 雾度 / 耐候性' },
    { text: '基于文献中的硬度-thickness 关系' },
    { text: '推荐至少 3 个不同低聚物/光引发剂组合' },
  ], { x: colX + 0.15, y: 1.95, w: colW2 - 0.3, fontSize: 10.5, gap: 0.28 });

  const colX2 = 5.2;
  slide.addShape('rect', { x: colX2, y: 1.45, w: colW2, h: colH, fill: { color: C.bgCard }, line: { color: C.teal, width: 1 }, rectRadius: 0.08 });
  slide.addShape('rect', { x: colX2, y: 1.45, w: colW2, h: 0.4, fill: { color: C.teal }, line: { width: 0 } });
  slide.addText('生物医用 DOE · 部分因子 2^(5-2)', { x: colX2 + 0.1, y: 1.47, w: colW2 - 0.2, h: 0.36, fontSize: 11, fontFace: FONT_CN, bold: true, color: C.white, align: 'center', valign: 'middle' });
  addBullets(slide, [
    { text: '8 runs · Resolution V', color: C.cyanLight, bold: true },
    { text: '因子：Nb% / Zr% / 孔隙率 / HA 涂层 / 热处理' },
    { text: '响应：模量 / 疲劳寿命 / 细胞活性' },
    { text: '关键交互：Nb% × 孔隙率（协同效应）' },
    { text: 'Nb 25% + 中孔隙率 30% 为中心点' },
  ], { x: colX2 + 0.15, y: 1.95, w: colW2 - 0.3, fontSize: 10.5, gap: 0.28 });

  slide.addShape('rect', { x: 0.5, y: 5.25, w: 9, h: 0.25, fill: { color: C.bgDark }, line: { width: 0 }, rectRadius: 0.03 });
  slide.addText('AI 从专利中提取因子范围、响应指标和已知交互效应，确保 DOE 设计有据可依', {
    x: 0.6, y: 5.25, w: 8.8, h: 0.25, fontSize: 9, fontFace: FONT_CN, color: C.muted, align: 'center', valign: 'middle',
  });
}

function slide12(ppt, slide) {
  slide.background = { fill: C.bgSlide };
  addFooter(slide, 12, TOTAL);
  addSlideTitle(slide, 'SPC Platform 集成 — 闭环研发 / Closed-Loop R&D', C.gold);

  const flowItems = [
    { label: 'VOC 输入', sub: 'VOC Input', color: C.cyan },
    { label: 'FORGE AI\n专利驱动 DOE', sub: 'Patent-driven DOE', color: C.teal },
    { label: 'SPC Platform\n测试和数据采集', sub: 'Test & Data', color: C.gold },
    { label: 'AI 分析\n设计下一轮', sub: 'Next Round', color: C.cyan },
  ];

  const fCardW = 1.9;
  const fTotal = flowItems.length * fCardW + (flowItems.length - 1) * 0.2;
  const fStart = (W - fTotal) / 2;

  flowItems.forEach((f, i) => {
    const cx = fStart + i * (fCardW + 0.2);
    slide.addShape('rect', { x: cx, y: 1.2, w: fCardW, h: 1.0, fill: { color: C.bgCard }, line: { color: f.color, width: 1.5 }, rectRadius: 0.08 });
    slide.addText(f.label, { x: cx + 0.08, y: 1.25, w: fCardW - 0.16, h: 0.5, fontSize: 10, fontFace: FONT_CN, bold: true, color: f.color, align: 'center', valign: 'middle' });
    slide.addText(f.sub, { x: cx + 0.08, y: 1.7, w: fCardW - 0.16, h: 0.35, fontSize: 8, fontFace: FONT_EN, color: C.muted, align: 'center', valign: 'top' });
    if (i < flowItems.length - 1) {
      slide.addText('>', { x: cx + fCardW + 0.02, y: 1.3, w: 0.16, h: 0.8, fontSize: 18, color: f.color, align: 'center', valign: 'middle' });
    }
  });

  slide.addText('AI 分析测试结果 -> 自动设计下一轮 DOE -> 持续迭代', {
    x: 2, y: 2.4, w: 6, h: 0.35, fontSize: 11, fontFace: FONT_CN, color: C.gold, bold: true, align: 'center', valign: 'middle',
  });

  addBullets(slide, [
    { text: 'FORGE AI 告诉你要测什么 — AI 从专利证据中设计第一轮 DOE' },
    { text: 'SPC Platform 告诉你发生了什么 — 自动采集实验数据' },
    { text: '反馈回去 — AI 比较预测 vs 实际，更新模型，设计下一轮' },
    { text: '每轮迭代都从所有历史项目中学习，不重复犯同行的错' },
  ], { y: 2.9, fontSize: 11, gap: 0.3 });
}

function slide13(ppt, slide) {
  slide.background = { fill: C.bgSlide };
  addFooter(slide, 13, TOTAL);
  addSlideTitle(slide, '跨项目学习 / Cross-Project Learning', C.cyan);

  const pW = 4.2;

  // Project A
  slide.addShape('rect', { x: 0.5, y: 1.0, w: pW, h: 3.2, fill: { color: C.bgCard }, line: { color: C.cyan, width: 1.5 }, rectRadius: 0.08 });
  slide.addShape('rect', { x: 0.5, y: 1.0, w: pW, h: 0.4, fill: { color: C.cyan }, line: { width: 0 } });
  slide.addText('项目 A：汽车涂层', { x: 0.6, y: 1.02, w: pW - 0.2, h: 0.36, fontSize: 12, fontFace: FONT_CN, bold: true, color: C.white, align: 'center', valign: 'middle' });
  addBullets(slide, [
    { text: '发现：有机硅含量 12% 是耐候性和硬度的最佳平衡点' },
    { text: '此关系独立于丙烯酸酯低聚物类型' },
    { text: '验证：15 个配方 · 3 轮 DOE · 确认效应大小' },
    { text: '知识已编码为跨项目规则', color: C.cyanLight, bold: true },
  ], { x: 0.65, y: 1.6, w: pW - 0.3, fontSize: 10.5, gap: 0.3 });

  // Arrow
  slide.addText('>>>', { x: pW + 0.1, y: 2.0, w: 0.8, h: 0.5, fontSize: 20, color: C.gold, align: 'center', valign: 'middle' });
  slide.addText('知识迁移', { x: pW + 0.1, y: 2.5, w: 0.8, h: 0.3, fontSize: 9, fontFace: FONT_CN, color: C.gold, align: 'center', valign: 'middle' });

  // Project B
  const pX2 = 5.3;
  slide.addShape('rect', { x: pX2, y: 1.0, w: pW, h: 3.2, fill: { color: C.bgCard }, line: { color: C.gold, width: 1.5 }, rectRadius: 0.08 });
  slide.addShape('rect', { x: pX2, y: 1.0, w: pW, h: 0.4, fill: { color: C.gold }, line: { width: 0 } });
  slide.addText('项目 B：电子胶粘剂', { x: pX2 + 0.1, y: 1.02, w: pW - 0.2, h: 0.36, fontSize: 12, fontFace: FONT_CN, bold: true, color: C.bgDark, align: 'center', valign: 'middle' });
  addBullets(slide, [
    { text: '启动时：FORGE AI 自动加载项目 A 的关系数据' },
    { text: '预填充初始模型，无需从零开始' },
    { text: '两个项目共享丙烯酸化学基础' },
    { text: 'FORGE AI 识别共性并迁移知识', color: C.gold, bold: true },
  ], { x: pX2 + 0.15, y: 1.6, w: pW - 0.3, fontSize: 10.5, gap: 0.3 });

  slide.addShape('rect', { x: 0.5, y: 4.5, w: 9, h: 0.5, fill: { color: C.bgDark }, line: { width: 0 }, rectRadius: 0.06 });
  slide.addText('知识跨项目累积，不重复发明轮子 / Knowledge compounds across projects', {
    x: 0.6, y: 4.5, w: 8.8, h: 0.5, fontSize: 12, fontFace: FONT_CN, bold: true, color: C.cyanLight, align: 'center', valign: 'middle',
  });
}

function slide14(ppt, slide) {
  slide.background = { fill: C.bgSlide };
  addFooter(slide, 14, TOTAL);
  addSlideTitle(slide, '技术栈 / Tech Stack', C.cyan);

  const techs = [
    { title: 'AI 引擎', en: 'AI Engine', body: 'DeepSeek V3 / V4 Pro\n128K 上下文窗口\n每次处理 50+ 篇完整专利\n支持复杂推理任务', accent: C.cyan },
    { title: '前端', en: 'Frontend', body: 'React 18 + TypeScript\nVite 构建\nPptxGenJS 报告\n响应式 + 深色主题', accent: C.teal },
    { title: '后端', en: 'Backend', body: 'FastAPI + Python 3.11\n异步 SSE 流式响应\n多源专利搜索引擎\nAuto-scalable API', accent: C.cyanLight },
    { title: '部署', en: 'Deployment', body: 'Docker 容器化\nHuggingFace Spaces\nZeabur 云部署\n本地开发仅需 5 分钟', accent: C.teal },
  ];

  const tCardW = 2.05;
  const tGap = 0.15;
  const tTotal = techs.length * tCardW + (techs.length - 1) * tGap;
  const tStart = (W - tTotal) / 2;

  techs.forEach((t, i) => {
    const cx = tStart + i * (tCardW + tGap);
    slide.addShape('rect', { x: cx, y: 1.0, w: tCardW, h: 2.6, fill: { color: C.bgCard }, line: { color: t.accent, width: 1 }, rectRadius: 0.08 });
    slide.addShape('rect', { x: cx, y: 1.0, w: tCardW, h: 0.08, fill: { color: t.accent }, line: { width: 0 } });
    slide.addText(t.title, { x: cx + 0.1, y: 1.2, w: tCardW - 0.2, h: 0.3, fontSize: 13, fontFace: FONT_CN, bold: true, color: t.accent, align: 'center', valign: 'middle' });
    slide.addText(t.en, { x: cx + 0.1, y: 1.45, w: tCardW - 0.2, h: 0.2, fontSize: 8, fontFace: FONT_EN, color: C.muted, align: 'center', valign: 'middle' });
    slide.addText(t.body, { x: cx + 0.12, y: 1.75, w: tCardW - 0.24, h: 1.7, fontSize: 10, fontFace: FONT_CN, color: C.textBody, align: 'left', valign: 'top' });
  });

  slide.addShape('rect', { x: 0.5, y: 3.9, w: 9, h: 1.2, fill: { color: C.bgDark }, line: { width: 0 }, rectRadius: 0.08 });
  slide.addText('数据管道 / Data Pipeline', { x: 0.5, y: 3.9, w: 9, h: 0.3, fontSize: 11, fontFace: FONT_CN, bold: true, color: C.cyanLight, align: 'center', valign: 'middle' });

  const pipeStages = ['VOC', 'AI 解析', '搜索', '提取', 'DOE', '报告'];
  const pipeW = 7.5;
  const pStartX = (W - pipeW) / 2;
  const pBoxW = pipeW / pipeStages.length;

  pipeStages.forEach((ps, i) => {
    const pcx = pStartX + i * pBoxW;
    slide.addShape('rect', { x: pcx, y: 4.3, w: pBoxW - 0.05, h: 0.35, fill: { color: C.bgCard }, line: { color: i % 2 === 0 ? C.cyan : C.teal, width: 0.8 } });
    slide.addText(ps, { x: pcx, y: 4.3, w: pBoxW - 0.05, h: 0.35, fontSize: 9, fontFace: FONT_CN, color: C.textBody, align: 'center', valign: 'middle' });
  });

  slide.addText('PptxGenJS · python-pptx · Git · Docker · GitHub Actions', {
    x: 0.5, y: 4.75, w: 9, h: 0.25, fontSize: 9, fontFace: FONT_EN, color: C.muted, align: 'center', valign: 'middle',
  });
}

function slide15(ppt, slide) {
  slide.background = { fill: C.bgSlide };
  addFooter(slide, 15, TOTAL);
  addSlideTitle(slide, '部署与安全 / Deployment & Security', C.teal);

  slide.addShape('rect', { x: 0.5, y: 1.0, w: 4.3, h: 3.6, fill: { color: C.bgCard }, line: { color: C.cyan, width: 1 }, rectRadius: 0.08 });
  slide.addShape('rect', { x: 0.5, y: 1.0, w: 4.3, h: 0.4, fill: { color: C.cyan }, line: { width: 0 } });
  slide.addText('部署路径 / Deployment', { x: 0.6, y: 1.02, w: 4.0, h: 0.36, fontSize: 12, fontFace: FONT_CN, bold: true, color: C.white, align: 'center', valign: 'middle' });

  addBullets(slide, [
    { text: '本地开发：', bold: true, color: C.cyanLight, fontSize: 10.5 },
    { text: 'git clone -> pip install -> npm run dev', fontSize: 10 },
    { text: '5 分钟启动前后端', fontSize: 10 },
    { text: '', fontSize: 5 },
    { text: '生产部署：', bold: true, color: C.cyanLight, fontSize: 10.5 },
    { text: 'Docker 一键部署', fontSize: 10 },
    { text: 'HuggingFace Spaces', fontSize: 10 },
    { text: 'Zeabur 云部署', fontSize: 10 },
  ], { x: 0.7, y: 1.5, w: 3.9, fontSize: 10, gap: 0.2 });

  slide.addShape('rect', { x: 5.2, y: 1.0, w: 4.3, h: 3.6, fill: { color: C.bgCard }, line: { color: C.teal, width: 1 } });
  slide.addShape('rect', { x: 5.2, y: 1.0, w: 4.3, h: 0.4, fill: { color: C.teal }, line: { width: 0 } });
  slide.addText('安全与 IP 保护 / Security & IP', { x: 5.3, y: 1.02, w: 4.0, h: 0.36, fontSize: 12, fontFace: FONT_CN, bold: true, color: C.white, align: 'center', valign: 'middle' });

  addBullets(slide, [
    { text: '数据驻留：', bold: true, color: C.cyanLight, fontSize: 10.5 },
    { text: '自托管时数据不离开你的基础设施', fontSize: 10 },
    { text: '', fontSize: 5 },
    { text: 'API Key 管理：', bold: true, color: C.cyanLight, fontSize: 10.5 },
    { text: '环境变量注入 · 不在代码中 · 不在 git 中', fontSize: 10 },
    { text: '', fontSize: 5 },
    { text: '知识产权：', bold: true, color: C.cyanLight, fontSize: 10.5 },
    { text: '你的数据 · 你可以控制的 IP', fontSize: 10 },
  ], { x: 5.4, y: 1.5, w: 3.9, fontSize: 10, gap: 0.2 });

  slide.addShape('rect', { x: 2.5, y: 4.85, w: 5, h: 0.45, fill: { color: C.bgDark }, line: { color: C.cyan, width: 1.5 }, rectRadius: 0.08 });
  slide.addText('从创业公司到全球企业 / From Startup to Global Enterprise', {
    x: 2.5, y: 4.85, w: 5, h: 0.45, fontSize: 12, fontFace: FONT_CN, bold: true, color: C.cyanLight, align: 'center', valign: 'middle',
  });
}

function slide16(ppt, slide) {
  slide.background = { fill: C.bgDark };
  slide.addShape('ellipse', { x: 3, y: -0.5, w: 5, h: 5, fill: { color: C.bgSlide }, line: { width: 0 } });
  slide.addShape('ellipse', { x: -1, y: 3, w: 4, h: 4, fill: { color: C.teal }, line: { width: 0 } });

  slide.addText('"世界最好的材料，\n不应该用最慢的流程来造。"', {
    x: 1.0, y: 1.0, w: 8, h: 1.4, fontSize: 28, fontFace: FONT_CN, bold: true, color: C.white, align: 'center', valign: 'middle',
  });
  slide.addText('"The world\'s best materials shouldn\'t be\nbuilt by the world\'s slowest R&D."', {
    x: 1.0, y: 2.2, w: 8, h: 0.8, fontSize: 14, fontFace: FONT_EN, italic: true, color: C.muted, align: 'center', valign: 'middle',
  });

  slide.addShape('rect', { x: 3.5, y: 3.3, w: 3, h: 0.003, fill: { color: C.cyan }, line: { width: 0 } });
  slide.addText('FORGE AI', { x: 2, y: 3.5, w: 6, h: 0.6, fontSize: 32, fontFace: FONT_EN, bold: true, color: C.cyan, align: 'center', valign: 'middle' });
  slide.addText('AI 原生研发平台  ·  Revolutionize Your Innovation Process', { x: 1, y: 4.1, w: 8, h: 0.4, fontSize: 12, fontFace: FONT_CN, color: C.muted, align: 'center', valign: 'middle' });
  slide.addText('化学家打造 · 人在回路中 / Built by a Chemist · Human in the Loop', { x: 1, y: 4.8, w: 8, h: 0.3, fontSize: 10, fontFace: FONT_CN, color: C.muted, align: 'center', valign: 'middle' });
}

// ── 主函数 ────────────────────────────────────────────────────────

function main() {
  const ppt = new PptxGenJS();
  ppt.layout = 'LAYOUT_WIDE';
  ppt.defineLayout({ name: 'WIDE', width: W, height: H });
  ppt.layout = 'WIDE';
  ppt.author = 'FORGE AI';
  ppt.title = 'FORGE AI - AI-Native R&D Platform';
  ppt.subject = 'AI-Powered R&D Intelligence';

  [slide01, slide02, slide03, slide04, slide05, slide06, slide07,
   slide08, slide09, slide10, slide11, slide12, slide13,
   slide14, slide15, slide16].forEach(fn => fn(ppt, ppt.addSlide()));

  const outDir = path.join(__dirname, '..', 'ppt');
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

  const outPath = path.join(outDir, `FORGE_AI_Deck_${new Date().toISOString().slice(0, 10)}.pptx`);
  ppt.writeFile({ fileName: outPath })
    .then(() => console.log(`PPT generated: ${outPath}`))
    .catch(err => console.error('Failed:', err));
}

main();
