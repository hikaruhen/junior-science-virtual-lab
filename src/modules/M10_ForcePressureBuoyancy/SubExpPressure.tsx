import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Droplets,
  Gauge,
  Layers,
  Scale,
} from 'lucide-react';
import {
  formatPhysicalState,
  physicalUnmodeled,
  physicalValue,
  type DataPoint,
  type PlayIntentState,
} from '../../types/simulation';
import {
  M10_LIQUID_PRESETS,
  computeCommunicatingVessels,
  computePascalHydraulicJack,
  computeTorricelliBarometer,
  evaluateHydrostaticProbe,
  evaluateSolidPressure,
  type HydrostaticProbeOrientation,
  type LiquidPresetId,
} from './m10Engine';

export type PressureLabTabId = 'solid' | 'hydrostatic' | 'torricelli' | 'pascal';

export interface SubExpPressureObservation {
  activeTab: PressureLabTabId;
  solidPressureGwCm2: number | null;
  hydrostaticGaugeGwCm2: number | null;
  torricelliVerticalCm: number | null;
  torricelliSlantCm: number | null;
  pascalOutputForceGf: number | null;
}

export interface SubExpPressureProps {
  playIntent?: PlayIntentState;
  resetCounter?: number;
  onRecordDataPoint?: (point: DataPoint) => void;
  onObservationChange?: (obs: SubExpPressureObservation) => void;
}

const SOLID_AREAS: readonly { id: string; label: string; areaCm2: number; widthPx: number; heightPx: number }[] = [
  { id: 'wide', label: '寬面平放 (60 cm²)', areaCm2: 60, widthPx: 140, heightPx: 54 },
  { id: 'narrow', label: '窄面側放 (30 cm²)', areaCm2: 30, widthPx: 88, heightPx: 86 },
  { id: 'tip', label: '立面最小底 (15 cm²)', areaCm2: 15, widthPx: 52, heightPx: 112 },
] as const;

export function SubExpPressure({
  resetCounter = 0,
  onRecordDataPoint,
  onObservationChange,
}: SubExpPressureProps) {
  const [activeTab, setActiveTab] = useState<PressureLabTabId>('solid');

  // 1. 固體壓力與海綿壓痕
  const [solidForceGf, setSolidForceGf] = useState<number>(300);
  const [solidAreaId, setSolidAreaId] = useState<string>('wide');

  // 2. 靜液壓探針 P = hD
  const [liquidId, setLiquidId] = useState<LiquidPresetId>('water');
  const [probeDepthCm, setProbeDepthCm] = useState<number>(12);
  const [probeOrientation, setProbeOrientation] =
    useState<HydrostaticProbeOrientation>('down');

  // 3. 托里切利大氣壓水銀柱
  const [atmPressure, setAtmPressure] = useState<number>(1.0);
  const [tubeTiltDeg, setTubeTiltDeg] = useState<number>(0);

  // 4. 連通管與帕斯卡液壓千斤頂
  const [leftHeightCm, setLeftHeightCm] = useState<number>(12);
  const [rightLiquidId, setRightLiquidId] = useState<LiquidPresetId>('water');
  const [pascalInputForceGf, setPascalInputForceGf] = useState<number>(50);
  const [pascalAreaRatio, setPascalAreaRatio] = useState<number>(8);

  const recordSeqRef = useRef<number>(1);

  useEffect(() => {
    if (resetCounter > 0) {
      setSolidForceGf(300);
      setSolidAreaId('wide');
      setLiquidId('water');
      setProbeDepthCm(12);
      setProbeOrientation('down');
      setAtmPressure(1.0);
      setTubeTiltDeg(0);
      setLeftHeightCm(12);
      setRightLiquidId('water');
      setPascalInputForceGf(50);
      setPascalAreaRatio(8);
    }
  }, [resetCounter]);

  const solidArea =
    SOLID_AREAS.find((a) => a.id === solidAreaId) ?? SOLID_AREAS[0];

  const solidRes = useMemo(
    () =>
      evaluateSolidPressure({
        normalForceGf: solidForceGf,
        contactAreaCm2: solidArea.areaCm2,
      }),
    [solidForceGf, solidArea.areaCm2],
  );

  const liquidSpec =
    M10_LIQUID_PRESETS.find((l) => l.id === liquidId) ?? M10_LIQUID_PRESETS[1];
  const hydroRes = useMemo(
    () =>
      evaluateHydrostaticProbe({
        depthCm: probeDepthCm,
        liquidDensityGCm3: liquidSpec.densityGCm3,
        orientation: probeOrientation,
      }),
    [probeDepthCm, liquidSpec.densityGCm3, probeOrientation],
  );

  const torricelliRes = useMemo(
    () =>
      computeTorricelliBarometer({
        atmosphericPressureAtm: atmPressure,
        liquidDensityGCm3: 13.6,
        tubeTiltDeg,
        tubeLengthCm: 100,
      }),
    [atmPressure, tubeTiltDeg],
  );

  const rightLiquidSpec =
    M10_LIQUID_PRESETS.find((l) => l.id === rightLiquidId) ?? M10_LIQUID_PRESETS[1];
  const vesselRes = useMemo(
    () =>
      computeCommunicatingVessels({
        leftHeightCm,
        leftDensityGCm3: 1.0,
        rightDensityGCm3: rightLiquidSpec.densityGCm3,
      }),
    [leftHeightCm, rightLiquidSpec.densityGCm3],
  );

  const pascalRes = useMemo(
    () =>
      computePascalHydraulicJack({
        inputForce: pascalInputForceGf,
        area1Cm2: 10,
        area2Cm2: 10 * pascalAreaRatio,
        piston1StrokeCm: 10,
        unit: 'gf',
      }),
    [pascalInputForceGf, pascalAreaRatio],
  );

  const unmodeledViscous = useMemo(
    () =>
      formatPhysicalState(
        physicalUnmodeled('理想靜止不可壓縮流體，未計入黏滯與管壁摩擦損失'),
      ),
    [],
  );

  useEffect(() => {
    onObservationChange?.({
      activeTab,
      solidPressureGwCm2: solidRes.pressureGwCm2,
      hydrostaticGaugeGwCm2: hydroRes.gaugePressureGwCm2,
      torricelliVerticalCm: torricelliRes.actualVerticalHeightCm,
      torricelliSlantCm: torricelliRes.slantColumnLengthCm,
      pascalOutputForceGf: pascalRes.outputForce,
    });
  }, [
    activeTab,
    solidRes.pressureGwCm2,
    hydroRes.gaugePressureGwCm2,
    torricelliRes.actualVerticalHeightCm,
    torricelliRes.slantColumnLengthCm,
    pascalRes.outputForce,
    onObservationChange,
  ]);

  const handleRecordPoint = () => {
    if (!onRecordDataPoint) return;
    const seq = recordSeqRef.current++;
    if (activeTab === 'solid') {
      onRecordDataPoint({
        id: `m10-solid-${seq}`,
        t: solidArea.areaCm2,
        series: {
          normalForce_gf: physicalValue(solidForceGf, { unit: 'gf', precision: 0 }),
          contactArea_cm2: physicalValue(solidArea.areaCm2, { unit: 'cm²', precision: 0 }),
          pressure_gwCm2: solidRes.pressureState,
        },
        note: `固體壓力 ${solidArea.label}`,
      });
    } else if (activeTab === 'hydrostatic') {
      onRecordDataPoint({
        id: `m10-hydro-${seq}`,
        t: probeDepthCm,
        series: {
          depth_cm: physicalValue(probeDepthCm, { unit: 'cm', precision: 1 }),
          liquidDensity: physicalValue(liquidSpec.densityGCm3, { unit: 'g/cm³', precision: 2 }),
          gaugePressure_gwCm2: hydroRes.pressureState,
        },
        note: `${liquidSpec.label} h=${probeDepthCm}cm (${probeOrientation})`,
      });
    } else if (activeTab === 'torricelli') {
      onRecordDataPoint({
        id: `m10-torr-${seq}`,
        t: tubeTiltDeg,
        series: {
          atm: physicalValue(atmPressure, { unit: 'atm', precision: 2 }),
          verticalHeight_cm: torricelliRes.verticalHeightState,
        },
        note: `水銀柱傾角 ${tubeTiltDeg}°`,
      });
    } else {
      onRecordDataPoint({
        id: `m10-pascal-${seq}`,
        t: pascalAreaRatio,
        series: {
          inputForce_gf: physicalValue(pascalInputForceGf, { unit: 'gf', precision: 0 }),
          outputForce_gf: pascalRes.outputForceState,
        },
        note: `帕斯卡液壓機面積比 1:${pascalAreaRatio}`,
      });
    }
  };

  return (
    <div data-testid="m10-sub3-pressure" className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden p-2">
      {/* 精簡單行四主題切換列 */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 shadow-sm">
        <div role="tablist" aria-label="壓力子實驗切換" className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'solid', label: '① 固體壓力', icon: Layers },
              { id: 'hydrostatic', label: '② 液體靜壓', icon: Droplets },
              { id: 'torricelli', label: '③ 托里切利', icon: Gauge },
              { id: 'pascal', label: '④ 帕斯卡與連通管', icon: Scale },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                data-testid={`m10-pressure-tab-${item.id}`}
                aria-selected={active}
                onClick={() => setActiveTab(item.id)}
                className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs font-bold ${
                  active
                    ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                    : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          data-testid="m10-sub3-record"
          onClick={handleRecordPoint}
          className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl bg-teal-700 px-3 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
        >
          <BookmarkPlus className="h-4 w-4" aria-hidden="true" />
          <span>記錄數據</span>
        </button>
      </div>

      {/* ==================== 1. 固體壓力與海綿壓痕 ==================== */}
      {activeTab === 'solid' ? (
        <div data-testid="m10-pressure-solid-panel" className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden">
          <div className="flex flex-1 min-h-0 flex-col rounded-2xl border border-slate-300 bg-white p-2 shadow-sm">
            <div className="shrink-0 mb-1.5 flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-1.5">
              <div className="flex flex-wrap items-baseline gap-3">
                <span data-testid="m10-solid-pressure-readout" className="font-mono text-lg font-extrabold text-teal-800 tabular-nums sm:text-xl">
                  P = {(solidRes.pressureGwCm2 ?? 0).toFixed(2)} gw/cm² ({(solidRes.pressurePa ?? 0).toFixed(0)} Pa)
                </span>
                <span className="font-mono text-sm font-bold text-slate-700">
                  F = {solidForceGf} gw · A = {solidArea.areaCm2} cm²
                </span>
              </div>
              <span className="font-mono text-xs font-bold text-slate-500">
                P = F / A · 壓痕 {(solidRes.spongeIndentationCm ?? 0).toFixed(2)} cm
              </span>
            </div>

            {(() => {
              const indentPx = Math.min(48, (solidRes.spongeIndentationCm ?? 0) * 14);
              const spongeTopY = 152;
              const cx = 240;
              const halfW = solidArea.widthPx / 2;
              const blockTopY = spongeTopY + indentPx - solidArea.heightPx;
              return (
                <div className="flex flex-1 min-h-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-1">
                  <svg viewBox="0 0 480 220" preserveAspectRatio="xMidYMid meet" className="h-full w-full max-h-full select-none" role="img" aria-label="海綿受壓壓痕示意圖">
                    <rect x="24" y="198" width="432" height="14" rx="4" fill="#cbd5e1" />
                    <path
                      d={`M 48 ${spongeTopY} L ${cx - halfW - 14} ${spongeTopY} Q ${cx - halfW - 4} ${spongeTopY + indentPx} ${cx - halfW} ${spongeTopY + indentPx} L ${cx + halfW} ${spongeTopY + indentPx} Q ${cx + halfW + 4} ${spongeTopY + indentPx} ${cx + halfW + 14} ${spongeTopY} L 432 ${spongeTopY} L 432 198 L 48 198 Z`}
                      fill="#fde68a"
                      stroke="#d97706"
                      strokeWidth="2"
                    />
                    <rect x={cx - halfW} y={blockTopY} width={solidArea.widthPx} height={solidArea.heightPx} rx="4" fill="#0f766e" stroke="#115e59" strokeWidth="2" />
                    <text x={cx} y={blockTopY + solidArea.heightPx / 2 + 4} fill="#ffffff" fontSize="12" fontWeight="bold" textAnchor="middle">
                      F = {solidForceGf} gw
                    </text>
                  </svg>
                </div>
              );
            })()}
          </div>

          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 shadow-sm">
            <div className="flex flex-wrap items-center gap-1.5">
              {SOLID_AREAS.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  data-testid={`m10-solid-area-${a.id}`}
                  aria-pressed={solidAreaId === a.id}
                  onClick={() => setSolidAreaId(a.id)}
                  className={`min-h-[44px] min-w-[44px] rounded-xl border px-3 text-xs font-bold ${
                    solidAreaId === a.id ? 'border-teal-700 bg-teal-700 text-white' : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  {a.label}
                </button>
              ))}
            </div>
            <div className="flex flex-1 min-w-[240px] items-center gap-2">
              <label htmlFor="m10-solid-force-slider" className="shrink-0 text-xs font-bold text-slate-700">正向力 F</label>
              <input id="m10-solid-force-slider" data-testid="m10-solid-force-slider" type="range" min={100} max={600} step={50} value={solidForceGf} onChange={(e) => setSolidForceGf(Number(e.target.value))} className="h-11 flex-1 cursor-pointer accent-teal-700" />
              <span className="w-16 shrink-0 text-right font-mono text-sm font-extrabold text-teal-800">{solidForceGf} gw</span>
            </div>
          </div>
        </div>
      ) : null}

      {/* ==================== 2. 靜液壓探針 P = hD ==================== */}
      {activeTab === 'hydrostatic' ? (
        <div data-testid="m10-pressure-hydrostatic-panel" className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden">
          <div className="flex flex-1 min-h-0 flex-col rounded-2xl border border-slate-300 bg-white p-2 shadow-sm">
            <div className="shrink-0 mb-1.5 flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-1.5">
              <div className="flex flex-wrap items-baseline gap-3">
                <span data-testid="m10-hydro-pressure-readout" className="font-mono text-lg font-extrabold text-sky-800 tabular-nums sm:text-xl">
                  P = {(hydroRes.gaugePressureGwCm2 ?? 0).toFixed(2)} gw/cm²
                </span>
                <span className="font-mono text-sm font-bold text-slate-700">
                  h = {probeDepthCm} cm · 總壓 {(hydroRes.totalPressureGwCm2 ?? 0).toFixed(1)} gw/cm²
                </span>
              </div>
              <span className="font-mono text-xs font-bold text-slate-500">
                P = h × D · 黏滯阻力：{unmodeledViscous.text}
              </span>
            </div>

            {(() => {
              const surfaceY = 44;
              const pxPerCm = 6.2;
              const probeY = surfaceY + probeDepthCm * pxPerCm;
              const diffPx = Math.min(54, (hydroRes.manometerDiffCm ?? 0) * 1.4);
              const liquidFill =
                liquidId === 'mercury' ? '#94a3b8' : liquidId === 'glycerin' ? '#fef08a' : liquidId === 'alcohol' ? '#e0f2fe' : '#bae6fd';
              return (
                <div className="flex flex-1 min-h-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-1">
                  <svg viewBox="0 0 480 230" preserveAspectRatio="xMidYMid meet" className="h-full w-full max-h-full select-none" role="img" aria-label="靜止液體深度壓力與 U 型壓力計示意圖">
                    <rect x="34" y={surfaceY} width="190" height="168" fill={liquidFill} fillOpacity="0.72" />
                    <path d="M 34 30 L 34 212 L 224 212 L 224 30" fill="none" stroke="#334155" strokeWidth="3" />
                    <line x1="34" y1={surfaceY} x2="224" y2={surfaceY} stroke="#0284c7" strokeWidth="2" />
                    <line x1="62" y1={surfaceY} x2="62" y2={probeY} stroke="#0f172a" strokeWidth="1.5" strokeDasharray="3 3" />
                    <text x="68" y={(surfaceY + probeY) / 2 + 4} fill="#0f172a" fontSize="11" fontWeight="bold" fontFamily="monospace">h = {probeDepthCm} cm</text>
                    <circle cx="148" cy={probeY} r="13" fill="#0f766e" stroke="#134e4a" strokeWidth="2" />
                    <text x="148" y={probeY + 4} fill="#ffffff" fontSize="10" fontWeight="bold" textAnchor="middle">
                      {probeOrientation === 'down' ? '↓' : probeOrientation === 'up' ? '↑' : '→'}
                    </text>
                    <path d={`M 161 ${probeY} C 245 ${probeY}, 255 48, 310 48 L 310 92`} fill="none" stroke="#475569" strokeWidth="3" />
                    <path d="M 310 62 L 310 190 Q 310 206 326 206 L 368 206 Q 384 206 384 190 L 384 62" fill="none" stroke="#334155" strokeWidth="10" strokeLinecap="round" />
                    <path d="M 310 62 L 310 190 Q 310 206 326 206 L 368 206 Q 384 206 384 190 L 384 62" fill="none" stroke="#f8fafc" strokeWidth="6" strokeLinecap="round" />
                    <path d={`M 310 ${130 + diffPx * 0.5} L 310 190 Q 310 206 326 206 L 368 206 Q 384 206 384 190 L 384 ${130 - diffPx * 0.5}`} fill="none" stroke="#ef4444" strokeWidth="6" />
                    <text x="415" y="132" fill="#b91c1c" fontSize="11" fontWeight="bold" fontFamily="monospace">Δh={(hydroRes.manometerDiffCm ?? 0).toFixed(1)}</text>
                    <text x="348" y="34" fill="#0f172a" fontSize="11" fontWeight="bold" textAnchor="middle">U 型管液面差（同深度各向相等）</text>
                  </svg>
                </div>
              );
            })()}
          </div>

          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 shadow-sm">
            <div className="flex flex-wrap items-center gap-1">
              {M10_LIQUID_PRESETS.filter((l) => l.id !== 'mercury').map((liq) => (
                <button
                  key={liq.id}
                  type="button"
                  data-testid={`m10-hydro-liquid-${liq.id}`}
                  aria-pressed={liquidId === liq.id}
                  onClick={() => setLiquidId(liq.id)}
                  className={`min-h-[44px] min-w-[44px] rounded-xl border px-2.5 text-xs font-bold ${
                    liquidId === liq.id ? 'border-sky-700 bg-sky-700 text-white' : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  {liq.label} ({liq.densityGCm3})
                </button>
              ))}
              <span className="mx-0.5 h-6 w-px bg-slate-200" aria-hidden="true" />
              {([{ id: 'down', label: '↓' }, { id: 'up', label: '↑' }, { id: 'side', label: '→' }] as const).map((dirOpt) => (
                <button
                  key={dirOpt.id}
                  type="button"
                  data-testid={`m10-hydro-dir-${dirOpt.id}`}
                  aria-pressed={probeOrientation === dirOpt.id}
                  onClick={() => setProbeOrientation(dirOpt.id)}
                  className={`min-h-[44px] min-w-[44px] rounded-xl border text-xs font-bold ${
                    probeOrientation === dirOpt.id ? 'border-teal-700 bg-teal-700 text-white' : 'border-slate-300 bg-white text-slate-800'
                  }`}
                >
                  {dirOpt.label}
                </button>
              ))}
            </div>
            <div className="flex flex-1 min-w-[200px] items-center gap-2">
              <label htmlFor="m10-hydro-depth-slider" className="shrink-0 text-xs font-bold text-slate-700">深度 h</label>
              <input id="m10-hydro-depth-slider" data-testid="m10-hydro-depth-slider" type="range" min={0} max={24} step={1} value={probeDepthCm} onChange={(e) => setProbeDepthCm(Number(e.target.value))} className="h-11 flex-1 cursor-pointer accent-sky-700" />
              <span className="w-14 shrink-0 text-right font-mono text-sm font-extrabold text-sky-800">{probeDepthCm} cm</span>
            </div>
          </div>
        </div>
      ) : null}

      {/* ==================== 3. 托里切利大氣壓水銀柱 ==================== */}
      {activeTab === 'torricelli' ? (
        <div data-testid="m10-pressure-torricelli-panel" className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden">
          <div className="flex flex-1 min-h-0 flex-col rounded-2xl border border-slate-300 bg-white p-2 shadow-sm">
            <div className="shrink-0 mb-1.5 flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-1.5">
              <div className="flex flex-wrap items-baseline gap-3">
                <span data-testid="m10-torricelli-vertical-readout" className="font-mono text-lg font-extrabold text-teal-800 tabular-nums sm:text-xl">
                  垂直高 {(torricelliRes.actualVerticalHeightCm ?? 0).toFixed(1)} cmHg
                </span>
                <span className="font-mono text-base font-bold text-sky-800 tabular-nums">
                  斜邊長 {(torricelliRes.slantColumnLengthCm ?? 0).toFixed(1)} cm (θ={tubeTiltDeg}°)
                </span>
                <span className="font-mono text-sm font-bold text-slate-600">
                  {atmPressure.toFixed(2)} atm ({(torricelliRes.atmosphericPressureGwCm2 ?? 0).toFixed(1)} gw/cm²)
                </span>
              </div>
              <span className="text-xs font-bold text-slate-500">傾斜不變垂直高度</span>
            </div>

            {(() => {
              const baseX = 190;
              const dishY = 186;
              const pxPerCm = 1.6;
              const tiltRad = (tubeTiltDeg * Math.PI) / 180;
              const tubePx = 100 * pxPerCm;
              const colPx = (torricelliRes.slantColumnLengthCm ?? 76) * pxPerCm;
              const vertPx = (torricelliRes.actualVerticalHeightCm ?? 76) * pxPerCm;
              const topX = baseX + Math.sin(tiltRad) * tubePx;
              const topY = dishY - Math.cos(tiltRad) * tubePx;
              const mercX = baseX + Math.sin(tiltRad) * colPx;
              const mercY = dishY - Math.cos(tiltRad) * colPx;

              return (
                <div className="flex flex-1 min-h-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-1">
                  <svg viewBox="0 0 460 220" preserveAspectRatio="xMidYMid meet" className="h-full w-full max-h-full select-none" role="img" aria-label="托里切利水銀柱大氣壓示意圖">
                    <rect x="90" y={dishY} width="220" height="24" rx="4" fill="#94a3b8" stroke="#475569" strokeWidth="2" />
                    <line x1={baseX} y1={dishY} x2={topX} y2={topY} stroke="#334155" strokeWidth="18" strokeLinecap="round" />
                    <line x1={baseX} y1={dishY} x2={topX} y2={topY} stroke="#f8fafc" strokeWidth="13" strokeLinecap="round" />
                    <line x1={baseX} y1={dishY} x2={mercX} y2={mercY} stroke="#64748b" strokeWidth="12" />
                    <line x1="66" y1={dishY} x2="66" y2={dishY - vertPx} stroke="#0f766e" strokeWidth="2" />
                    <line x1="60" y1={dishY - vertPx} x2={mercX} y2={dishY - vertPx} stroke="#0f766e" strokeWidth="1.5" strokeDasharray="4 4" />
                    <text x="58" y={dishY - vertPx / 2} fill="#0f766e" fontSize="11" fontWeight="bold" textAnchor="end" fontFamily="monospace">
                      h={(torricelliRes.actualVerticalHeightCm ?? 0).toFixed(1)}cm
                    </text>
                    <text x={topX + 14} y={topY + 6} fill="#334155" fontSize="11" fontWeight="bold">
                      {torricelliRes.hasVacuumSpace ? '托里切利真空' : '水銀充滿管頂'}
                    </text>
                  </svg>
                </div>
              );
            })()}
          </div>

          <div className="shrink-0 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-300 bg-white px-3 py-1.5 shadow-sm">
            <div className="flex flex-1 min-w-[220px] items-center gap-2">
              <label htmlFor="m10-torr-atm-slider" className="shrink-0 text-xs font-bold text-slate-700">大氣壓</label>
              <input id="m10-torr-atm-slider" data-testid="m10-torr-atm-slider" type="range" min={0.6} max={1.2} step={0.05} value={atmPressure} onChange={(e) => setAtmPressure(Number(e.target.value))} className="h-11 flex-1 cursor-pointer accent-teal-700" />
              <span className="w-16 shrink-0 text-right font-mono text-sm font-extrabold text-teal-800">{atmPressure.toFixed(2)} atm</span>
            </div>
            <div className="flex flex-1 min-w-[220px] items-center gap-2">
              <label htmlFor="m10-torr-tilt-slider" className="shrink-0 text-xs font-bold text-slate-700">傾角 θ</label>
              <input id="m10-torr-tilt-slider" data-testid="m10-torr-tilt-slider" type="range" min={0} max={45} step={5} value={tubeTiltDeg} onChange={(e) => setTubeTiltDeg(Number(e.target.value))} className="h-11 flex-1 cursor-pointer accent-sky-700" />
              <span className="w-12 shrink-0 text-right font-mono text-sm font-extrabold text-sky-800">{tubeTiltDeg}°</span>
            </div>
          </div>
        </div>
      ) : null}

      {/* ==================== 4. 連通管與帕斯卡液壓千斤頂 ==================== */}
      {activeTab === 'pascal' ? (
        <div data-testid="m10-pressure-pascal-panel" className="grid flex-1 min-h-0 grid-cols-1 gap-2 overflow-hidden lg:grid-cols-2">
          {/* 左側：帕斯卡液壓千斤頂 */}
          <div className="flex min-h-0 flex-col gap-1.5 rounded-2xl border border-slate-300 bg-white p-2 shadow-sm">
            <div className="shrink-0 flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-1.5">
              <span className="text-sm font-extrabold text-slate-900">帕斯卡液壓千斤頂 (F₁/A₁ = F₂/A₂)</span>
              <span data-testid="m10-pascal-output-readout" className="font-mono text-lg font-extrabold text-emerald-800 tabular-nums">
                F₂ = {(pascalRes.outputForce ?? 0).toFixed(0)} gw ({pascalAreaRatio}×)
              </span>
            </div>

            <div className="flex flex-1 min-h-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-1">
              <svg viewBox="0 0 360 190" preserveAspectRatio="xMidYMid meet" className="h-full w-full max-h-full select-none" role="img" aria-label="帕斯卡液壓千斤頂示意圖">
                {/* 液壓油腔 */}
                <path d="M 65 65 L 65 162 L 295 162 L 295 85 L 185 85 L 185 130 L 105 130 L 105 65 Z" fill="#bae6fd" stroke="#0284c7" strokeWidth="2.5" />
                {/* 小活塞 A1 */}
                <rect x="65" y="54" width="40" height="14" rx="2" fill="#0f766e" />
                <line x1="85" y1="22" x2="85" y2="50" stroke="#e11d48" strokeWidth="3.5" />
                <polygon points="79,46 91,46 85,54" fill="#e11d48" />
                <text x="85" y="16" textAnchor="middle" fontSize="11" fontWeight="bold" fill="#be123c">F₁ = {pascalInputForceGf} gw</text>
                <text x="85" y="114" textAnchor="middle" fontSize="10" fontWeight="bold" fill="#0c4a6e">A₁=10</text>
                {/* 大活塞 A2 */}
                <rect x="185" y="72" width="110" height="16" rx="2" fill="#0369a1" />
                <line x1="240" y1="70" x2="240" y2="32" stroke="#059669" strokeWidth="4" />
                <polygon points="233,38 247,38 240,26" fill="#059669" />
                <text x="240" y="20" textAnchor="middle" fontSize="12" fontWeight="bold" fill="#047857">F₂ = {(pascalRes.outputForce ?? 0).toFixed(0)} gw</text>
                <text x="240" y="128" textAnchor="middle" fontSize="11" fontWeight="bold" fill="#0c4a6e">A₂ = {10 * pascalAreaRatio} cm² (行程 {(pascalRes.piston2StrokeCm ?? 0).toFixed(2)} cm)</text>
              </svg>
            </div>

            <div className="shrink-0 grid grid-cols-2 gap-2">
              <div className="flex items-center gap-1.5">
                <label htmlFor="m10-pascal-f1" className="shrink-0 text-xs font-bold text-slate-700">F₁ {pascalInputForceGf}</label>
                <input id="m10-pascal-f1" data-testid="m10-pascal-f1-slider" type="range" min={20} max={200} step={10} value={pascalInputForceGf} onChange={(e) => setPascalInputForceGf(Number(e.target.value))} className="h-11 flex-1 cursor-pointer accent-teal-700" />
              </div>
              <div className="flex items-center gap-1.5">
                <label htmlFor="m10-pascal-ratio" className="shrink-0 text-xs font-bold text-slate-700">比 1:{pascalAreaRatio}</label>
                <input id="m10-pascal-ratio" data-testid="m10-pascal-ratio-slider" type="range" min={2} max={12} step={1} value={pascalAreaRatio} onChange={(e) => setPascalAreaRatio(Number(e.target.value))} className="h-11 flex-1 cursor-pointer accent-sky-700" />
              </div>
            </div>
          </div>

          {/* 右側：連通管與 U 型雙液柱 */}
          <div className="flex min-h-0 flex-col gap-1.5 rounded-2xl border border-slate-300 bg-white p-2 shadow-sm">
            <div className="shrink-0 flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-1.5">
              <span className="text-sm font-extrabold text-slate-900">U 型連通管雙液柱 (h₁D₁ = h₂D₂)</span>
              <span className="font-mono text-lg font-extrabold text-sky-800 tabular-nums">
                h₂ = {(vesselRes.rightHeightCm ?? 0).toFixed(2)} cm
              </span>
            </div>

            <div className="flex flex-1 min-h-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-1">
              {(() => {
                const baseY = 158;
                const pxPerCm = 5.5;
                const leftTop = Math.max(26, baseY - leftHeightCm * pxPerCm);
                const rightTop = Math.max(22, baseY - (vesselRes.rightHeightCm ?? leftHeightCm) * pxPerCm);
                const rightColor = rightLiquidId === 'alcohol' ? '#fde68a' : rightLiquidId === 'brine' ? '#a7f3d0' : '#7dd3fc';
                return (
                  <svg viewBox="0 0 360 190" preserveAspectRatio="xMidYMid meet" className="h-full w-full max-h-full select-none" role="img" aria-label="U型連通管雙液柱平衡示意圖">
                    <path d="M 105 20 L 105 152 Q 105 170 125 170 L 235 170 Q 255 170 255 152 L 255 20" fill="none" stroke="#334155" strokeWidth="26" strokeLinecap="round" />
                    <path d="M 105 20 L 105 152 Q 105 170 125 170 L 235 170 Q 255 170 255 152 L 255 20" fill="none" stroke="#f8fafc" strokeWidth="20" strokeLinecap="round" />
                    {/* 左管水柱 */}
                    <path d={`M 105 ${leftTop} L 105 152 Q 105 170 125 170 L 180 170`} fill="none" stroke="#38bdf8" strokeWidth="18" />
                    {/* 右管液柱 */}
                    <path d={`M 180 170 L 235 170 Q 255 170 255 152 L 255 ${rightTop}`} fill="none" stroke={rightColor} strokeWidth="18" />
                    <line x1="78" y1={leftTop} x2="282" y2={leftTop} stroke="#94a3b8" strokeWidth="1.2" strokeDasharray="4 3" />
                    <text x="68" y={leftTop + 4} textAnchor="end" fontSize="11" fontWeight="bold" fill="#0369a1">h₁={leftHeightCm}</text>
                    <text x="286" y={rightTop + 4} fontSize="11" fontWeight="bold" fill="#0f766e">h₂={(vesselRes.rightHeightCm ?? 0).toFixed(1)}</text>
                  </svg>
                );
              })()}
            </div>

            <div className="shrink-0 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-1 min-w-[140px] items-center gap-1.5">
                <label htmlFor="m10-vessel-h1" className="shrink-0 text-xs font-bold text-slate-700">h₁ {leftHeightCm}cm</label>
                <input id="m10-vessel-h1" data-testid="m10-vessel-h1-slider" type="range" min={4} max={20} step={1} value={leftHeightCm} onChange={(e) => setLeftHeightCm(Number(e.target.value))} className="h-11 flex-1 cursor-pointer accent-sky-700" />
              </div>
              <div className="flex items-center gap-1">
                {(['alcohol', 'water', 'brine'] as const).map((id) => {
                  const spec = M10_LIQUID_PRESETS.find((l) => l.id === id)!;
                  return (
                    <button
                      key={id}
                      type="button"
                      data-testid={`m10-vessel-right-${id}`}
                      aria-pressed={rightLiquidId === id}
                      onClick={() => setRightLiquidId(id)}
                      className={`min-h-[44px] min-w-[44px] rounded-xl border px-2 text-xs font-bold ${
                        rightLiquidId === id ? 'border-teal-700 bg-teal-700 text-white' : 'border-slate-300 bg-white text-slate-800'
                      }`}
                    >
                      {spec.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
