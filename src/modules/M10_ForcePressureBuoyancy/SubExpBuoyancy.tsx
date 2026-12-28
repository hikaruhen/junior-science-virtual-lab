import { useEffect, useMemo, useRef, useState } from 'react';
import { Anchor, BookmarkPlus, CheckCircle2, Droplets } from 'lucide-react';
import {
  formatPhysicalState,
  physicalUnmodeled,
  physicalValue,
  type DataPoint,
  type PlayIntentState,
} from '../../types/simulation';
import {
  M10_LIQUID_PRESETS,
  computeSubmarineBallast,
  evaluateArchimedesImmersion,
  type LiquidPresetId,
} from './m10Engine';

export type BuoyancyTabId = 'archimedes' | 'submarine';

export interface SubExpBuoyancyObservation {
  activeTab: BuoyancyTabId;
  // 阿基米德溢水杯
  objectId: string;
  liquidId: LiquidPresetId;
  immersionFraction: number;
  airWeightGw: number | null;
  apparentWeightGw: number | null;
  buoyancyGw: number | null;
  overflowWeightGw: number | null;
  // 潛水艇排水配重
  submarineLiquidId: LiquidPresetId;
  submarineBallastMassG: number;
  submarineTotalMassG: number | null;
  submarineMaxBuoyancyGw: number | null;
  submarineNetVerticalForceGw: number | null;
  submarineIsNeutrallySuspended: boolean;
}

export interface SubExpBuoyancyProps {
  playIntent?: PlayIntentState;
  resetCounter?: number;
  onRecordDataPoint?: (point: DataPoint) => void;
  onObservationChange?: (obs: SubExpBuoyancyObservation) => void;
}

interface BuoyancyObjectPreset {
  id: string;
  label: string;
  massG: number;
  volumeCm3: number;
  color: string;
}

const OBJECT_PRESETS: readonly BuoyancyObjectPreset[] = [
  { id: 'wood', label: '木塊 (D=0.6)', massG: 60, volumeCm3: 100, color: '#b45309' },
  { id: 'plastic', label: '塑膠塊 (D=1.2)', massG: 120, volumeCm3: 100, color: '#0284c7' },
  { id: 'aluminum', label: '鋁塊 (D=2.7)', massG: 270, volumeCm3: 100, color: '#64748b' },
  { id: 'iron', label: '鐵塊 (D=7.8)', massG: 390, volumeCm3: 50, color: '#334155' },
] as const;

const SUBMARINE_HULL_VOLUME_CM3 = 200;
const SUBMARINE_EMPTY_MASS_G = 120;

export function SubExpBuoyancy({
  resetCounter = 0,
  onRecordDataPoint,
  onObservationChange,
}: SubExpBuoyancyProps) {
  const [activeTab, setActiveTab] = useState<BuoyancyTabId>('archimedes');

  // 模式 1：阿基米德溢水杯
  const [objectId, setObjectId] = useState<string>('aluminum');
  const [liquidId, setLiquidId] = useState<LiquidPresetId>('water');
  const [immersionPercent, setImmersionPercent] = useState<number>(60);

  // 模式 2：潛水艇懸浮配重（預設壓載水 30 g → 總重 150 g < 純水浮力 200 gw → 上浮，讓學生主動調成 80 g 達成懸浮！）
  const [submarineLiquidId, setSubmarineLiquidId] =
    useState<LiquidPresetId>('water');
  const [ballastWaterMassG, setBallastWaterMassG] = useState<number>(30);

  const recordSeqRef = useRef<number>(1);

  useEffect(() => {
    if (resetCounter > 0) {
      setObjectId('aluminum');
      setLiquidId('water');
      setImmersionPercent(60);
      setSubmarineLiquidId('water');
      setBallastWaterMassG(30);
    }
  }, [resetCounter]);

  const currentObj =
    OBJECT_PRESETS.find((o) => o.id === objectId) ?? OBJECT_PRESETS[2];
  const currentLiq =
    M10_LIQUID_PRESETS.find((l) => l.id === liquidId) ?? M10_LIQUID_PRESETS[1];
  const subLiq =
    M10_LIQUID_PRESETS.find((l) => l.id === submarineLiquidId) ?? M10_LIQUID_PRESETS[1];

  const archRes = useMemo(
    () =>
      evaluateArchimedesImmersion({
        objectMassG: currentObj.massG,
        objectVolumeCm3: currentObj.volumeCm3,
        liquidDensityGCm3: currentLiq.densityGCm3,
        immersionFraction: immersionPercent / 100,
      }),
    [currentObj.massG, currentObj.volumeCm3, currentLiq.densityGCm3, immersionPercent],
  );

  const subRes = useMemo(
    () =>
      computeSubmarineBallast({
        hullVolumeCm3: SUBMARINE_HULL_VOLUME_CM3,
        hullEmptyMassG: SUBMARINE_EMPTY_MASS_G,
        ballastWaterMassG,
        liquidDensityGCm3: subLiq.densityGCm3,
        neutralToleranceGw: 2.0,
      }),
    [ballastWaterMassG, subLiq.densityGCm3],
  );

  const unmodeledDrag = useMemo(
    () =>
      formatPhysicalState(
        physicalUnmodeled('準靜態浮力平衡，未計入表面張力與流體黏滯拖曳力'),
      ),
    [],
  );

  useEffect(() => {
    onObservationChange?.({
      activeTab,
      objectId,
      liquidId,
      immersionFraction: immersionPercent / 100,
      airWeightGw: archRes.airWeightGw,
      apparentWeightGw: archRes.apparentWeightGw,
      buoyancyGw: archRes.buoyancyGw,
      overflowWeightGw: archRes.overflowWeightGw,
      submarineLiquidId,
      submarineBallastMassG: ballastWaterMassG,
      submarineTotalMassG: subRes.totalMassG,
      submarineMaxBuoyancyGw: subRes.maxBuoyancyGw,
      submarineNetVerticalForceGw: subRes.netVerticalForceGw,
      submarineIsNeutrallySuspended: subRes.isNeutrallySuspended,
    });
  }, [
    activeTab,
    objectId,
    liquidId,
    immersionPercent,
    archRes.airWeightGw,
    archRes.apparentWeightGw,
    archRes.buoyancyGw,
    archRes.overflowWeightGw,
    submarineLiquidId,
    ballastWaterMassG,
    subRes.totalMassG,
    subRes.maxBuoyancyGw,
    subRes.netVerticalForceGw,
    subRes.isNeutrallySuspended,
    onObservationChange,
  ]);

  const handleRecordPoint = () => {
    if (!onRecordDataPoint) return;
    const seq = recordSeqRef.current++;
    if (activeTab === 'archimedes') {
      onRecordDataPoint({
        id: `m10-buoy-${seq}`,
        t: immersionPercent,
        series: {
          submergedVolume_cm3: physicalValue(archRes.submergedVolumeCm3 ?? 0, {
            unit: 'cm³',
            precision: 1,
          }),
          buoyancy_gw: archRes.buoyancyState,
          apparentWeight_gw: archRes.apparentWeightState,
        },
        note: `${currentObj.label}於${currentLiq.label}浸入 ${immersionPercent}%`,
      });
    } else {
      onRecordDataPoint({
        id: `m10-sub-${seq}`,
        t: ballastWaterMassG,
        series: {
          totalWeight_gw: subRes.weightState,
          buoyancy_gw: subRes.buoyancyState,
        },
        note: subRes.isNeutrallySuspended ? '潛水艇懸浮平衡' : '潛水艇未平衡',
      });
    }
  };

  return (
    <div data-testid="m10-sub4-buoyancy" className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden p-2">
      {/* 精簡單行頂部工具列 */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 shadow-sm">
        <div role="tablist" aria-label="浮力實驗模式切換" className="flex flex-wrap gap-1.5">
          <button
            type="button"
            role="tab"
            data-testid="m10-buoyancy-tab-archimedes"
            aria-selected={activeTab === 'archimedes'}
            onClick={() => setActiveTab('archimedes')}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs font-bold ${
              activeTab === 'archimedes'
                ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
            }`}
          >
            <Droplets className="h-4 w-4" aria-hidden="true" />
            <span>① 阿基米德溢水杯</span>
          </button>

          <button
            type="button"
            role="tab"
            data-testid="m10-buoyancy-tab-submarine"
            aria-selected={activeTab === 'submarine'}
            onClick={() => setActiveTab('submarine')}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs font-bold ${
              activeTab === 'submarine'
                ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
            }`}
          >
            <Anchor className="h-4 w-4" aria-hidden="true" />
            <span>② 潛水艇懸浮平衡</span>
          </button>
        </div>

        <button
          type="button"
          data-testid="m10-sub4-record"
          onClick={handleRecordPoint}
          className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl bg-teal-700 px-3 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
        >
          <BookmarkPlus className="h-4 w-4" aria-hidden="true" />
          <span>記錄數據</span>
        </button>
      </div>

      {/* ==================== 1. 阿基米德溢水杯 ==================== */}
      {activeTab === 'archimedes' ? (
        <div data-testid="m10-archimedes-panel" className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden">
          <div className="flex flex-1 min-h-0 flex-col rounded-2xl border border-slate-300 bg-white p-2 shadow-sm">
            <div className="shrink-0 mb-1.5 flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-1.5">
              <div className="flex flex-wrap items-baseline gap-3">
                <span data-testid="m10-buoy-force-readout" className="font-mono text-lg font-extrabold text-emerald-800 tabular-nums sm:text-xl">
                  B = {(archRes.buoyancyGw ?? 0).toFixed(1)} gw
                </span>
                <span className="font-mono text-base font-bold text-sky-800 tabular-nums">
                  溢水重 {(archRes.overflowWeightGw ?? 0).toFixed(1)} gw
                </span>
                <span className="font-mono text-sm font-bold text-slate-700 tabular-nums">
                  W = {(archRes.airWeightGw ?? 0).toFixed(1)} gw · V排 = {(archRes.submergedVolumeCm3 ?? 0).toFixed(1)} cm³
                </span>
              </div>
              <span className="rounded-full border border-teal-200 bg-teal-50 px-2.5 py-0.5 text-xs font-bold text-teal-900">
                {archRes.regime === 'floating' ? (
                  <>浮體 (D<sub>物</sub> &lt; D<sub>液</sub>)</>
                ) : archRes.regime === 'neutrally_buoyant' ? (
                  <>懸浮體 (D<sub>物</sub> = D<sub>液</sub>)</>
                ) : archRes.regime === 'sinking' ? (
                  <>沉體 (D<sub>物</sub> &gt; D<sub>液</sub>)</>
                ) : (
                  archRes.regimeLabel
                )}
              </span>
            </div>

            {(() => {
              const waterSurfaceY = 112;
              const objH = 52;
              const objY = waterSurfaceY - objH + (immersionPercent / 100) * objH + (immersionPercent === 100 ? 18 : 0);
              const overflowFillH = Math.min(46, ((archRes.overflowWeightGw ?? 0) / 140) * 46);
              const airW = Math.max(0, archRes.airWeightGw ?? 0);
              const buoyB = Math.max(0, archRes.buoyancyGw ?? 0);
              const maxForceScale = Math.max(270, airW, buoyB);
              const pxPerGw = 46 / maxForceScale;
              const wArrowLen = airW * pxPerGw;
              const bArrowLen = buoyB * pxPerGw;
              const centerY = objY + objH / 2;

              return (
                <div className="flex flex-1 min-h-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-1">
                  <svg viewBox="0 0 480 230" preserveAspectRatio="xMidYMid meet" className="h-full w-full max-h-full select-none" role="img" aria-label="阿基米德溢水杯與彈簧秤浮力實驗圖">
                    <rect x="148" y="10" width="44" height="44" rx="6" fill="#f8fafc" stroke="#334155" strokeWidth="2" />
                    <text x="170" y="28" fill="#0f172a" fontSize="10" fontWeight="bold" textAnchor="middle">彈簧秤</text>
                    <text x="170" y="45" fill="#0f766e" fontSize="11" fontWeight="bold" textAnchor="middle" fontFamily="monospace">{(archRes.apparentWeightGw ?? 0).toFixed(0)} gw</text>
                    <line x1="170" y1="54" x2="170" y2={objY} stroke="#475569" strokeWidth="2" />

                    <rect x="96" y={waterSurfaceY} width="148" height="98" fill="#bae6fd" fillOpacity="0.72" />
                    <path d="M 96 92 L 96 210 L 244 210 L 244 118 L 284 134" fill="none" stroke="#334155" strokeWidth="3" />
                    <line x1="96" y1={waterSurfaceY} x2="244" y2={waterSurfaceY} stroke="#0284c7" strokeWidth="2" />

                    <rect x="142" y={objY} width="56" height={objH} rx="5" fill={currentObj.color} stroke="#0f172a" strokeWidth="2" />
                    <text x="170" y={objY + 30} fill="#ffffff" fontSize="11" fontWeight="bold" textAnchor="middle">W={currentObj.massG}</text>

                    {wArrowLen > 2 ? (
                      <g data-testid="m10-buoyancy-arrow-w">
                        <line x1="124" y1={centerY} x2="124" y2={centerY + Math.max(0, wArrowLen - 5)} stroke="#e11d48" strokeWidth="3" />
                        <polygon points={`119,${centerY + Math.max(2, wArrowLen - 6)} 129,${centerY + Math.max(2, wArrowLen - 6)} 124,${centerY + Math.max(7, wArrowLen)}`} fill="#e11d48" />
                        <text x="114" y={centerY + Math.max(10, wArrowLen)} fill="#be123c" fontSize="10" fontWeight="bold" textAnchor="end">W={airW.toFixed(0)}</text>
                      </g>
                    ) : null}
                    {bArrowLen > 2 ? (
                      <g data-testid="m10-buoyancy-arrow-b">
                        <line x1="216" y1={centerY} x2="216" y2={centerY - Math.max(0, bArrowLen - 5)} stroke="#059669" strokeWidth="3" />
                        <polygon points={`211,${centerY - Math.max(2, bArrowLen - 6)} 221,${centerY - Math.max(2, bArrowLen - 6)} 216,${centerY - Math.max(7, bArrowLen)}`} fill="#059669" />
                        <text x="224" y={centerY - Math.max(6, bArrowLen) + 4} fill="#047857" fontSize="10" fontWeight="bold">B={buoyB.toFixed(0)}</text>
                      </g>
                    ) : null}

                    {immersionPercent > 0 ? (
                      <line x1="284" y1="134" x2="328" y2={194 - overflowFillH} stroke="#38bdf8" strokeWidth="3" strokeDasharray="5 3" />
                    ) : null}
                    <rect x="296" y={194 - overflowFillH} width="76" height={overflowFillH} fill="#7dd3fc" fillOpacity="0.85" />
                    <path d="M 296 144 L 296 194 L 372 194 L 372 144" fill="none" stroke="#334155" strokeWidth="2.5" />
                    <rect x="282" y="196" width="104" height="24" rx="5" fill="#e2e8f0" stroke="#64748b" strokeWidth="1.5" />
                    <text x="334" y="212" fill="#0f172a" fontSize="11" fontWeight="bold" textAnchor="middle" fontFamily="monospace">
                      溢水重 {(archRes.overflowWeightGw ?? 0).toFixed(1)} gw
                    </text>
                  </svg>
                </div>
              );
            })()}
          </div>

          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 shadow-sm">
            <div className="flex flex-wrap items-center gap-1">
              {OBJECT_PRESETS.map((obj) => (
                <button
                  key={obj.id}
                  type="button"
                  data-testid={`m10-buoy-obj-${obj.id}`}
                  aria-pressed={objectId === obj.id}
                  onClick={() => setObjectId(obj.id)}
                  className={`min-h-[44px] min-w-[44px] rounded-xl border px-2 text-xs font-bold ${
                    objectId === obj.id ? 'border-teal-700 bg-teal-700 text-white' : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  {obj.label.split(' ')[0]}
                </button>
              ))}
              <span className="mx-0.5 h-6 w-px bg-slate-200" aria-hidden="true" />
              {M10_LIQUID_PRESETS.filter((l) => l.id !== 'mercury').map((liq) => (
                <button
                  key={liq.id}
                  type="button"
                  data-testid={`m10-buoy-liq-${liq.id}`}
                  aria-pressed={liquidId === liq.id}
                  onClick={() => setLiquidId(liq.id)}
                  className={`min-h-[44px] min-w-[44px] rounded-xl border px-2 text-xs font-bold ${
                    liquidId === liq.id ? 'border-sky-700 bg-sky-700 text-white' : 'border-slate-300 bg-white text-slate-800'
                  }`}
                >
                  {liq.label}
                </button>
              ))}
            </div>

            <div className="flex flex-1 min-w-[180px] items-center gap-2">
              <label htmlFor="m10-buoy-immersion-slider" className="shrink-0 text-xs font-bold text-slate-700">浸入</label>
              <input id="m10-buoy-immersion-slider" data-testid="m10-buoy-immersion-slider" type="range" min={0} max={100} step={5} value={immersionPercent} onChange={(e) => setImmersionPercent(Number(e.target.value))} className="h-11 flex-1 cursor-pointer accent-teal-700" />
              <span className="w-12 shrink-0 text-right font-mono text-sm font-extrabold text-teal-800">{immersionPercent}%</span>
            </div>
          </div>
        </div>
      ) : (
        /* ==================== 2. 潛水艇排水配重懸浮 ==================== */
        <div data-testid="m10-submarine-panel" className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden">
          <div className="flex flex-1 min-h-0 flex-col rounded-2xl border border-slate-300 bg-white p-2 shadow-sm">
            <div className="shrink-0 mb-1.5 flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-1.5">
              <div className="flex flex-wrap items-baseline gap-3">
                <span className="font-mono text-lg font-extrabold text-emerald-800 tabular-nums">
                  B = {(subRes.maxBuoyancyGw ?? 0).toFixed(1)} gw
                </span>
                <span className="font-mono text-lg font-extrabold text-rose-700 tabular-nums">
                  W = {(subRes.totalMassG ?? 0).toFixed(1)} gw
                </span>
                <span className="font-mono text-sm font-bold text-slate-700">
                  平均密度 {(subRes.effectiveDensityGCm3 ?? 0).toFixed(2)} g/cm³ · 阻力：{unmodeledDrag.text}
                </span>
              </div>

              <span
                data-testid="m10-sub-status-badge"
                className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold ${
                  subRes.isNeutrallySuspended
                    ? 'bg-emerald-100 text-emerald-950 ring-1 ring-emerald-400'
                    : (subRes.netVerticalForceGw ?? 0) > 0
                      ? 'bg-sky-100 text-sky-900'
                      : 'bg-amber-100 text-amber-950'
                }`}
              >
                {subRes.isNeutrallySuspended ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                    <span>懸浮平衡 (B = W)</span>
                  </>
                ) : (subRes.netVerticalForceGw ?? 0) > 0 ? (
                  <span>上浮中 (B &gt; W)</span>
                ) : (
                  <span>下沉中 (B &lt; W)</span>
                )}
              </span>
            </div>

            {(() => {
              const netF = subRes.netVerticalForceGw ?? 0;
              const subY = subRes.isNeutrallySuspended ? 124 : Math.min(182, Math.max(62, 124 - netF * 1.1));
              const fillRatio = Math.min(1, ballastWaterMassG / 160);

              return (
                <div className="flex flex-1 min-h-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-1">
                  <svg viewBox="0 0 460 226" preserveAspectRatio="xMidYMid meet" className="h-full w-full max-h-full select-none" role="img" aria-label="潛水艇壓載水艙與浮沉平衡水槽圖">
                    <rect x="20" y="34" width="420" height="178" rx="8" fill="#bae6fd" fillOpacity="0.68" stroke="#0284c7" strokeWidth="2" />
                    <line x1="26" y1="124" x2="434" y2="124" stroke="#059669" strokeWidth="1.5" strokeDasharray="6 4" />
                    <text x="34" y="118" fill="#047857" fontSize="10" fontWeight="bold">懸浮目標中線 (B = W)</text>
                    <g transform={`translate(230, ${subY})`}>
                      <rect x="-14" y="-34" width="28" height="16" rx="4" fill="#334155" />
                      <ellipse cx="0" cy="0" rx="68" ry="24" fill="#475569" stroke="#0f172a" strokeWidth="2" />
                      <rect x="-34" y="-12" width="68" height="24" rx="4" fill="#e2e8f0" stroke="#94a3b8" />
                      <rect x="-34" y={12 - fillRatio * 24} width="68" height={fillRatio * 24} rx="2" fill="#0284c7" />
                      <text x="0" y="4" fill="#0f172a" fontSize="10" fontWeight="bold" textAnchor="middle">水艙 {ballastWaterMassG}g</text>
                      <line x1="-84" y1="0" x2="-84" y2={-Math.min(48, (subRes.maxBuoyancyGw ?? 200) / 5.5)} stroke="#059669" strokeWidth="3.5" />
                      <text x="-90" y="-18" fill="#047857" fontSize="11" fontWeight="bold" textAnchor="end" fontFamily="monospace">B={(subRes.maxBuoyancyGw ?? 0).toFixed(0)}</text>
                      <line x1="84" y1="0" x2="84" y2={Math.min(48, (subRes.totalMassG ?? 150) / 5.5)} stroke="#e11d48" strokeWidth="3.5" />
                      <text x="90" y="22" fill="#be123c" fontSize="11" fontWeight="bold" fontFamily="monospace">W={(subRes.totalMassG ?? 0).toFixed(0)}</text>
                    </g>
                  </svg>
                </div>
              );
            })()}
          </div>

          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 shadow-sm">
            <div className="flex items-center gap-1.5">
              {(['alcohol', 'water', 'brine'] as const).map((id) => {
                const spec = M10_LIQUID_PRESETS.find((l) => l.id === id)!;
                return (
                  <button
                    key={id}
                    type="button"
                    data-testid={`m10-sub-liq-${id}`}
                    aria-pressed={submarineLiquidId === id}
                    onClick={() => setSubmarineLiquidId(id)}
                    className={`min-h-[44px] min-w-[44px] rounded-xl border px-3 text-xs font-bold ${
                      submarineLiquidId === id ? 'border-sky-700 bg-sky-700 text-white' : 'border-slate-300 bg-white text-slate-800'
                    }`}
                  >
                    {spec.label} ({spec.densityGCm3})
                  </button>
                );
              })}
            </div>
            <div className="flex flex-1 min-w-[240px] items-center gap-2">
              <label htmlFor="m10-sub-ballast-slider" className="shrink-0 text-xs font-bold text-slate-700">壓載水艙</label>
              <input id="m10-sub-ballast-slider" data-testid="m10-sub-ballast-slider" type="range" min={0} max={160} step={2} value={ballastWaterMassG} onChange={(e) => setBallastWaterMassG(Number(e.target.value))} className="h-11 flex-1 cursor-pointer accent-teal-700" />
              <span data-testid="m10-sub-ballast-value" className="shrink-0 font-mono text-sm font-extrabold text-teal-800">
                {ballastWaterMassG}g (總重 {SUBMARINE_EMPTY_MASS_G + ballastWaterMassG}gw)
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
