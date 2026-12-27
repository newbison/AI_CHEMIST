import type { Lang } from "./i18n";

/**
 * VOC 示例池（屏 1 的"示例 VOC"，点击填入），中英双语。
 * 包含真值库已覆盖的四个主题（锂电池终止胶带 / 可降解压敏胶带 / Solventum CHG 凝胶敷料 / Solventum 负压伤口治疗 NPWT）与若干未覆盖主题，
 * 未覆盖主题会如实落到空态（系统不会用 AI 编造专利）。
 */
export const SAMPLE_VOCS: readonly string[] = [
  "锂电池电芯终止胶带：耐电解液（碳酸酯类，含 LiPF6）85°C/72h 浸泡后不脱落、不溶胀、无残胶，电气绝缘可靠，易撕定位、不起翘。",
  "可降解压敏胶带：胶带与胶黏剂均可在土壤/堆肥环境中生物降解，180 天降解率 ≥ 90%，初粘与持粘满足包装封箱，基材可选 PLA/PBAT 或纸质。",
  "柔性 OLED 显示屏用透明导电薄膜：透光率 ≥ 88%（550nm），方阻 ≤ 50Ω/□，1000 次弯折（R=3mm）后电阻变化率 < 10%，耐 150°C/1000h。",
  "氢燃料电池质子交换膜：80°C、100% RH 下质子电导率 ≥ 0.1 S/cm，气体渗透率 < 10⁻⁸，厚度 10–20μm 且均匀，Fenton 测试 ≥ 100h，强度 ≥ 30MPa。",
  "陶瓷基板高导热封装材料：热导率 ≥ 20 W/m·K，热膨胀系数 6–8 ppm/°C（匹配 Si），击穿场强 ≥ 15 kV/mm，-55~150°C 冷热冲击 1000 次无开裂。",
  "海洋工程钢管环氧防腐涂层：耐盐雾 ≥ 3000h 无起泡，附着力 ≥ 8MPa，耐阴极剥离（48V, 25°C, 30d）半径 < 8mm，干膜 300–500μm，可无气喷涂。",
  "生物基热熔胶：生物基碳含量 ≥ 50%，软化点 95–115°C，180°C 熔融粘度 2000–4000 mPa·s，对纸/铝箔剥离强度 ≥ 8 N/25mm，耐 60°C/7d 不蠕变。",
  "医用可吸收缝合线涂层：可吸收聚乳酸线体表面涂覆润滑涂层，缝合时摩擦系数降低 ≥ 40%，28 天体内吸收率 ≥ 90%，无细胞毒性，γ 射线灭菌（25kGy）后性能稳定。",
  "含 CHG 凝胶敷料（对标 Solventum Tegaderm CHG）：2% 葡萄糖酸氯己定凝胶垫，7 天持续抑菌（皮肤菌群下降 ≥ 3 log），吸收渗出液不碎裂不干涸；透明高透气聚氨酯薄膜 + 亲肤压敏胶边框，7 天佩戴不翘边、剥离无残胶；兼容导管固定与穿刺点观察，可辐照/EO 灭菌，量产工艺可行。需要系统梳理 Solventum/3M 的 CHG 凝胶配方、压敏胶、结构设计与外观专利，识别可规避空间。",
  "一次性可穿戴负压伤口治疗（NPWT）系统（对标 Solventum V.A.C. / Prevena）：面向术后闭合切口与低-中渗出慢性伤口，院内早期与居家均可使用。① 整机（敷料+微型泵+集成吸收芯）厚度 ≤ 12 mm、重量 ≤ 120 g，噪声 ≤ 25 dB(A)，可隐藏于日常衣物，连续佩戴 ≥ 7 天；② 负压 −80 ~ −125 mmHg 可调，漏气流量 ≤ 5 mL/min 时自动补偿，稳态波动 ≤ ±10%，漏气/堵塞/满液/低电量自动报警；③ 无需外接引流罐，单套 7 天累计吸收 ≥ 150 mL 渗出液，吸收后不反流、不渗漏；④ 7 天佩戴周边不翘边，揭除无痛无残胶、创面接触层不嵌入肉芽；⑤ 可兼容冲洗液（浸泡-吸引循环）；⑥ 单套成本可控，EO/γ 灭菌后压力、吸收、粘接稳定。需要系统梳理 Solventum（原 3M/KCI）在负压泵与控制、敷料防粘连、渗液管理、漏气/堵塞检测、冲洗与闭合切口方面的专利布局，识别可规避空间。",
];

/** 英文版示例 VOC（与中文版一一对应；已覆盖的四个主题带英文强关键词，可直接命中真值库）。 */
export const SAMPLE_VOCS_EN: readonly string[] = [
  "Lithium-ion battery cell termination tape: resists electrolyte (carbonate-based, containing LiPF6) after 72 h at 85 °C without peeling, swelling or residue; reliable electrical insulation; easy-tear positioning with no edge lifting.",
  "Biodegradable pressure-sensitive adhesive tape: both tape and adhesive biodegrade in soil/compost, ≥ 90% degradation in 180 days; initial tack and holding power suitable for carton sealing; PLA/PBAT or paper backing.",
  "Transparent conductive film for flexible OLED displays: transmittance ≥ 88% (550 nm), sheet resistance ≤ 50 Ω/□, resistance change < 10% after 1,000 bends (R = 3 mm), durable for 1,000 h at 150 °C.",
  "Proton exchange membrane for hydrogen fuel cells: proton conductivity ≥ 0.1 S/cm at 80 °C and 100% RH, gas permeability < 10⁻⁸, uniform 10–20 μm thickness, Fenton test ≥ 100 h, strength ≥ 30 MPa.",
  "High-thermal-conductivity packaging material on ceramic substrate: thermal conductivity ≥ 20 W/m·K, CTE 6–8 ppm/°C (matched to Si), breakdown field ≥ 15 kV/mm, no cracking after 1,000 thermal shocks from −55 to 150 °C.",
  "Epoxy anti-corrosion coating for offshore steel pipes: salt-spray resistance ≥ 3,000 h without blistering, adhesion ≥ 8 MPa, cathodic disbondment (48 V, 25 °C, 30 d) radius < 8 mm, 300–500 μm dry film, airless-sprayable.",
  "Bio-based hot-melt adhesive: bio-based carbon content ≥ 50%, softening point 95–115 °C, melt viscosity 2,000–4,000 mPa·s at 180 °C, peel strength on paper/aluminum foil ≥ 8 N/25 mm, no creep at 60 °C for 7 days.",
  "Absorbable suture coating: lubricious coating on absorbable polylactic acid suture, friction reduced ≥ 40% during suturing, ≥ 90% absorption in vivo at 28 days, non-cytotoxic, stable after gamma sterilization (25 kGy).",
  "CHG gel dressing (benchmark: Solventum Tegaderm CHG): a 2% chlorhexidine gluconate gel pad giving up to 7 days of antimicrobial activity (≥ 3 log reduction of skin flora), absorbing exudate without crumbling or drying out; transparent breathable polyurethane film with a skin-friendly pressure-sensitive adhesive border that stays put for 7 days without edge lift and peels off without residue; compatible with catheter securement and site visibility; gamma/EtO sterilizable and manufacturable at scale. Need a systematic review of Solventum/3M patents on CHG gel formulations, PSAs, structural design and appearance to identify white space.",
  "Single-use wearable negative pressure wound therapy (NPWT) system (benchmark: Solventum V.A.C. / Prevena): for closed surgical incisions and low-to-moderate exudate chronic wounds, usable in hospital and at home. ① Complete unit (dressing + micro-pump + integrated absorbent core) ≤ 12 mm thick, ≤ 120 g, noise ≤ 25 dB(A), hidden under clothing, worn continuously ≥ 7 days; ② adjustable −80 to −125 mmHg, automatic compensation for leaks up to 5 mL/min, steady-state fluctuation ≤ ±10%, alarms for leak, blockage, full dressing and power shortage; ③ canister-free, absorbs ≥ 150 mL exudate over 7 days without reflux or leakage; ④ no edge lift at 7 days, pain-free removal with no residue, wound contact layer does not ingrow into granulation tissue; ⑤ compatible with irrigation (soak-dwell cycles); ⑥ cost-effective single-use unit, pressure/absorption/adhesion stable after EtO or gamma sterilization. Need a systematic review of Solventum (formerly 3M/KCI) patents on pumps and control, anti-ingrowth dressings, exudate management, leak/blockage detection, instillation and closed-incision therapy to identify white space.",
];

/** 按界面语言取示例 VOC 列表。 */
export function sampleVocs(lang: Lang): readonly string[] {
  return lang === "zh" ? SAMPLE_VOCS : SAMPLE_VOCS_EN;
}
