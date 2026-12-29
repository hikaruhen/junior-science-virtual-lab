import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Droplets,
  Flame,
  PlusCircle,
  RotateCcw,
  Snowflake,
  Thermometer,
} from 'lucide-react';
import {
  formatPhysicalState,
  physicalValue,
  type DataPoint,
  type PlayIntentState,
} from '../../types/simulation';
import {
  evaluateChromateEquilibrium,
  evaluateNo2N2o4Equilibrium,
  simulateEquilibriumRateCurve,
  type EquilibriumAnalysisResult,
  type EquilibriumSystemId,
} from './m08Engine';

export interface SubExpChemicalEquilibriumObservation {
  systemId: EquilibriumSystemId;
  acidBaseShift: number;
  temperatureC: number;
  colorNameZh: string;
  shiftDirection: 'forward' | 'reverse' | 'balanced';
  forwardRatio01: number;
  reverseRatio01: number;
}

export interface SubExpChemicalEquilibriumProps {
  playIntent?: PlayIntentState;
  resetCounter?: number;
  onRecordDataPoint?: (point: DataPoint) => void;
  onObservationChange?: (obs: SubExpChemicalEquilibriumObservation) => void;
}

const NO2_TEMP_PRESETS = [
  { tempC: 5, label: '冰水浴 (5°C)', icon: 'cold' },
  { tempC: 25, label: '室溫 (25°C)', icon: 'room' },
  { tempC: 60, label: '熱水浴 (60°C)', icon: 'hot' },
] as const;

export function SubExpChemicalEquilibrium({
  resetCounter = 0,
  onRecordDataPoint,
  onObservationChange,
}: SubExpChemicalEquilibriumProps) {
  const [systemId, setSystemId] =
    useState<EquilibriumSystemId>('chromate_dichromate');
  const [acidBaseShift, setAcidBaseShift] = useState<number>(0);
  const [no2TempC, setNo2TempC] = useState<number>(25);

  useEffect(() => {
    if (resetCounter > 0) {
      setSystemId('chromate_dichromate');
      setAcidBaseShift(0);
      setNo2TempC(25);
    }
  }, [resetCounter]);

  const result: EquilibriumAnalysisResult = useMemo(() => {
    if (systemId === 'chromate_dichromate') {
      return evaluateChromateEquilibrium({ acidBaseShift });
    }
    return evaluateNo2N2o4Equilibrium(no2TempC);
  }, [systemId, acidBaseShift, no2TempC]);

  // 分別保留兩套系統上一次擾動前的條件。
  const [previousAcid, setPreviousAcid] = useState(0);
  const [previousTemp, setPreviousTemp] = useState(25);
  const changeAcid = (next: number) => {
    setPreviousAcid(acidBaseShift);
    setAcidBaseShift(next);
  };
  const changeTemp = (next: number) => {
    setPreviousTemp(no2TempC);
    setNo2TempC(next);
  };
  const delta = systemId === 'chromate_dichromate'
    ? acidBaseShift - previousAcid : no2TempC - previousTemp;
  const direction = delta > 0 ? 'forward' : delta < 0 ? 'reverse' : 'balanced';

  const rateCurve = useMemo(
    () => simulateEquilibriumRateCurve(direction, 10),
    [direction],
  );

  useEffect(() => {
    onObservationChange?.({
      systemId,
      acidBaseShift,
      temperatureC: no2TempC,
      colorNameZh: result.colorNameZh,
      shiftDirection: direction,
      forwardRatio01: result.forwardRatio01,
      reverseRatio01: result.reverseRatio01,
    });
  }, [
    systemId,
    acidBaseShift,
    no2TempC,
    result.colorNameZh,
    direction,
    result.forwardRatio01,
    result.reverseRatio01,
    onObservationChange,
  ]);

  const handleRecordSnapshot = () => {
    if (!onRecordDataPoint || !result.isValid) return;
    const xAxisValue =
      systemId === 'chromate_dichromate' ? acidBaseShift : no2TempC;
    onRecordDataPoint({
      id: `m08-eq-${systemId}-${Date.now()}`,
      t: Number(xAxisValue.toFixed(1)),
      series: {
        forwardPct: physicalValue(Number((result.forwardRatio01 * 100).toFixed(1)), {
          label: '正反應物種比例 (%)',
          unit: '%',
          precision: 1,
        }),
        reversePct: physicalValue(Number((result.reverseRatio01 * 100).toFixed(1)), {
          label: '逆反應物種比例 (%)',
          unit: '%',
          precision: 1,
        }),
      },
      note:
        systemId === 'chromate_dichromate'
          ? `鉻酸鹽平衡｜酸鹼指數 ${acidBaseShift.toFixed(1)}｜${result.colorNameZh}`
          : `NO₂/N₂O₄ 平衡｜${no2TempC.toFixed(0)}°C｜${result.colorNameZh}`,
    });
  };

  // 速率曲線 SVG 座標映射 (viewBox 400 x 215)
  const plotMetrics = useMemo(() => {
    const left = 46;
    const right = 382;
    const top = 26;
    const bottom = 176;
    const width = right - left;
    const height = bottom - top;
    const maxRate = 2.4;

    const mapX = (t: number) => left + (t / 10) * width;
    const mapY = (r: number) => bottom - (Math.min(maxRate, Math.max(0, r)) / maxRate) * height;

    const rfPoints = rateCurve.map((p) => `${mapX(p.timeS).toFixed(1)},${mapY(p.rf).toFixed(1)}`).join(' ');
    const rrPoints = rateCurve.map((p) => `${mapX(p.timeS).toFixed(1)},${mapY(p.rr).toFixed(1)}`).join(' ');
    const lastPt = rateCurve[rateCurve.length - 1];

    return {
      left,
      right,
      top,
      bottom,
      width,
      height,
      perturbX: mapX(2),
      rfPoints,
      rrPoints,
      lastX: mapX(lastPt.timeS),
      lastRfY: mapY(lastPt.rf),
      lastRrY: mapY(lastPt.rr),
      mapY,
    };
  }, [rateCurve]);

  const forwardCount = Math.round(result.forwardRatio01 * 10);
  const reverseCount = 10 - forwardCount;
  const formattedState = formatPhysicalState(result.state);

  return (
    <div data-testid="m08-sub3-equilibrium" className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden">
      {/* 可逆反應系統切換列 */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1 shadow-sm">
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            data-testid="m08-eq-sys-chromate"
            aria-pressed={systemId === 'chromate_dichromate'}
            onClick={() => setSystemId('chromate_dichromate')}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors ${
              systemId === 'chromate_dichromate' ? 'border-teal-700 bg-teal-700 text-white' : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
            }`}
          >
            <Droplets className="h-4 w-4" aria-hidden="true" />
            <span>① 鉻酸鉀／二鉻酸鉀</span>
          </button>
          <button
            type="button"
            data-testid="m08-eq-sys-no2"
            aria-pressed={systemId === 'no2_n2o4'}
            onClick={() => setSystemId('no2_n2o4')}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors ${
              systemId === 'no2_n2o4' ? 'border-teal-700 bg-teal-700 text-white' : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
            }`}
          >
            <Thermometer className="h-4 w-4" aria-hidden="true" />
            <span>② N₂O₄ ⇌ 2 NO₂</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span data-testid="m08-eq-equation-label" className="hidden md:inline-block rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-xs font-bold text-slate-900">
            {result.equationZh}
          </span>
          <button
            type="button"
            data-testid="m08-eq-record"
            onClick={handleRecordSnapshot}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-emerald-700 bg-emerald-700 px-3 text-xs font-bold text-white"
          >
            <PlusCircle className="h-4 w-4" aria-hidden="true" />
            <span>記錄</span>
          </button>
        </div>
      </div>

      {/* 全幅雙欄舞台：左容器變色 + 右動態平衡曲線 */}
      <div className="flex flex-1 min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-sm">
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/90 px-3 py-1.5">
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex items-baseline gap-1.5 text-xs font-bold text-slate-700">
              外觀
              <span data-testid="m08-eq-color-badge" className="text-lg sm:text-xl font-extrabold text-slate-900">
                {result.colorNameZh}
              </span>
            </span>
            <span data-testid="m08-eq-shift-badge" className="rounded-full border border-teal-300 bg-teal-50 px-2.5 py-0.5 text-xs font-extrabold text-teal-900">
              {direction === 'forward' ? '這次向右移動（正速率較大）' : direction === 'reverse' ? '這次向左移動（逆速率較大）' : '動態平衡 (rf = rr)'}
            </span>
          </div>
          <span className="font-mono text-sm sm:text-base font-extrabold text-slate-800 tabular-nums">
            平衡時正逆速率相等　組成示意（左 : 右） {(result.reverseRatio01 * 100).toFixed(0)}% : {(result.forwardRatio01 * 100).toFixed(0)}%
          </span>
        </div>

        <div className="grid flex-1 min-h-0 grid-cols-1 gap-2 overflow-hidden p-2 lg:grid-cols-2">
          <div className="flex min-h-0 flex-col items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50/60 p-1.5">
            <svg
              viewBox="0 0 360 205"
              preserveAspectRatio="xMidYMid meet"
              className="h-full w-full max-h-full select-none"
              data-testid="m08-eq-vessel-svg"
              role="img"
              aria-label={systemId === 'chromate_dichromate' ? '鉻酸鉀與二鉻酸鉀溶液顏色平衡示意圖' : 'N₂O₄ 與 NO₂ 密封玻璃管水浴變色平衡示意圖'}
            >
              {systemId === 'chromate_dichromate' ? (
                <g>
                  <rect x="75" y="44" width="210" height="122" rx="8" fill={result.solutionHex} style={{ transition: 'fill 300ms ease' }} />
                  <path d="M 72 32 L 72 162 Q 72 170 80 170 L 280 170 Q 288 170 288 162 L 288 32" fill="none" stroke="#334155" strokeWidth="3" />
                  {Array.from({ length: reverseCount }).map((_, idx) => (
                    <circle key={`cro4-${idx}`} cx={100 + (idx % 5) * 40} cy={79 + Math.floor(idx / 5) * 48} r="9" fill="#fef08a" stroke="#a16207" strokeWidth="1.5" />
                  ))}
                  {Array.from({ length: forwardCount }).map((_, idx) => (
                    <ellipse key={`cr2o7-${idx}`} cx={260 - (idx % 5) * 40} cy={127 - Math.floor(idx / 5) * 48} rx="12" ry="8" fill="#c2410c" stroke="#fff7ed" strokeWidth="1.5" />
                  ))}
                  <text x="180" y="192" textAnchor="middle" fill="#0f172a" fontSize="11.5" fontWeight="700">
                    {result.colorNameZh}（Cr₂O₇²⁻ 佔 {formattedState.text}）
                  </text>
                </g>
              ) : (
                <g>
                  <rect x="48" y="34" width="264" height="136" rx="12" fill={no2TempC <= 15 ? '#e0f2fe' : no2TempC >= 40 ? '#fee2e2' : '#f1f5f9'} stroke="#64748b" strokeWidth="2" style={{ transition: 'fill 300ms ease' }} />
                  <rect x="110" y="48" width="140" height="108" rx="48" fill={result.solutionHex} stroke="#334155" strokeWidth="3" style={{ transition: 'fill 300ms ease' }} />
                  {Array.from({ length: reverseCount }).map((_, idx) => (
                    <g key={`n2o4-${idx}`}>
                      <circle cx={134 + (idx % 3) * 33} cy={72 + Math.floor(idx / 3) * 21} r="6" fill="#f8fafc" stroke="#475569" strokeWidth="1.5" />
                      <circle cx={143 + (idx % 3) * 33} cy={72 + Math.floor(idx / 3) * 21} r="6" fill="#f8fafc" stroke="#475569" strokeWidth="1.5" />
                    </g>
                  ))}
                  {Array.from({ length: forwardCount }).map((_, idx) => (
                    <circle key={`no2-${idx}`} cx={138 + ((9 - idx) % 3) * 33} cy={72 + Math.floor((9 - idx) / 3) * 21} r="6.5" fill="#9a3412" stroke="#ffedd5" strokeWidth="1.2" />
                  ))}
                  <text x="180" y="192" textAnchor="middle" fill="#0f172a" fontSize="11.5" fontWeight="700">
                    水浴 {no2TempC.toFixed(0)}°C｜{result.colorNameZh}（NO₂ 佔 {formattedState.text}）
                  </text>
                </g>
              )}
            </svg>
          </div>

          <div className="flex min-h-0 flex-col items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50/60 p-1.5">
            <svg
              viewBox="0 0 400 215"
              preserveAspectRatio="xMidYMid meet"
              className="h-full w-full max-h-full select-none"
              data-testid="m08-eq-rate-svg"
              role="img"
              aria-label="正反應速率與逆反應速率動態平衡曲線圖"
            >
              {[0.5, 1.0, 1.5, 2.0].map((val) => {
                const y = plotMetrics.mapY(val);
                return (
                  <g key={val}>
                    <line x1={plotMetrics.left} y1={y} x2={plotMetrics.right} y2={y} stroke="#e2e8f0" strokeWidth="1" />
                    <text x={plotMetrics.left - 6} y={y + 3} textAnchor="end" fill="#64748b" fontSize="9.5">{val.toFixed(1)}</text>
                  </g>
                );
              })}
              <line x1={plotMetrics.left} y1={plotMetrics.top} x2={plotMetrics.left} y2={plotMetrics.bottom} stroke="#334155" strokeWidth="1.5" />
              <line x1={plotMetrics.left} y1={plotMetrics.bottom} x2={plotMetrics.right} y2={plotMetrics.bottom} stroke="#334155" strokeWidth="1.5" />
              <line x1={plotMetrics.perturbX} y1={plotMetrics.top} x2={plotMetrics.perturbX} y2={plotMetrics.bottom} stroke="#64748b" strokeWidth="1.5" strokeDasharray="4 3" />
              <text x={plotMetrics.perturbX + 4} y={plotMetrics.top + 10} fill="#475569" fontSize="9.5" fontWeight="700">{direction === 'balanced' ? '條件不變' : '2 s 改變條件'}</text>
              <polyline points={plotMetrics.rfPoints} fill="none" stroke="#0284c7" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
              <polyline points={plotMetrics.rrPoints} fill="none" stroke="#ea580c" strokeWidth="2.5" strokeDasharray="5 4" strokeLinecap="round" strokeLinejoin="round" />
              {[0, 2, 4, 6, 8, 10].map(t => (
                <text key={t} x={plotMetrics.left + (plotMetrics.right - plotMetrics.left) * t / 10} y={plotMetrics.bottom + 12} textAnchor="middle" fontSize="10">{t}</text>
              ))}
              <circle cx={plotMetrics.lastX} cy={plotMetrics.lastRfY} r="4" fill="#0284c7" />
              <circle cx={plotMetrics.lastX} cy={plotMetrics.lastRrY} r="3.5" fill="#ea580c" />
              <text x={(plotMetrics.left + plotMetrics.right) / 2} y="206" textAnchor="middle" fill="#334155" fontSize="10.5" fontWeight="700">時間 t (s) · 縱軸為相對速率</text>
              <rect x="235" y="18" width="142" height="38" rx="6" fill="#ffffff" stroke="#cbd5e1" />
              <line x1="244" y1="30" x2="264" y2="30" stroke="#0284c7" strokeWidth="3" />
              <text x="270" y="33" fill="#0f172a" fontSize="9.5" fontWeight="700">rf 正反應速率</text>
              <line x1="244" y1="45" x2="264" y2="45" stroke="#ea580c" strokeWidth="2.5" />
              <text x="270" y="48" fill="#0f172a" fontSize="9.5" fontWeight="700">rr 逆反應速率</text>
            </svg>
          </div>
        </div>
      </div>

      {/* 底部精簡擾動控制列 */}
      <div className="shrink-0 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 shadow-sm">
        {systemId === 'chromate_dichromate' ? (
          <>
            <button
              type="button"
              data-testid="m08-eq-add-acid"
              onClick={() => changeAcid(Math.min(5, acidBaseShift + 1.5))}
              className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-orange-700 bg-orange-50 px-3 text-xs font-bold text-orange-950"
            >
              <Flame className="h-4 w-4 text-orange-700" aria-hidden="true" />
              <span>加酸 H⁺</span>
            </button>
            <button
              type="button"
              data-testid="m08-eq-add-base"
              onClick={() => changeAcid(Math.max(-5, acidBaseShift - 1.5))}
              className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-amber-600 bg-amber-50 px-3 text-xs font-bold text-amber-950"
            >
              <Droplets className="h-4 w-4 text-amber-700" aria-hidden="true" />
              <span>加鹼 OH⁻</span>
            </button>
            <label className="flex min-w-[180px] flex-1 items-center gap-2 text-xs font-bold text-slate-800">
              <span className="shrink-0">酸鹼調控</span>
              <input
                type="range"
                min={-5}
                max={5}
                step={0.5}
                value={acidBaseShift}
                data-testid="m08-eq-acid-slider"
                onChange={(e) => changeAcid(Number(e.target.value))}
                className="min-h-[44px] flex-1 accent-teal-700"
              />
              <span data-testid="m08-eq-acid-shift-readout" className="w-11 shrink-0 text-right font-mono text-teal-800">
                {acidBaseShift > 0 ? `+${acidBaseShift.toFixed(1)}` : acidBaseShift.toFixed(1)}
              </span>
            </label>
            <button
              type="button"
              data-testid="m08-eq-reset-chromate"
              onClick={() => { setPreviousAcid(0); setAcidBaseShift(0); }}
              className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs font-bold text-slate-800"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>重設</span>
            </button>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-1">
              {NO2_TEMP_PRESETS.map((preset) => {
                const active = Math.abs(no2TempC - preset.tempC) < 0.5;
                return (
                  <button
                    key={preset.tempC}
                    type="button"
                    data-testid={`m08-eq-temp-${preset.tempC}`}
                    onClick={() => changeTemp(preset.tempC)}
                    className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border px-2.5 text-xs font-bold ${
                      active ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 bg-slate-50 text-slate-800'
                    }`}
                  >
                    {preset.icon === 'cold' ? (
                      <Snowflake className="h-3.5 w-3.5 text-sky-500" aria-hidden="true" />
                    ) : preset.icon === 'hot' ? (
                      <Flame className="h-3.5 w-3.5 text-rose-500" aria-hidden="true" />
                    ) : (
                      <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>{preset.label}</span>
                  </button>
                );
              })}
            </div>
            <label className="flex min-w-[180px] flex-1 items-center gap-2 text-xs font-bold text-slate-800">
              <span className="shrink-0">水浴溫度</span>
              <input
                type="range"
                min={0}
                max={80}
                step={1}
                value={no2TempC}
                data-testid="m08-eq-temp-slider"
                onChange={(e) => changeTemp(Number(e.target.value))}
                className="min-h-[44px] flex-1 accent-teal-700"
              />
              <span data-testid="m08-eq-temp-readout" className="w-12 shrink-0 text-right font-mono text-teal-800">
                {no2TempC.toFixed(0)}°C
              </span>
            </label>
          </>
        )}
      </div>
    </div>
  );
}
