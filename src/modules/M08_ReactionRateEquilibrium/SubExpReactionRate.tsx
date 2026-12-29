import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Flame,
  Gauge,
  Layers,
  Play,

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
  const [marbleElapsedS, setMarbleElapsedS] = useState<number>(0);

  // ③ 雙氧水 + 二氧化錳催化
  const [h2o2HasCatalyst, setH2o2HasCatalyst] = useState<boolean>(false);
  const [h2o2ConcPct, setH2o2ConcPct] = useState<number>(6);
  const [h2o2ElapsedS, setH2o2ElapsedS] = useState<number>(0);

  useEffect(() => {
    if (resetCounter > 0) {
      setTemperatureC(30);
      setThioElapsedS(0);
      setLocalRunning(false);
      setThioTrials([]);
      setMarbleForm('block');
      setMarbleConcM(1.0);
      setMarbleElapsedS(0);
      setH2o2HasCatalyst(false);
      setH2o2ConcPct(6);
      setH2o2ElapsedS(0);
    }
  }, [resetCounter]);

  const isPlayingActive = thioRunning;
  useEffect(()=>{
    if((scenario==='marble'&&marbleElapsedS>=40)||(scenario==='h2o2'&&h2o2ElapsedS>=40))setThioRunning(false)
  },[scenario,marbleElapsedS,h2o2ElapsedS,thioRunning])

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

  // Publish the point before the browser paints the recorded status.
  const recorded = useRef(false)
  useLayoutEffect(()=>{
    if(!thioResult.isCrossObscured){recorded.current=false;return}
    if(scenario!=='thiosulfate'||recorded.current)return
    recorded.current=true
    handleRecordThiosulfateTrial()
  },[scenario,thioResult.isCrossObscured,temperatureC])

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
            onClick={() => {setThioRunning(false);setScenario('thiosulfate')}}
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
            onClick={() => {setThioRunning(false);setScenario('marble')}}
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
            onClick={() => {setThioRunning(false);setScenario('h2o2')}}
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
                  onClick={()=>{if(thioResult.isCrossObscured)setThioElapsedS(0);setThioRunning(!thioRunning)}} style={{cursor:'pointer'}}
                  role="img"
                  aria-label="俯視錐形瓶底部十字記號被硫沉澱遮蔽示意圖"
                >
                  {[20,temperatureC].map((temp,index)=>{
                    const trial=evaluateThiosulfateObscuration({temperatureC:temp,elapsedTimeS:thioElapsedS})
                    return <g key={index} transform={`translate(${index?210:70} 99)`}>
                      <text y="-70" textAnchor="middle" fontWeight="bold" fontSize="13">{index?'實驗':'對照'} · {temp}°C</text>
                      <circle r="60" fill="#fff" stroke="#8ea9ba" strokeWidth="2"/>
                      <path d="M-28 0H28M0 -28V28" stroke="#172b43" strokeWidth="7" opacity={trial.crossVisibility01}/>
                      <circle r="58" fill="#f8d941" opacity={1-trial.crossVisibility01}/>
                      <circle r="31" stroke="#708693" fill="none"/>
                      <path d="M-48 0A48 48 0 0 1 -20 -44" fill="none" stroke="white" strokeWidth="5"/>
                    </g>
                  })}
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
                emptyHint="選好溫度後加酸，十字完全遮蔽時自動採點"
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
                <span>{thioRunning ? '暫停' : thioResult.isCrossObscured ? '再測' : '加酸計時'}</span>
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
              <span role="status" data-testid="m08-thio-record-point" className="text-xs text-teal-800 font-bold">
                {thioResult.isCrossObscured?'已自動記錄 1/t':'完全遮蔽時自動記錄'}
              </span>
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
            <div className="flex flex-1 min-h-0">
              {(['block','granule','powder'] as const).map(form=>{
                const trial=evaluateMarbleHClReaction({particleForm:form,hclConcentrationM:marbleConcM,temperatureC:25,elapsedTimeS:marbleElapsedS})
                return <GasBench key={form} label={{block:'塊狀',granule:'顆粒',powder:'粉末'}[form]} gas="CO₂" active={form===marbleForm}
                  grains={{block:1,granule:6,powder:36}[form]} volume={trial.gasVolumeMl} max={trial.maxGasVolumeMl}
                  running={thioRunning&&marbleElapsedS<40} rate={trial.initialRateMlPerS*(1-trial.completionRatio01)}
                  select={()=>{setMarbleForm(form);setThioRunning(true)}}/>
              })}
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
                  onClick={() => {setMarbleConcM(conc);setMarbleElapsedS(0)}}
                  className={`min-h-[44px] min-w-[44px] rounded-xl border px-2.5 text-xs font-bold ${
                    marbleConcM === conc ? 'border-teal-700 bg-teal-700 text-white' : 'border-slate-300 bg-slate-50 text-slate-800'
                  }`}
                >
                  {conc.toFixed(1)}M
                </button>
              ))}
            </div>
            <button className="min-h-[44px] px-3 font-bold" onClick={()=>{setMarbleElapsedS(0);setThioRunning(false)}}>重裝三組</button>
          </div>
        </div>
      ) : (
        /* ③ 雙氧水 + 二氧化錳催化 */
        <div className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden">
            <div className="flex flex-1 min-h-0 flex-col rounded-xl border bg-white">
              <div className="p-2 text-center text-sm font-bold">同濃度 · {h2o2ElapsedS.toFixed(1)} s　上限 {h2o2Result.maxOxygenVolumeMl} mL　MnO₂ {h2o2Result.catalystMassBeforeG} → {h2o2Result.catalystMassAfterG} g　有效碰撞 {h2o2Result.effectiveCollisionPercent.toFixed(1)}%</div>
              <div className="flex flex-1 min-h-0">
                {[false,true].map(hasCatalyst=>{
                  const trial=evaluateH2O2Catalysis({hasCatalyst,catalystMassG:1,concentrationPct:h2o2ConcPct,elapsedTimeS:h2o2ElapsedS})
                  return <GasBench key={String(hasCatalyst)} label={hasCatalyst?'加入 MnO₂':'純雙氧水溶液'} gas="O₂" active={hasCatalyst===h2o2HasCatalyst}
                    grains={hasCatalyst?36:0} volume={trial.oxygenVolumeMl} max={trial.maxOxygenVolumeMl}
                    running={thioRunning&&h2o2ElapsedS<40} rate={trial.rateConstantPerS*(trial.maxOxygenVolumeMl-trial.oxygenVolumeMl)}
                    select={()=>{setH2o2HasCatalyst(hasCatalyst);setThioRunning(true)}}/>
                })}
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
                  onClick={() => {setH2o2ConcPct(pct);setH2o2ElapsedS(0)}}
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

function GasBench({label,gas,active,grains,volume,max,running,rate,select}:{
  label:string;gas:string;active:boolean;grains:number;volume:number;max:number;running:boolean;rate:number;select:()=>void
}){
  const travel=78*volume/max
  const cols=Math.ceil(Math.sqrt(grains))
  return <button onClick={select} aria-pressed={active} className={`min-w-0 min-h-[44px] flex-1 rounded-xl border-2 font-bold ${active?'bg-teal-50 border-teal-600':'bg-slate-50 border-white'}`}>
    <svg viewBox="0 0 260 212" className="w-full h-full" fill="#18405a" fontSize="14">
      <text x="130" y="18" textAnchor="middle">{label} · 點瓶啟動</text>
      <path d="M60 99V62Q60 52 70 52H78" fill="none" stroke="#486679" strokeWidth="5"/>
      <path d="M73 48H81V35H170V69H81V56H73Z" stroke="#536f85" fill="#eef7fa" strokeWidth="2"/>
      <rect x="82" y="36" width="78" height="32" fill="#a5e6da" style={{transformOrigin:'82px 52px',transform:`scaleX(${volume/max})`,transition:running?'transform .5s linear':'none'}}/>
      <g data-testid="gas-piston" style={{transform:`translateX(${travel}px)`,transition:running?'transform .5s linear':'none'}}>
        <rect x="88" y="48" width="88" height="8" fill="#a4b7c6" stroke="#536f85"/>
        <rect x="82" y="36" width="8" height="32" rx="2" fill="#223d51"/>
        <rect x="175" y="39" width="5" height="26" rx="2" fill="#486679"/>
      </g>
      <path d="M170 30V46M170 58V74M83 63H165" stroke="#7994a8" strokeWidth="3"/>
      {Array.from({length:11},(_,i)=><path key={i} d={`M${82+i*7.8} 35v${i%5?5:10}`} stroke="#254557"/>)}
      <path d="M94 70V83H84M154 70V83H164" stroke="#658090" strokeWidth="3" fill="none"/>
      <path d="M46 91V116L13 180Q10 190 21 190H99Q110 190 107 180L74 116V91Z" fill="#e7f4ff" stroke="#416681" strokeWidth="3"/>
      <rect x="42" y="85" width="36" height="13" rx="3" fill="#91603e"/>
      <path d="M39 135H81L105 184H15Z" fill="#98d9fc"/>
      {Array.from({length:grains},(_,i)=><circle key={i} cx={40+(i%cols+.5)*40/cols} cy={181-(Math.floor(i/cols)+.5)*22/cols} r={10/cols*(gas==='CO₂'?Math.sqrt(1-volume/max):1)} stroke="#486074" fill={gas==='CO₂'?'white':'#293743'}/>)}
      {running&&rate>.02&&Array.from({length:Math.min(24,Math.ceil(rate*3))},(_,i)=><circle key={i} cx={42+i*13%36} r="3" stroke="#3c98bc" fill="white"><animate attributeName="cy" values="166;135" dur=".95s" begin={-i*.17+'s'} repeatCount="indefinite"/></circle>)}
      <text x="130" y="110">{gas} 集氣量</text><text x="130" y="136" fontSize="18">{volume.toFixed(1)} mL</text>
      <text x="130" y="169">{rate.toFixed(2)} mL/s</text>
    </svg>
  </button>
}
