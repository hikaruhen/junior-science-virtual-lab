import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Flame,
  Gauge,
  Layers,
  Play,
  PlusCircle,
  RotateCcw,
  StepForward,
  Timer,
} from 'lucide-react';
import { LivePlotter } from '../../components/data-logger';
import {
  formatPhysicalState,
  type DataPoint,
  type PlayIntentState,
} from '../../types/simulation';
import {
  buildThiosulfatePlotDataPoint,
  evaluateH2O2Catalysis,
  evaluateMarbleHClReaction,
  evaluateThiosulfateObscuration,
  type MarbleParticleForm,
} from './m08Engine';

export type ReactionRateScenarioId = 'thiosulfate' | 'marble' | 'h2o2';

export interface ThiosulfateTrialRecord {
  id: string;
  temperatureC: number;
  timeS: number;
  reciprocalRatePerS: number;
}

export interface SubExpReactionRateObservation {
  scenario: ReactionRateScenarioId;
  temperatureC: number;
  thiosulfateElapsedS: number;
  thiosulfateObscured: boolean;
  thiosulfateTrials: ThiosulfateTrialRecord[];
  marbleForm: MarbleParticleForm;
  marbleHclConcM: number;
  marbleGasMl: number;
  h2o2HasCatalyst: boolean;
  h2o2ConcentrationPct: number;
  h2o2OxygenMl: number;
  effectiveCollisionPercent: number;
  activationEnergyRelative: number;
}

export interface SubExpReactionRateProps {
  playIntent?: PlayIntentState;
  onSetPlaying?: (playing: boolean) => void;
  resetCounter?: number;
  onRecordDataPoint?: (point: DataPoint) => void;
  onObservationChange?: (obs: SubExpReactionRateObservation) => void;
}

const TEMP_PRESETS_C = [20, 30, 40, 50, 60] as const;

export function SubExpReactionRate({
  playIntent,
  onSetPlaying,
  resetCounter = 0,
  onRecordDataPoint,
  onObservationChange,
}: SubExpReactionRateProps) {
  const [scenario, setScenario] =
    useState<ReactionRateScenarioId>('thiosulfate');

  // ① 硫代硫酸鈉 + 鹽酸（溫度與 1/t）
  const [temperatureC, setTemperatureC] = useState<number>(30);
  const [thioElapsedS, setThioElapsedS] = useState<number>(0);
  const [localRunning, setLocalRunning] = useState(false);
  const setThioRunning = onSetPlaying ?? setLocalRunning;
  const thioRunning = playIntent?.isPlaying ?? localRunning;
  const previousStep = useRef(playIntent?.stepCounter);
  const [thioTrials, setThioTrials] = useState<ThiosulfateTrialRecord[]>([]);

  // ② 大理岩 + 鹽酸
  const [marbleForm, setMarbleForm] = useState<MarbleParticleForm>('block');
  const [marbleConcM, setMarbleConcM] = useState<number>(1.0);
  const [marbleElapsedS, setMarbleElapsedS] = useState<number>(8);

  // ③ 雙氧水 + 二氧化錳催化
  const [h2o2HasCatalyst, setH2o2HasCatalyst] = useState<boolean>(false);
  const [h2o2ConcPct, setH2o2ConcPct] = useState<number>(6);
  const [h2o2ElapsedS, setH2o2ElapsedS] = useState<number>(12);

  useEffect(() => {
    if (resetCounter > 0) {
      setTemperatureC(30);
      setThioElapsedS(0);
      setLocalRunning(false);
      setThioTrials([]);
      setMarbleForm('block');
      setMarbleConcM(1.0);
      setMarbleElapsedS(8);
      setH2o2HasCatalyst(false);
      setH2o2ConcPct(6);
      setH2o2ElapsedS(12);
    }
  }, [resetCounter]);

  const isPlayingActive = thioRunning;

  useEffect(() => {
    if (!isPlayingActive) return;
    const speed = playIntent?.speed ?? 1;
    const timer = window.setInterval(() => {
      if (scenario === 'thiosulfate') {
        setThioElapsedS((prev) => Number((prev + 0.5 * speed).toFixed(2)));
      } else if (scenario === 'marble') {
        setMarbleElapsedS((prev) =>
          Math.min(40, Number((prev + 0.5 * speed).toFixed(2))),
        );
      } else {
        setH2o2ElapsedS((prev) =>
          Math.min(40, Number((prev + 0.5 * speed).toFixed(2))),
        );
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [isPlayingActive, playIntent?.speed, scenario]);

  useEffect(() => {
    const last = previousStep.current;
    previousStep.current = playIntent?.stepCounter;
    if (last === undefined || !playIntent || playIntent.stepCounter <= last) return;
    if (scenario === 'thiosulfate') {
      setThioElapsedS((prev) => Number((prev + 2).toFixed(2)));
    } else if (scenario === 'marble') {
      setMarbleElapsedS((prev) => Math.min(40, Number((prev + 2).toFixed(2))));
    } else {
      setH2o2ElapsedS((prev) => Math.min(40, Number((prev + 2).toFixed(2))));
    }
  }, [playIntent?.stepCounter, scenario]);

  const thioResult = useMemo(
    () =>
      evaluateThiosulfateObscuration({
        temperatureC,
        elapsedTimeS: thioElapsedS,
      }),
    [temperatureC, thioElapsedS],
  );

  const marbleResult = useMemo(
    () =>
      evaluateMarbleHClReaction({
        particleForm: marbleForm,
        hclConcentrationM: marbleConcM,
        temperatureC: 25,
        elapsedTimeS: marbleElapsedS,
      }),
    [marbleForm, marbleConcM, marbleElapsedS],
  );

  const h2o2Result = useMemo(
    () =>
      evaluateH2O2Catalysis({
        hasCatalyst: h2o2HasCatalyst,
        catalystMassG: 1.0,
        concentrationPct: h2o2ConcPct,
        elapsedTimeS: h2o2ElapsedS,
      }),
    [h2o2HasCatalyst, h2o2ConcPct, h2o2ElapsedS],
  );

  // 若硫代硫酸鈉已經完全遮蔽，自動停止碼錶方便記錄
  useEffect(() => {
    if (thioResult.isCrossObscured && thioElapsedS !== thioResult.obscureTimeS) setThioElapsedS(thioResult.obscureTimeS);
    if (scenario === 'thiosulfate' && thioRunning && thioResult.isCrossObscured) {
      setThioRunning(false);
    }
  }, [scenario, setThioRunning, thioRunning, thioResult.isCrossObscured, thioElapsedS, thioResult.obscureTimeS]);

  const activeEffectiveCollisionPercent =
    scenario === 'thiosulfate'
      ? thioResult.effectiveCollisionPercent
      : scenario === 'marble'
        ? marbleResult.effectiveCollisionIndex
        : h2o2Result.effectiveCollisionPercent;

  const activeEaRelative =
    scenario === 'h2o2' ? h2o2Result.activationEnergyRelative : 1.0;

  useEffect(() => {
    onObservationChange?.({
      scenario,
      temperatureC,
      thiosulfateElapsedS: thioElapsedS,
      thiosulfateObscured: thioResult.isCrossObscured,
      thiosulfateTrials: thioTrials,
      marbleForm,
      marbleHclConcM: marbleConcM,
      marbleGasMl: marbleResult.gasVolumeMl,
      h2o2HasCatalyst,
      h2o2ConcentrationPct: h2o2ConcPct,
      h2o2OxygenMl: h2o2Result.oxygenVolumeMl,
      effectiveCollisionPercent: activeEffectiveCollisionPercent,
      activationEnergyRelative: activeEaRelative,
    });
  }, [
    scenario,
    temperatureC,
    thioElapsedS,
    thioResult.isCrossObscured,
    thioTrials,
    marbleForm,
    marbleConcM,
    marbleResult.gasVolumeMl,
    h2o2HasCatalyst,
    h2o2ConcPct,
    h2o2Result.oxygenVolumeMl,
    activeEffectiveCollisionPercent,
    activeEaRelative,
    onObservationChange,
  ]);

  const handleSelectTemperature = (nextTemp: number) => {
    setTemperatureC(nextTemp);
    setThioElapsedS(0);
    setThioRunning(false);
  };

  const handleFastForwardObscure = () => {
    if (!thioResult.isValid) return;
    setThioRunning(false);
    setThioElapsedS(thioResult.obscureTimeS);
  };

  const handleRecordThiosulfateTrial = () => {
    if (!thioResult.isValid || !thioResult.isCrossObscured) return;
    const measuredTimeS = thioResult.obscureTimeS;
    const reciprocalRatePerS = 1 / measuredTimeS;
    const trialId = `m08-thio-${temperatureC}-${Date.now()}`;
    setThioElapsedS(measuredTimeS);
    setThioRunning(false);
    setThioTrials((prev) => {
      const filtered = prev.filter((t) => Math.abs(t.temperatureC - temperatureC) > 0.4);
      return [...filtered, { id: trialId, temperatureC, timeS: measuredTimeS, reciprocalRatePerS }].sort(
        (a, b) => a.temperatureC - b.temperatureC,
      );
    });
    onRecordDataPoint?.(
      buildThiosulfatePlotDataPoint(trialId, temperatureC, measuredTimeS),
    );
  };

  const thioPlotDataPoints: DataPoint[] = useMemo(
    () =>
      thioTrials.map((trial) =>
        buildThiosulfatePlotDataPoint(trial.id, trial.temperatureC, trial.timeS),
      ),
    [thioTrials],
  );

  return (
    <div data-testid="m08-sub2-reaction-rate" className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden">
      {/* 反應速率三大情境分頁 */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1 shadow-sm">
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            data-testid="m08-rate-tab-thiosulfate"
            onClick={() => setScenario('thiosulfate')}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs font-bold ${
              scenario === 'thiosulfate' ? 'border-teal-700 bg-teal-700 text-white' : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
            }`}
          >
            <Timer className="h-4 w-4" aria-hidden="true" />
            <span>① 硫代硫酸鈉遮蔽 (1/t)</span>
          </button>
          <button
            type="button"
            data-testid="m08-rate-tab-marble"
            onClick={() => setScenario('marble')}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs font-bold ${
              scenario === 'marble' ? 'border-teal-700 bg-teal-700 text-white' : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
            }`}
          >
            <Layers className="h-4 w-4" aria-hidden="true" />
            <span>② 大理岩表面積與濃度</span>
          </button>
          <button
            type="button"
            data-testid="m08-rate-tab-h2o2"
            onClick={() => setScenario('h2o2')}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs font-bold ${
              scenario === 'h2o2' ? 'border-teal-700 bg-teal-700 text-white' : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
            }`}
          >
            <Gauge className="h-4 w-4" aria-hidden="true" />
            <span>③ 雙氧水＋MnO₂ 催化</span>
          </button>
        </div>

        <span
          data-testid="m08-rate-collision-badge"
          className="rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 font-mono text-sm font-extrabold text-indigo-950"
        >
          {scenario === 'marble' ? '碰撞指數' : '有效碰撞'} {activeEffectiveCollisionPercent.toFixed(1)}{scenario === 'marble' ? '' : '%'}
        </span>
      </div>

      {scenario === 'thiosulfate' ? (
        <div className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden">
          <div className="grid flex-1 min-h-0 grid-cols-1 gap-2 overflow-hidden lg:grid-cols-12">
            <div className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-sm lg:col-span-6">
              <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/90 px-3 py-1.5">
                <span data-testid="m08-thio-time-readout" className="font-mono text-lg sm:text-xl font-extrabold text-slate-900 tabular-nums">
                  {thioResult.isCrossObscured ? formatPhysicalState(thioResult.obscureTimeState).text : `t = ${thioElapsedS.toFixed(2)} s`}
                </span>
                <span data-testid="m08-thio-rate-readout" className="font-mono text-lg sm:text-xl font-extrabold text-teal-800 tabular-nums">
                  1/t = {thioResult.isCrossObscured ? formatPhysicalState(thioResult.reciprocalRateState).text : '—'}
                </span>
              </div>
              <div className="flex flex-1 min-h-0 w-full items-center justify-center overflow-hidden bg-slate-50/60 p-2">
                <svg
                  viewBox="0 0 280 210"
                  preserveAspectRatio="xMidYMid meet"
                  className="h-full w-full max-h-full select-none"
                  data-testid="m08-thio-flask-svg"
                  role="img"
                  aria-label="俯視錐形瓶底部十字記號被硫沉澱遮蔽示意圖"
                >
                  <rect x="40" y="18" width="200" height="162" rx="10" fill="#ffffff" stroke="#cbd5e1" strokeWidth="2" />
                  <g opacity={Math.max(0.03, thioResult.crossVisibility01)}>
                    <line x1="140" y1="62" x2="140" y2="136" stroke="#0f172a" strokeWidth="8" strokeLinecap="round" />
                    <line x1="103" y1="99" x2="177" y2="99" stroke="#0f172a" strokeWidth="8" strokeLinecap="round" />
                  </g>
                  <circle cx="140" cy="99" r="64" fill="#fde047" opacity={Math.min(0.95, 0.08 + (1 - thioResult.crossVisibility01) * 0.9)} stroke="#64748b" strokeWidth="3" />
                  <circle cx="140" cy="99" r="30" fill="none" stroke="#475569" strokeWidth="2" />
                  <text x="140" y="196" textAnchor="middle" fill="#0f172a" fontSize="11.5" fontWeight="700">
                    {thioResult.isCrossObscured ? `「＋」字已遮蔽！t = ${thioElapsedS.toFixed(2)} s` : `可見度 ${Math.round(thioResult.crossVisibility01 * 100)}%`}
                  </text>
                </svg>
              </div>
            </div>

            <div className="flex min-h-0 flex-col gap-1 overflow-y-auto rounded-2xl border border-slate-300 bg-white p-2.5 shadow-sm lg:col-span-6">
              <div className="flex items-center justify-between text-xs font-bold text-slate-900">
                <span>同樣濁度下，時間越短，1/t 越大</span>
                <span data-testid="m08-thio-slider-status" className="font-mono text-teal-800">{temperatureC}°C · {thioTrials.length} 點</span>
              </div>
              <LivePlotter
                dataPoints={thioPlotDataPoints}
                series={[{ key: 'reciprocalRate', label: '速率指標 1/t', color: '#0f766e', unit: 's⁻¹', precision: 4 }]}
                xLabel="反應溫度 T"
                xUnit="°C"
                xPrecision={0}
                yLabel="1/t (s⁻¹)"
                defaultShowTrendline={false}
                emptyTitle="等待採集不同溫度下的 1/t 數據"
                emptyHint="切換溫度並點「推進至遮蔽」→「記錄 1/t」"
              />
            </div>
          </div>

          <div className="shrink-0 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 shadow-sm">
            <div className="flex flex-wrap items-center gap-1">
              {TEMP_PRESETS_C.map((tPreset) => (
                <button
                  key={tPreset}
                  type="button"
                  data-testid={`m08-thio-temp-${tPreset}`}
                  onClick={() => handleSelectTemperature(tPreset)}
                  className={`min-h-[44px] min-w-[44px] rounded-xl border px-2.5 text-xs font-bold ${
                    temperatureC === tPreset ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 bg-slate-50 text-slate-800'
                  }`}
                >
                  {tPreset}°C
                </button>
              ))}
            </div>

            <label className="flex min-w-[140px] flex-1 items-center gap-1.5 text-xs font-bold text-slate-800">
              <input
                type="range"
                min={15}
                max={65}
                step={1}
                value={temperatureC}
                data-testid="m08-thio-temp-slider"
                onChange={(e) => handleSelectTemperature(Number(e.target.value))}
                className="min-h-[44px] flex-1 accent-teal-700"
              />
              <span className="w-11 shrink-0 text-right font-mono text-teal-800">{temperatureC}°C</span>
            </label>

            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                data-testid="m08-thio-stopwatch-toggle"
                onClick={() => { if (thioResult.isCrossObscured) setThioElapsedS(0); setThioRunning(!thioRunning); }}
                className={`inline-flex min-h-[44px] items-center gap-1 rounded-xl border px-2.5 text-xs font-bold ${
                  thioRunning ? 'border-amber-700 bg-amber-700 text-white' : 'border-teal-700 bg-teal-700 text-white'
                }`}
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{thioRunning ? '暫停' : thioResult.isCrossObscured ? '再測' : '計時'}</span>
              </button>
              <button
                type="button"
                data-testid="m08-thio-fast-obscure"
                onClick={handleFastForwardObscure}
                className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-slate-50 px-2.5 text-xs font-bold text-slate-800"
              >
                <StepForward className="h-3.5 w-3.5" aria-hidden="true" />
                <span>推進至遮蔽</span>
              </button>
              <button
                type="button"
                data-testid="m08-thio-record-point"
                disabled={!thioResult.isCrossObscured || !thioResult.isValid}
                onClick={handleRecordThiosulfateTrial}
                className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-sky-700 bg-sky-700 px-2.5 text-xs font-bold text-white disabled:opacity-40"
              >
                <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
                <span>記錄 1/t</span>
              </button>
            </div>
          </div>
        </div>
      ) : scenario === 'marble' ? (
        <div className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden">
          <div className="flex flex-1 min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-sm">
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/90 px-3 py-1.5">
              <div className="flex flex-wrap items-center gap-3">
                <span className="flex items-baseline gap-1 text-xs font-bold text-slate-700">
                  收集 CO₂
                  <span className="font-mono text-lg sm:text-xl font-extrabold text-teal-800 tabular-nums">
                    {formatPhysicalState(marbleResult.gasState).text} / {marbleResult.maxGasVolumeMl} mL
                  </span>
                </span>
                <span className="flex items-baseline gap-1 text-xs font-bold text-sky-800">
                  初速率
                  <span className="font-mono text-lg sm:text-xl font-extrabold text-sky-700 tabular-nums">
                    {marbleResult.initialRateMlPerS.toFixed(2)} mL/s
                  </span>
                </span>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-mono text-xs font-bold text-slate-800">
                  表面積 {marbleResult.surfaceAreaFactor.toFixed(1)}×
                </span>
              </div>
              <span className="font-mono text-sm font-extrabold text-slate-700">t = {marbleElapsedS.toFixed(1)} s</span>
            </div>

            <div className="flex flex-1 min-h-0 w-full items-center justify-center overflow-hidden bg-slate-50/60 p-2">
              <svg viewBox="0 0 360 190" preserveAspectRatio="xMidYMid meet" className="h-full w-full max-h-full select-none" role="img" aria-label="大理岩與鹽酸反應集氣裝置示意圖">
                <path d="M 50 48 L 50 155 Q 50 165 60 165 L 145 165 Q 155 165 155 155 L 155 48" fill="none" stroke="#334155" strokeWidth="3" />
                <rect x="53" y="90" width="99" height="72" rx="4" fill="#e0f2fe" />
                {marbleForm === 'block' && <rect x="86" y="138" width="32" height="20" rx="4" fill="#cbd5e1" stroke="#475569" strokeWidth="2" />}
                {marbleForm === 'granule' && (
                  <g>{[0, 1, 2, 3].map((i) => <circle key={i} cx={75 + i * 18} cy={148} r="7" fill="#cbd5e1" stroke="#475569" strokeWidth="1.5" />)}</g>
                )}
                {marbleForm === 'powder' && (
                  <g>{[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => <circle key={i} cx={66 + i * 8} cy={154 - (i % 2) * 5} r="3" fill="#94a3b8" />)}</g>
                )}
                <polyline points="103,48 103,26 200,26 200,66" fill="none" stroke="#334155" strokeWidth="3" />
                <rect x="200" y="52" width="126" height="30" rx="4" fill="#ffffff" stroke="#334155" strokeWidth="2" />
                <rect x="202" y="54" width={Math.min(118, marbleResult.completionRatio01 * 118)} height="26" fill="#bbf7d0" />
                <text x="263" y="106" textAnchor="middle" fill="#0f172a" fontSize="11.5" fontWeight="700">
                  CO₂：{marbleResult.gasVolumeMl.toFixed(1)} / {marbleResult.maxGasVolumeMl} mL
                </text>
                <text x="263" y="128" textAnchor="middle" fill="#0369a1" fontSize="11" fontWeight="700">
                  初始速率：{marbleResult.initialRateMlPerS.toFixed(2)} mL/s
                </text>
              </svg>
            </div>
          </div>

          <div className="shrink-0 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 shadow-sm">
            <div className="flex flex-wrap items-center gap-1">
              {([['block', '大塊 1×'], ['granule', '碎粒 2.2×'], ['powder', '粉末 4.5×']] as const).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  data-testid={`m08-marble-form-${id}`}
                  onClick={() => setMarbleForm(id)}
                  className={`min-h-[44px] rounded-xl border px-2.5 text-xs font-bold ${
                    marbleForm === id ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 bg-slate-50 text-slate-800'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1 border-l border-slate-200 pl-2">
              {[0.5, 1.0, 2.0].map((conc) => (
                <button
                  key={conc}
                  type="button"
                  data-testid={`m08-marble-conc-${conc}`}
                  onClick={() => setMarbleConcM(conc)}
                  className={`min-h-[44px] min-w-[44px] rounded-xl border px-2.5 text-xs font-bold ${
                    marbleConcM === conc ? 'border-teal-700 bg-teal-700 text-white' : 'border-slate-300 bg-slate-50 text-slate-800'
                  }`}
                >
                  {conc.toFixed(1)}M
                </button>
              ))}
            </div>
            <label className="flex min-w-[160px] flex-1 items-center gap-2 text-xs font-bold text-slate-800">
              <span className="shrink-0">時間 t</span>
              <input
                type="range"
                min={0}
                max={40}
                step={0.5}
                value={marbleElapsedS}
                data-testid="m08-marble-time-slider"
                onChange={(e) => setMarbleElapsedS(Number(e.target.value))}
                className="min-h-[44px] flex-1 accent-teal-700"
              />
              <span className="w-11 shrink-0 text-right font-mono text-teal-800">{marbleElapsedS.toFixed(1)}s</span>
            </label>
          </div>
        </div>
      ) : (
        /* ③ 雙氧水 + 二氧化錳催化 */
        <div className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden">
          <div className="flex flex-1 min-h-0 flex-col justify-center gap-4 overflow-hidden rounded-2xl border border-slate-300 bg-white p-4 shadow-sm">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-center">
                <div className="text-xs font-bold text-slate-500">已產生氧氣 (t={h2o2ElapsedS.toFixed(1)}s)</div>
                <div className="mt-1 font-mono text-2xl sm:text-3xl font-extrabold text-teal-800 tabular-nums">
                  {formatPhysicalState(h2o2Result.oxygenState).text}
                </div>
                <div className="mt-1 font-mono text-xs text-slate-600">總產量上限 {h2o2Result.maxOxygenVolumeMl} mL</div>
              </div>
              <div className="rounded-2xl border border-indigo-200 bg-indigo-50/60 p-4 text-center">
                <div className="text-xs font-bold text-indigo-700">相對活化能 Ea</div>
                <div className="mt-1 font-mono text-2xl sm:text-3xl font-extrabold text-indigo-900 tabular-nums">
                  {(h2o2Result.activationEnergyRelative * 100).toFixed(0)}%
                </div>
                <div className="mt-1 text-xs font-bold text-indigo-800">有效碰撞 {h2o2Result.effectiveCollisionPercent.toFixed(1)}%</div>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-center">
                <div className="text-xs font-bold text-slate-500">MnO₂ 催化劑質量</div>
                <div className="mt-1 font-mono text-2xl sm:text-3xl font-extrabold text-slate-900 tabular-nums">
                  {h2o2Result.catalystMassBeforeG.toFixed(1)} → {h2o2Result.catalystMassAfterG.toFixed(1)} g
                </div>
                <div className="mt-1 text-xs font-bold text-emerald-700">反應前後質量不變</div>
              </div>
            </div>

            <div className="mx-auto w-full max-w-3xl space-y-2">
              <div className="flex items-center justify-between text-sm font-bold text-slate-800">
                <span>有效碰撞比例</span>
                <span className="font-mono text-teal-800">{h2o2Result.effectiveCollisionPercent.toFixed(1)}%</span>
              </div>
              <div className="h-6 w-full overflow-hidden rounded-full bg-slate-200">
                <div className="h-full bg-teal-600 transition-all" style={{ width: `${h2o2Result.effectiveCollisionPercent}%` }} />
              </div>
            </div>
          </div>

          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 shadow-sm">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                data-testid="m08-h2o2-catalyst-toggle"
                aria-pressed={h2o2HasCatalyst}
                onClick={() => setH2o2HasCatalyst((prev) => !prev)}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs font-bold ${
                  h2o2HasCatalyst ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 bg-slate-50 text-slate-800'
                }`}
              >
                <Flame className="h-4 w-4" aria-hidden="true" />
                <span>{h2o2HasCatalyst ? '已加 MnO₂ (1.0g)' : '未加催化劑'}</span>
              </button>
              <button
                type="button"
                onClick={() => setH2o2ElapsedS(0)}
                className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs font-bold text-slate-800"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                <span>歸零時間</span>
              </button>
            </div>
            <div className="flex items-center gap-1">
              <span className="text-xs font-bold text-slate-800">雙氧水濃度：</span>
              {[3, 6, 12].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  data-testid={`m08-h2o2-conc-${pct}`}
                  onClick={() => setH2o2ConcPct(pct)}
                  className={`min-h-[44px] min-w-[44px] rounded-xl border px-3 text-xs font-bold ${
                    h2o2ConcPct === pct ? 'border-teal-700 bg-teal-700 text-white' : 'border-slate-300 bg-slate-50 text-slate-800'
                  }`}
                >
                  {pct}%
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
