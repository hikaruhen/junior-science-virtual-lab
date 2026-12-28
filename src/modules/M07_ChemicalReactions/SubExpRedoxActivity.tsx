import { useEffect, useMemo, useState } from 'react';
import {
  OXYGEN_ACTIVITY_SERIES,
  getOxygenActivityEntry,
  sortByOxygenActivity,
} from '../../engines/chemistryEngine';
import type { DataPoint } from '../../types/simulation';
import { metalCombustion, oxygenTransfer } from './m07Engine';

export type CombustionSampleId = 'Mg' | 'Zn' | 'Cu' | 'S';
export type RedoxDemoId = 'mg_co2' | 'c_cuo' | 'c_fe2o3';
export type ActivityQuizElement = 'Mg' | 'C' | 'Zn' | 'Cu';

export interface SubExpRedoxObservation {
  burnedSamples: CombustionSampleId[];
  litmusTestedSamples: CombustionSampleId[];
  redoxDemosObserved: RedoxDemoId[];
  activityOrder: ActivityQuizElement[];
}

export interface SubExpRedoxActivityProps {
  resetCounter?: number;
  onRecordDataPoint?: (point: DataPoint) => void;
  onObservationChange?: (obs: SubExpRedoxObservation) => void;
}

interface CombustionSampleSpec {
  id: CombustionSampleId;
  nameZh: string;
  formula: string;
  isMetal: boolean;
  flameLabel: string;
  flameColor: string;
  flameGlow: string;
  intensityScore: number;
  equationDisplay: string;
  oxideFormulaDisplay: string;
  oxideNameZh: string;
  oxideColorHex: string;
  aqueousNatureLabel: string;
  redLitmusAfterHex: string;
  redLitmusText: string;
  blueLitmusAfterHex: string;
  blueLitmusText: string;
  phenomenonSummary: string;
}

const COMBUSTION_SAMPLES: readonly CombustionSampleSpec[] = [
  {
    id: 'Mg',
    nameZh: '鎂帶',
    formula: 'Mg',
    isMetal: true,
    flameLabel: '劇烈燃燒・刺眼強白光',
    flameColor: '#fef9c3',
    flameGlow: '#facc15',
    intensityScore: 4,
    equationDisplay: '2Mg + O₂ → 2MgO',
    oxideFormulaDisplay: 'MgO',
    oxideNameZh: '氧化鎂（白色固體）',
    oxideColorHex: '#f8fafc',
    aqueousNatureLabel: '微溶於水形成 Mg(OH)₂，呈鹼性',
    redLitmusAfterHex: '#2563eb',
    redLitmusText: '紅色石蕊 → 變藍色',
    blueLitmusAfterHex: '#2563eb',
    blueLitmusText: '藍色石蕊 → 維持藍色',
    phenomenonSummary: '鎂對氧活性極大，在空氣中發出強烈白光並留下白色氧化鎂灰燼。',
  },
  {
    id: 'Zn',
    nameZh: '鋅粉',
    formula: 'Zn',
    isMetal: true,
    flameLabel: '局部燃燒・青綠色微光',
    flameColor: '#a7f3d0',
    flameGlow: '#10b981',
    intensityScore: 3,
    equationDisplay: '2Zn + O₂ → 2ZnO',
    oxideFormulaDisplay: 'ZnO',
    oxideNameZh: '氧化鋅（白色／微黃粉末）',
    oxideColorHex: '#fefce8',
    aqueousNatureLabel: '難溶於水（不使石蕊變色）',
    redLitmusAfterHex: '#dc2626',
    redLitmusText: '紅色石蕊 → 不變色',
    blueLitmusAfterHex: '#2563eb',
    blueLitmusText: '藍色石蕊 → 不變色',
    phenomenonSummary: '鋅粉須持續加熱方能燃燒並呈青綠色火光，活性小於鎂。',
  },
  {
    id: 'Cu',
    nameZh: '銅片',
    formula: 'Cu',
    isMetal: true,
    flameLabel: '不燃燒・表面逐漸變黑',
    flameColor: '#fb923c',
    flameGlow: '#ea580c',
    intensityScore: 1,
    equationDisplay: '2Cu + O₂ → 2CuO',
    oxideFormulaDisplay: 'CuO',
    oxideNameZh: '氧化銅（黑色固體）',
    oxideColorHex: '#1e293b',
    aqueousNatureLabel: '難溶於水（不使石蕊變色）',
    redLitmusAfterHex: '#dc2626',
    redLitmusText: '紅色石蕊 → 不變色',
    blueLitmusAfterHex: '#2563eb',
    blueLitmusText: '藍色石蕊 → 不變色',
    phenomenonSummary: '銅在酒精燈上不發生燃燒，僅表面緩慢氧化生成黑色氧化銅，對氧活性較小。',
  },
  {
    id: 'S',
    nameZh: '硫粉（非金屬對照）',
    formula: 'S',
    isMetal: false,
    flameLabel: '藍紫色火焰・刺激性氣味',
    flameColor: '#a855f7',
    flameGlow: '#3b82f6',
    intensityScore: 2,
    equationDisplay: 'S + O₂ → SO₂',
    oxideFormulaDisplay: 'SO₂',
    oxideNameZh: '二氧化硫（無色氣體）',
    oxideColorHex: '#e0f2fe',
    aqueousNatureLabel: '溶於水形成亞硫酸 H₂SO₃，呈酸性',
    redLitmusAfterHex: '#dc2626',
    redLitmusText: '紅色石蕊 → 維持紅色',
    blueLitmusAfterHex: '#dc2626',
    blueLitmusText: '藍色石蕊 → 變紅色',
    phenomenonSummary: '非金屬硫燃燒產生藍紫色火焰與二氧化硫，溶水呈酸性（與金屬氧化物鹼性對照）。',
  },
] as const;

interface RedoxDemoSpec {
  id: RedoxDemoId;
  title: string;
  equationDisplay: string;
  reducerSymbol: string;
  targetElementSymbol: string;
  oxidizedAgentLabel: string;
  reducedAgentLabel: string;
  observationLabel: string;
  conclusionLabel: string;
}

const REDOX_DEMOS: readonly RedoxDemoSpec[] = [
  {
    id: 'mg_co2',
    title: '鎂帶伸入二氧化碳集氣瓶',
    equationDisplay: '2Mg + CO₂ → 2MgO + C',
    reducerSymbol: 'Mg',
    targetElementSymbol: 'C',
    oxidizedAgentLabel: 'Mg（被氧化、當還原劑，奪取氧變成 MgO）',
    reducedAgentLabel: 'CO₂（被還原、當氧化劑，失去氧析出黑色碳粒 C）',
    observationLabel: '點燃的鎂帶在二氧化碳瓶內繼續劇烈燃燒，瓶壁出現白色 MgO 與黑色碳粒。',
    conclusionLabel: '鎂對氧活性大於碳（Mg > C），能從穩定的 CO₂ 分子中奪取氧氣。',
  },
  {
    id: 'c_cuo',
    title: '碳粉高溫還原氧化銅',
    equationDisplay: '2CuO + C → 2Cu + CO₂↑',
    reducerSymbol: 'C',
    targetElementSymbol: 'Cu',
    oxidizedAgentLabel: 'C（被氧化、當還原劑，奪取氧變成 CO₂）',
    reducedAgentLabel: 'CuO（被還原、當氧化劑，失去氧析出紅棕色銅 Cu）',
    observationLabel: '黑色粉末混合加熱後出現紅棕色金屬光澤（Cu），且生成氣體使澄清石灰水變混濁。',
    conclusionLabel: '碳對氧活性大於銅（C > Cu），常利用碳或焦煤還原金屬氧化物。',
  },
  {
    id: 'c_fe2o3',
    title: '高爐煉鐵（碳／焦煤還原氧化鐵對照）',
    equationDisplay: '2Fe₂O₃ + 3C → 4Fe + 3CO₂↑',
    reducerSymbol: 'C',
    targetElementSymbol: 'Fe',
    oxidizedAgentLabel: 'C／CO（被氧化、當還原劑，結合氧生成 CO₂）',
    reducedAgentLabel: 'Fe₂O₃（被還原、當氧化劑，失去氧冶煉出熔融生鐵 Fe）',
    observationLabel: '工業高爐中以焦煤與熱空氣反應產生一氧化碳與高溫，將赤鐵礦（Fe₂O₃）還原為鐵。',
    conclusionLabel: '碳對氧活性大於鐵（C > Fe），故能用低成本碳粉在高溫下冶煉鐵礦。',
  },
] as const;

const QUIZ_ELEMENTS: ReadonlyArray<{ symbol: ActivityQuizElement; label: string }> = [
  { symbol: 'Mg', label: 'Mg 鎂' },
  { symbol: 'C', label: 'C 碳' },
  { symbol: 'Zn', label: 'Zn 鋅' },
  { symbol: 'Cu', label: 'Cu 銅' },
] as const;

function CombustionVisualSvg({
  sample,
  burned,
  litmusTested,
}: {
  sample: CombustionSampleSpec;
  burned: boolean;
  litmusTested: boolean;
}) {
  return (
    <svg
      viewBox="0 0 360 175"
      preserveAspectRatio="xMidYMid meet"
      className="h-full w-full max-h-full select-none rounded-xl border border-slate-200 bg-slate-50"
      role="img"
      aria-label={`${sample.nameZh}燃燒與石蕊試紙示意圖`}
    >
      {/* 左側：酒精燈與燃燒匙 */}
      <rect x="28" y="136" width="66" height="16" rx="4" fill="#cbd5e1" stroke="#475569" strokeWidth="1.5" />
      <path d="M40 136 L47 108 H75 L82 136 Z" fill="#e0f2fe" stroke="#0369a1" strokeWidth="2" />
      <rect x="55" y="99" width="12" height="9" rx="2" fill="#475569" />
      {/* 酒精燈火焰 */}
      <path d="M61 73 Q71 88 61 99 Q51 88 61 73 Z" fill="#f97316" opacity="0.9" />
      <path d="M61 81 Q66 90 61 98 Q56 90 61 81 Z" fill="#fef08a" />

      {/* 燃燒匙與樣本 */}
      <line x1="61" y1="62" x2="148" y2="54" stroke="#334155" strokeWidth="3" strokeLinecap="round" />
      <circle cx="61" cy="63" r="10" fill={burned ? sample.oxideColorHex : '#94a3b8'} stroke="#334155" strokeWidth="2" />

      {burned ? (
        <g>
          <circle cx="61" cy="54" r={sample.id === 'Mg' ? 24 : sample.id === 'Cu' ? 10 : 17} fill={sample.flameGlow} opacity="0.35" />
          <path
            d={
              sample.id === 'Cu'
                ? 'M55 63 Q61 59 67 63'
                : 'M61 30 Q76 48 61 63 Q46 48 61 30 Z'
            }
            fill={sample.flameColor}
            stroke={sample.flameGlow}
            strokeWidth="1.5"
          />
          <text x="61" y="167" textAnchor="middle" fontSize="11" fontWeight="700" fill="#0f172a">
            {sample.flameLabel}
          </text>
        </g>
      ) : (
        <text x="61" y="167" textAnchor="middle" fontSize="11" fontWeight="600" fill="#475569">
          待加熱燃燒（{sample.formula}）
        </text>
      )}

      {/* 分隔箭頭 */}
      <path d="M162 85 H192" stroke="#0f766e" strokeWidth="2.5" strokeLinecap="round" />
      <polygon points="192,80 202,85 192,90" fill="#0f766e" />

      {/* 右側：燒杯裝水 + 氧化物 + 紅/藍石蕊試紙 */}
      <path d="M222 45 V138 H326 V45" fill="#e0f2fe" stroke="#0369a1" strokeWidth="2.5" strokeLinejoin="round" />
      <rect x="224" y="76" width="100" height="60" fill="#bae6fd" opacity="0.75" />
      <text x="274" y="154" textAnchor="middle" fontSize="11" fontWeight="700" fill="#0f172a">
        {litmusTested ? `${sample.oxideFormulaDisplay} 水溶液測試` : '燒杯（蒸餾水）'}
      </text>

      {burned ? (
        <circle cx="274" cy="126" r="7" fill={sample.oxideColorHex} stroke="#475569" strokeWidth="1.5" />
      ) : null}

      {/* 紅石蕊試紙 */}
      <rect
        x="246"
        y="34"
        width="16"
        height="64"
        rx="2"
        fill={litmusTested ? sample.redLitmusAfterHex : '#dc2626'}
        stroke="#1e293b"
        strokeWidth="1.2"
      />
      <text x="254" y="28" textAnchor="middle" fontSize="10" fontWeight="700" fill="#1e293b">
        紅試紙
      </text>

      {/* 藍石蕊試紙 */}
      <rect
        x="286"
        y="34"
        width="16"
        height="64"
        rx="2"
        fill={litmusTested ? sample.blueLitmusAfterHex : '#2563eb'}
        stroke="#1e293b"
        strokeWidth="1.2"
      />
      <text x="294" y="28" textAnchor="middle" fontSize="10" fontWeight="700" fill="#1e293b">
        藍試紙
      </text>
    </svg>
  );
}

function RedoxDemoVisualSvg({ demoId }: { demoId: RedoxDemoId }) {
  if (demoId === 'mg_co2') {
    return (
      <svg
        viewBox="0 0 360 150"
        preserveAspectRatio="xMidYMid meet"
        className="h-full w-full max-h-full rounded-xl border border-slate-200 bg-slate-50"
        role="img"
        aria-label="鎂帶在二氧化碳瓶中燃燒示意圖"
      >
        <rect x="118" y="24" width="124" height="106" rx="10" fill="#f1f5f9" stroke="#334155" strokeWidth="2.5" />
        <rect x="132" y="14" width="96" height="10" rx="3" fill="#94a3b8" />
        <text x="180" y="42" textAnchor="middle" fontSize="11" fontWeight="700" fill="#475569">
          充滿 CO₂ 氣體
        </text>
        {/* 燃燒鎂帶 */}
        <line x1="180" y1="20" x2="180" y2="85" stroke="#475569" strokeWidth="3" />
        <circle cx="180" cy="85" r="20" fill="#fef08a" opacity="0.65" />
        <circle cx="180" cy="85" r="10" fill="#ffffff" stroke="#eab308" strokeWidth="2" />
        {/* 白色 MgO 與黑色碳粒 */}
        <circle cx="152" cy="118" r="5" fill="#ffffff" stroke="#94a3b8" strokeWidth="1.2" />
        <circle cx="204" cy="119" r="5" fill="#ffffff" stroke="#94a3b8" strokeWidth="1.2" />
        <circle cx="168" cy="121" r="4.5" fill="#0f172a" />
        <circle cx="186" cy="120" r="4.5" fill="#0f172a" />
        <circle cx="195" cy="114" r="3.5" fill="#0f172a" />
        <text x="180" y="144" textAnchor="middle" fontSize="11" fontWeight="700" fill="#0f172a">
          白色 MgO ＋ 黑色碳粒 C 析出
        </text>
      </svg>
    );
  }

  if (demoId === 'c_cuo') {
    return (
      <svg
        viewBox="0 0 360 150"
        preserveAspectRatio="xMidYMid meet"
        className="h-full w-full max-h-full rounded-xl border border-slate-200 bg-slate-50"
        role="img"
        aria-label="碳粉還原氧化銅並通入澄清石灰水示意圖"
      >
        {/* 加熱試管 */}
        <path d="M35 88 L145 50 A12 12 0 0 1 153 72 L43 110 Z" fill="#e2e8f0" stroke="#334155" strokeWidth="2" />
        <circle cx="60" cy="94" r="8" fill="#b45309" />
        <circle cx="74" cy="89" r="6" fill="#9a3412" />
        <path d="M62 110 Q72 125 62 135 Q52 125 62 110 Z" fill="#f97316" />
        <text x="90" y="145" textAnchor="middle" fontSize="11" fontWeight="700" fill="#7c2d12">
          紅棕色銅 Cu 析出
        </text>
        {/* 導管連至澄清石灰水 */}
        <path d="M148 58 L242 58 L242 115" fill="none" stroke="#475569" strokeWidth="3" strokeLinejoin="round" />
        <path d="M214 68 V128 H292 V68" fill="#f8fafc" stroke="#0369a1" strokeWidth="2" />
        <rect x="216" y="88" width="74" height="38" fill="#e2e8f0" />
        <circle cx="242" cy="108" r="3" fill="#ffffff" stroke="#64748b" />
        <circle cx="255" cy="100" r="3" fill="#ffffff" stroke="#64748b" />
        <text x="253" y="145" textAnchor="middle" fontSize="11" fontWeight="700" fill="#0369a1">
          CO₂ 使澄清石灰水變混濁
        </text>
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 360 150"
      preserveAspectRatio="xMidYMid meet"
      className="h-full w-full max-h-full rounded-xl border border-slate-200 bg-slate-50"
      role="img"
      aria-label="高爐煉鐵氧化還原示意圖"
    >
      <path d="M135 20 H225 L245 108 H115 Z" fill="#fed7aa" stroke="#9a3412" strokeWidth="2.5" strokeLinejoin="round" />
      <text x="180" y="42" textAnchor="middle" fontSize="11" fontWeight="700" fill="#7c2d12">
        Fe₂O₃ ＋ 焦煤 C（上方入料）
      </text>
      <text x="180" y="75" textAnchor="middle" fontSize="12" fontWeight="800" fill="#9a3412">
        高溫還原區（C ＞ Fe）
      </text>
      <rect x="128" y="90" width="104" height="16" fill="#ea580c" opacity="0.85" />
      <text x="180" y="102" textAnchor="middle" fontSize="10" fontWeight="700" fill="#ffffff">
        熔融鐵水 Fe 沉積於爐底
      </text>
      <text x="180" y="138" textAnchor="middle" fontSize="11" fontWeight="700" fill="#0f172a">
        上方排出 CO₂・底部流出液態生鐵
      </text>
    </svg>
  );
}

export function SubExpRedoxActivity({
  resetCounter = 0,
  onRecordDataPoint,
  onObservationChange,
}: SubExpRedoxActivityProps) {
  const [activeSection, setActiveSection] = useState<'combustion' | 'redox'>('combustion');
  const [selectedSampleId, setSelectedSampleId] = useState<CombustionSampleId>('Mg');
  const [burnedSamples, setBurnedSamples] = useState<CombustionSampleId[]>([]);
  const [litmusTestedSamples, setLitmusTestedSamples] = useState<CombustionSampleId[]>([]);
  const [selectedRedoxId, setSelectedRedoxId] = useState<RedoxDemoId>('mg_co2');
  const [redoxDemosObserved, setRedoxDemosObserved] = useState<RedoxDemoId[]>([]);
  const [activityOrder, setActivityOrder] = useState<ActivityQuizElement[]>([]);

  useEffect(() => {
    if (resetCounter > 0) {
      setSelectedSampleId('Mg');
      setBurnedSamples([]);
      setLitmusTestedSamples([]);
      setSelectedRedoxId('mg_co2');
      setRedoxDemosObserved([]);
      setActivityOrder([]);
    }
  }, [resetCounter]);

  useEffect(() => {
    onObservationChange?.({
      burnedSamples,
      litmusTestedSamples,
      redoxDemosObserved,
      activityOrder,
    });
  }, [burnedSamples, litmusTestedSamples, redoxDemosObserved, activityOrder, onObservationChange]);

  const activeSample = useMemo(
    () => COMBUSTION_SAMPLES.find((s) => s.id === selectedSampleId) ?? COMBUSTION_SAMPLES[0],
    [selectedSampleId],
  );
  const activeRedox = useMemo(
    () => REDOX_DEMOS.find((d) => d.id === selectedRedoxId) ?? REDOX_DEMOS[0],
    [selectedRedoxId],
  );

  // 復用 m07Engine 與 chemistryEngine
  const combustionEngineData = useMemo(() => {
    if (activeSample.id === 'S') return null;
    return metalCombustion(activeSample.id);
  }, [activeSample.id]);

  const redoxEngineData = useMemo(
    () => oxygenTransfer(activeRedox.reducerSymbol, activeRedox.targetElementSymbol),
    [activeRedox.reducerSymbol, activeRedox.targetElementSymbol],
  );

  const engineExpectedOrder = useMemo(
    () => sortByOxygenActivity(['Mg', 'C', 'Zn', 'Cu']).sorted,
    [],
  );

  const isBurned = burnedSamples.includes(activeSample.id);
  const isLitmusTested = litmusTestedSamples.includes(activeSample.id);
  const isRedoxObserved = redoxDemosObserved.includes(activeRedox.id);

  function handleBurnSample() {
    setBurnedSamples((prev) => (prev.includes(activeSample.id) ? prev : [...prev, activeSample.id]));
    const engineRank = getOxygenActivityEntry(activeSample.id)?.activityRank ?? 0;
    onRecordDataPoint?.({
      id: crypto.randomUUID(),
      t: Number(((burnedSamples.length + 1) * 1.0).toFixed(2)),
      note: `燃燒氧化 · ${activeSample.nameZh}`,
      series: {
        intensity: activeSample.intensityScore,
        activityRank: engineRank,
      },
    });
  }

  function handleTestLitmus() {
    if (!isBurned) return;
    setLitmusTestedSamples((prev) =>
      prev.includes(activeSample.id) ? prev : [...prev, activeSample.id],
    );
  }

  function handleObserveRedox() {
    setRedoxDemosObserved((prev) =>
      prev.includes(activeRedox.id) ? prev : [...prev, activeRedox.id],
    );
  }

  function handlePickActivityElement(symbol: ActivityQuizElement) {
    setActivityOrder((prev) => {
      if (prev.includes(symbol)) {
        return prev.filter((item) => item !== symbol);
      }
      if (prev.length >= 4) return prev;
      return [...prev, symbol];
    });
  }

  const isOrderComplete = activityOrder.length === 4;
  const isOrderCorrect =
    isOrderComplete &&
    engineExpectedOrder.length === 4 &&
    activityOrder.every((sym, idx) => sym === engineExpectedOrder[idx]);

  return (
    <div className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden">
      {/* 區塊 A / 區塊 B 上方分頁切換列 */}
      <div
        role="tablist"
        aria-label="氧化還原實驗分區"
        className="shrink-0 flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-1"
      >
        <button
          type="button"
          role="tab"
          data-testid="m07-redox-tab-a"
          aria-selected={activeSection === 'combustion'}
          aria-pressed={activeSection === 'combustion'}
          onClick={() => setActiveSection('combustion')}
          className="inline-flex min-h-[44px] flex-1 items-center justify-between gap-2 rounded-xl px-3 py-1 text-xs font-bold"
        >
          <span>① 金屬燃燒氧化與石蕊測試</span>
          <span className="rounded-full bg-black/10 px-2 py-0.5 font-mono text-[11px]">
            燃燒 {burnedSamples.length}/4 · 石蕊 {litmusTestedSamples.length}/4
          </span>
        </button>

        <button
          type="button"
          role="tab"
          data-testid="m07-redox-tab-b"
          aria-selected={activeSection === 'redox'}
          aria-pressed={activeSection === 'redox'}
          onClick={() => setActiveSection('redox')}
          className="inline-flex min-h-[44px] flex-1 items-center justify-between gap-2 rounded-xl px-3 py-1 text-xs font-bold"
        >
          <span>② 氧化還原置換與活性排序</span>
          <span className="rounded-full bg-black/10 px-2 py-0.5 font-mono text-[11px]">
            演示 {redoxDemosObserved.length}/3{isOrderCorrect ? ' · 排序 ✓' : ''}
          </span>
        </button>
      </div>

      {/* 區塊 A：全幅燃燒氧化與石蕊測試主舞台 */}
      {activeSection === 'combustion' ? (
        <section className="m7box flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden" data-testid="m07-redox-section-a">
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-1.5">
            <div className="flex flex-wrap items-baseline gap-3">
              <span className="font-mono text-base sm:text-lg font-extrabold text-slate-900">
                {isBurned ? activeSample.equationDisplay : `${activeSample.nameZh} (${activeSample.formula})`}
              </span>
              {isLitmusTested ? (
                <span className="rounded-full border border-teal-300 bg-teal-50 px-2.5 py-0.5 text-xs font-bold text-teal-900">
                  {activeSample.oxideNameZh} · {activeSample.aqueousNatureLabel}
                </span>
              ) : null}
            </div>
            <span className="text-xs font-bold text-slate-700">
              {isBurned ? activeSample.phenomenonSummary : '點下方「點燃加熱」觀察火焰與氧化物'}
            </span>
          </div>

          <div className="flex flex-1 min-h-0 w-full items-center justify-center overflow-hidden p-1">
            <CombustionVisualSvg sample={activeSample} burned={isBurned} litmusTested={isLitmusTested} />
          </div>

          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-1.5">
            <div className="m7row">
              {COMBUSTION_SAMPLES.map((sample) => {
                const done = burnedSamples.includes(sample.id) && litmusTestedSamples.includes(sample.id);
                return (
                  <button
                    key={sample.id}
                    type="button"
                    data-testid={`m07-sample-${sample.id}`}
                    aria-pressed={selectedSampleId === sample.id}
                    onClick={() => setSelectedSampleId(sample.id)}
                  >
                    {sample.nameZh}
                    {done ? ' ✓' : ''}
                  </button>
                );
              })}
            </div>
            <div className="m7row">
              <button type="button" data-testid="m07-burn-btn" onClick={handleBurnSample}>
                {isBurned ? `重新點燃 (${activeSample.formula})` : `點燃加熱 (${activeSample.formula})`}
              </button>
              <button type="button" data-testid="m07-litmus-btn" disabled={!isBurned} onClick={handleTestLitmus}>
                {isLitmusTested ? '已測石蕊 ✓' : '溶水測石蕊'}
              </button>
            </div>
            <span className="sr-only">
              {combustionEngineData ? combustionEngineData.activityRank : ''}
            </span>
          </div>
        </section>
      ) : (
        <div className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden">
          <section className="m7box flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden" data-testid="m07-redox-section-b">
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-1">
              <div className="m7row">
                {REDOX_DEMOS.map((demo) => (
                  <button
                    key={demo.id}
                    type="button"
                    data-testid={`m07-redox-demo-${demo.id}`}
                    aria-pressed={selectedRedoxId === demo.id}
                    onClick={() => setSelectedRedoxId(demo.id)}
                  >
                    {demo.title}
                    {redoxDemosObserved.includes(demo.id) ? ' ✓' : ''}
                  </button>
                ))}
              </div>
              <button type="button" data-testid="m07-run-redox-btn" onClick={handleObserveRedox}>
                {isRedoxObserved ? '已觀察演示 ✓' : '執行氧化還原演示'}
              </button>
            </div>

            <div className="grid flex-1 min-h-0 grid-cols-1 gap-2 overflow-hidden md:grid-cols-12">
              <div className="flex min-h-0 items-center justify-center overflow-hidden md:col-span-7">
                <RedoxDemoVisualSvg demoId={activeRedox.id} />
              </div>
              <div className="flex flex-col justify-center gap-2 overflow-y-auto text-sm md:col-span-5">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                  <div className="font-mono text-base font-extrabold text-slate-900">{activeRedox.equationDisplay}</div>
                  <div className="mt-1 text-xs font-semibold text-slate-700">
                    {isRedoxObserved ? activeRedox.observationLabel : '點擊「執行氧化還原演示」觀察產物變化。'}
                  </div>
                </div>
                {isRedoxObserved ? (
                  <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-2.5 text-xs space-y-1">
                    <div className="font-bold text-rose-900">• 還原劑（被氧化）：{activeRedox.oxidizedAgentLabel}</div>
                    <div className="font-bold text-sky-900">• 氧化劑（被還原）：{activeRedox.reducedAgentLabel}</div>
                    <div className="font-semibold text-teal-900">{redoxEngineData.explanationZh}</div>
                  </div>
                ) : null}
              </div>
            </div>
          </section>

          <section className="m7box shrink-0" data-testid="m07-activity-order-section" style={{ padding: 8 }}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="m7row">
                <span className="text-xs font-extrabold text-slate-900">對氧活性排序 (大→小)：</span>
                {QUIZ_ELEMENTS.map((el) => {
                  const idx = activityOrder.indexOf(el.symbol);
                  const selected = idx !== -1;
                  return (
                    <button
                      key={el.symbol}
                      type="button"
                      data-testid={`m07-order-chip-${el.symbol}`}
                      aria-pressed={selected}
                      onClick={() => handlePickActivityElement(el.symbol)}
                    >
                      {el.label}
                      {selected ? ` (${idx + 1})` : ''}
                    </button>
                  );
                })}
                <button type="button" data-testid="m07-clear-order-btn" onClick={() => setActivityOrder([])}>
                  清空
                </button>
              </div>
              <div data-testid="m07-order-slots" className="flex flex-wrap items-center gap-1 text-xs font-bold">
                {[0, 1, 2, 3].map((slotIdx) => {
                  const sym = activityOrder[slotIdx];
                  return (
                    <span key={slotIdx} className="inline-flex items-center gap-1">
                      <span className={`rounded-lg border px-2 py-0.5 ${sym ? 'border-teal-700 bg-teal-700 text-white' : 'border-dashed border-slate-400 bg-white text-slate-500'}`}>
                        {slotIdx + 1}. {sym ?? '？'}
                      </span>
                      {slotIdx < 3 ? <span className="text-slate-500">＞</span> : null}
                    </span>
                  );
                })}
              </div>
            </div>
            {isOrderComplete ? (
              <div
                role="status"
                data-testid="m07-order-status"
                className={`mt-1.5 rounded-xl border px-3 py-1 text-xs font-bold ${
                  isOrderCorrect ? 'border-emerald-300 bg-emerald-50 text-emerald-950' : 'border-amber-300 bg-amber-50 text-amber-950'
                }`}
              >
                {isOrderCorrect
                  ? `排序正確！Mg ＞ C ＞ Zn ＞ Cu（共 ${OXYGEN_ACTIVITY_SERIES.length} 項活性序列）。`
                  : '提示：鎂可在 CO₂ 中燃燒（Mg ＞ C），碳能還原 CuO（C ＞ Cu），且鋅活性大於銅。'}
              </div>
            ) : null}
          </section>
        </div>
      )}
    </div>
  );
}
