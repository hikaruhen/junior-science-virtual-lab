import { type ReactNode, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AudioLines,
  Cylinder,
  Gauge,
  Pause,
  Play,
  Radio,
  RotateCcw,
  StepForward,
  Waves,
} from 'lucide-react';
import {
  createDefaultPlayIntentState,
  type DataPoint,
  type PlayIntentState,
  type PlaybackSpeed,
  type SimulationMode,
} from '../../types/simulation';
import {
  SubExpAirColumnResonance,
  type SubExpAirColumnResonanceObservation,
} from './SubExpAirColumnResonance';
import {
  SubExpEchoRanging,
  type SubExpEchoRangingObservation,
} from './SubExpEchoRanging';
import {
  SubExpOscilloscopeAudio,
  type SubExpOscilloscopeObservation,
} from './SubExpOscilloscopeAudio';
import {
  SubExpStringWave,
  type SubExpStringWaveObservation,
} from './SubExpStringWave';
import {
  SubExpTransverseLongitudinal,
  type SubExpTransverseLongitudinalObservation,
} from './SubExpTransverseLongitudinal';

export type M03SubExperimentId =
  | 'sub1_transverse_longitudinal'
  | 'sub2_oscilloscope_audio'
  | 'sub3_echo_ranging'
  | 'sub4_air_column'
  | 'sub5_string_wave';

export interface M03ModuleProps {
  /** 預設開啟的子實驗分頁 */
  initialSubExperiment?: M03SubExperimentId;
  /** 受控子實驗分頁（供任務面板快速跳轉） */
  activeSubExperiment?: M03SubExperimentId;
  onSubExperimentChange?: (subExp: M03SubExperimentId) => void;
  /** 外部傳入目前模式（自由探究 / 過關任務） */
  mode?: SimulationMode;
  /** 外部傳入四層架構之 playIntent（預設暫停待命） */
  playIntent?: PlayIntentState;
  /** 重設計數器（僅於使用者明確點擊重設時遞增，切換模式不重設） */
  resetCounter?: number;
  /** 記錄數據點至共用的 DataTable / LivePlotter */
  onRecordDataPoint?: (point: DataPoint) => void;
  /** 回報子實驗 1 橫波／縱波參數觀察值（供過關任務判定） */
  onWaveObservationChange?: (obs: SubExpTransverseLongitudinalObservation) => void;
  /** 回報子實驗 2 示波器／音叉參數觀察值（供過關任務判定） */
  onOscilloscopeObservationChange?: (obs: SubExpOscilloscopeObservation) => void;
  /** 回報子實驗 3 回聲測距觀察值（供過關任務判定） */
  onEchoObservationChange?: (obs: SubExpEchoRangingObservation) => void;
  /** 回報子實驗 4 空氣柱共鳴管觀察值 */
  onAirColumnObservationChange?: (obs: SubExpAirColumnResonanceObservation) => void;
  /** 回報子實驗 5 繩波互動實驗室觀察值 */
  onStringWaveObservationChange?: (obs: SubExpStringWaveObservation) => void;
  /** 自訂覆寫子實驗 3 插槽（未提供時掛載預設 SubExpEchoRanging） */
  subExp3Slot?: ReactNode;
  /** 自訂覆寫子實驗 4 插槽（未提供時掛載預設 SubExpAirColumnResonance） */
  subExp4Slot?: ReactNode;
}

interface SubExpTabMeta {
  id: M03SubExperimentId;
  badge: string;
  title: string;
}

const SUB_EXPERIMENT_TABS: readonly SubExpTabMeta[] = [
  {
    id: 'sub1_transverse_longitudinal',
    badge: '子實驗 1',
    title: '橫波與縱波質點追蹤',
  },
  {
    id: 'sub2_oscilloscope_audio',
    badge: '子實驗 2',
    title: '深色示波器與音叉',
  },
  {
    id: 'sub3_echo_ranging',
    badge: '子實驗 3',
    title: '回聲測距與音速',
  },
  {
    id: 'sub4_air_column',
    badge: '子實驗 4',
    title: '空氣柱共鳴管',
  },
  {
    id: 'sub5_string_wave',
    badge: '子實驗 5',
    title: '繩波互動實驗室',
  },
] as const;

function renderTabIcon(id: M03SubExperimentId) {
  switch (id) {
    case 'sub1_transverse_longitudinal':
      return <Waves className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'sub2_oscilloscope_audio':
      return <AudioLines className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'sub3_echo_ranging':
      return <Radio className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'sub4_air_column':
      return <Cylinder className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'sub5_string_wave':
      return <Activity className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
}

export function M03Module({
  initialSubExperiment = 'sub1_transverse_longitudinal',
  activeSubExperiment,
  onSubExperimentChange,
  playIntent: externalPlayIntent,
  resetCounter = 0,
  onRecordDataPoint,
  onWaveObservationChange,
  onOscilloscopeObservationChange,
  onEchoObservationChange,
  onAirColumnObservationChange,
  onStringWaveObservationChange,
  subExp3Slot,
  subExp4Slot,
}: M03ModuleProps) {
  const [internalSubExp, setInternalSubExp] =
    useState<M03SubExperimentId>(initialSubExperiment);
  const [internalPlayIntent, setInternalPlayIntent] = useState<PlayIntentState>(() =>
    createDefaultPlayIntentState(1),
  );
  const [observationMarks, setObservationMarks] = useState<{
    sub1Ready: boolean;
    sub2Ready: boolean;
    sub3Ready: boolean;
    sub4Ready: boolean;
    sub5Ready: boolean;
  }>({
    sub1Ready: false,
    sub2Ready: false,
    sub3Ready: false,
    sub4Ready: false,
    sub5Ready: false,
  });

  const effectivePlayIntent = useMemo<PlayIntentState>(() => {
    const base = externalPlayIntent ?? internalPlayIntent;
    return {
      ...base,
      resetCounter: Math.max(base.resetCounter, resetCounter),
    };
  }, [externalPlayIntent, internalPlayIntent, resetCounter]);

  useEffect(() => {
    if (effectivePlayIntent.resetCounter > 0) {
      setObservationMarks({
        sub1Ready: false,
        sub2Ready: false,
        sub3Ready: false,
        sub4Ready: false,
        sub5Ready: false,
      });
    }
  }, [effectivePlayIntent.resetCounter]);

  const currentSubExp = activeSubExperiment ?? internalSubExp;

  const handleSelectSubExp = (next: M03SubExperimentId) => {
    if (activeSubExperiment === undefined) {
      setInternalSubExp(next);
    }
    onSubExperimentChange?.(next);
  };

  const handleWaveObs = (obs: SubExpTransverseLongitudinalObservation) => {
    setObservationMarks((prev) => (prev.sub1Ready ? prev : { ...prev, sub1Ready: true }));
    onWaveObservationChange?.(obs);
  };

  const handleOscObs = (obs: SubExpOscilloscopeObservation) => {
    setObservationMarks((prev) => (prev.sub2Ready ? prev : { ...prev, sub2Ready: true }));
    onOscilloscopeObservationChange?.(obs);
  };

  const handleEchoObs = (obs: SubExpEchoRangingObservation) => {
    setObservationMarks((prev) => (prev.sub3Ready ? prev : { ...prev, sub3Ready: true }));
    onEchoObservationChange?.(obs);
  };

  const handleAirColumnObs = (obs: SubExpAirColumnResonanceObservation) => {
    setObservationMarks((prev) => (prev.sub4Ready ? prev : { ...prev, sub4Ready: true }));
    onAirColumnObservationChange?.(obs);
  };

  const handleStringWaveObs = (obs: SubExpStringWaveObservation) => {
    setObservationMarks((prev) => (prev.sub5Ready ? prev : { ...prev, sub5Ready: true }));
    onStringWaveObservationChange?.(obs);
  };

  const handleStandaloneSpeed = (speed: PlaybackSpeed) => {
    setInternalPlayIntent((prev) => ({ ...prev, speed }));
  };

  const readyCount =
    (observationMarks.sub1Ready ? 1 : 0) +
    (observationMarks.sub2Ready ? 1 : 0) +
    (observationMarks.sub3Ready ? 1 : 0) +
    (observationMarks.sub4Ready ? 1 : 0) +
    (observationMarks.sub5Ready ? 1 : 0);

  return (
    <section
      data-testid="m03-module-root"
      className="flex flex-1 min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-300 bg-white text-slate-900 shadow-sm"
    >
      {/* 精簡單行子實驗分頁列 */}
      <header className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-200 bg-slate-50/90 px-2 py-1 sm:flex-nowrap">
        <nav
          role="tablist"
          aria-label="M03 子實驗切換"
          className="grid flex-1 grid-cols-2 gap-1.5 sm:grid-cols-3 md:grid-cols-5"
        >
          {SUB_EXPERIMENT_TABS.map((tab) => {
            const isActive = currentSubExp === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                data-testid={`m03-subtab-${tab.id}`}
                aria-selected={isActive}
                onClick={() => handleSelectSubExp(tab.id)}
                className={`flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border px-2.5 text-xs font-bold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                  isActive
                    ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                    : 'border-slate-300 bg-white text-slate-900 hover:bg-slate-100'
                }`}
              >
                {renderTabIcon(tab.id)}
                <span className="truncate">{tab.title}</span>
              </button>
            );
          })}
        </nav>

        <span className="hidden shrink-0 rounded-full border border-sky-300 bg-sky-50 px-2.5 py-1 font-mono text-xs font-bold whitespace-nowrap text-sky-900 lg:inline-flex">
          {readyCount}/5
        </span>
      </header>

      {/* 巨觀實驗畫布區（滿版高屏佔比） */}
      <div
        key={effectivePlayIntent.resetCounter}
        data-testid="macro-canvas-stage"
        data-canvas-theme="dark-exception"
        className="lab-grid-light flex flex-1 min-h-0 flex-col overflow-hidden p-1.5 sm:p-2"
      >
        {currentSubExp === 'sub1_transverse_longitudinal' ? (
          <SubExpTransverseLongitudinal
            playIntent={effectivePlayIntent}
            onRecordDataPoint={onRecordDataPoint}
            onObservationChange={handleWaveObs}
          />
        ) : currentSubExp === 'sub2_oscilloscope_audio' ? (
          <SubExpOscilloscopeAudio
            playIntent={effectivePlayIntent}
            onRecordDataPoint={onRecordDataPoint}
            onObservationChange={handleOscObs}
          />
        ) : currentSubExp === 'sub3_echo_ranging' ? (
          subExp3Slot ? (
            <div data-testid="m03-subexp-echo-slot">{subExp3Slot}</div>
          ) : (
            <SubExpEchoRanging
              playIntent={effectivePlayIntent}
              onRecordDataPoint={onRecordDataPoint}
              onObservationChange={handleEchoObs}
            />
          )
        ) : currentSubExp === 'sub4_air_column' ? (
          subExp4Slot ? (
            <div data-testid="m03-subexp-aircolumn-slot">{subExp4Slot}</div>
          ) : (
            <SubExpAirColumnResonance
              playIntent={effectivePlayIntent}
              onRecordDataPoint={onRecordDataPoint}
              onObservationChange={handleAirColumnObs}
            />
          )
        ) : (
          <SubExpStringWave
            playIntent={effectivePlayIntent}
            onRecordDataPoint={onRecordDataPoint}
            onObservationChange={handleStringWaveObs}
          />
        )}
      </div>

      {/* 獨立預覽模式（未傳入外部 playIntent 時）才顯示本地精簡播放列 */}
      {externalPlayIntent === undefined ? (
        <div
          data-testid="m03-standalone-playback"
          className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-3 py-2"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="m03-standalone-play-toggle"
              aria-pressed={internalPlayIntent.isPlaying}
              onClick={() =>
                setInternalPlayIntent((prev) => ({
                  ...prev,
                  isPlaying: !prev.isPlaying,
                }))
              }
              className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold text-white shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                internalPlayIntent.isPlaying
                  ? 'bg-amber-600 hover:bg-amber-700'
                  : 'bg-teal-700 hover:bg-teal-800'
              }`}
            >
              {internalPlayIntent.isPlaying ? (
                <>
                  <Pause className="h-4 w-4" aria-hidden="true" />
                  <span>暫停</span>
                </>
              ) : (
                <>
                  <Play className="h-4 w-4" aria-hidden="true" />
                  <span>播放</span>
                </>
              )}
            </button>

            <button
              type="button"
              data-testid="m03-standalone-slow"
              aria-pressed={internalPlayIntent.speed === 0.25}
              onClick={() => handleStandaloneSpeed(0.25)}
              className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border px-3 py-1.5 font-mono text-xs font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                internalPlayIntent.speed === 0.25
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
              }`}
            >
              <Gauge className="h-3.5 w-3.5" aria-hidden="true" />
              <span>慢速 0.25×</span>
            </button>

            <button
              type="button"
              data-testid="m03-standalone-normal"
              aria-pressed={internalPlayIntent.speed === 1}
              onClick={() => handleStandaloneSpeed(1)}
              className={`inline-flex min-h-[44px] min-w-[44px] items-center rounded-xl border px-3 py-1.5 font-mono text-xs font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                internalPlayIntent.speed === 1
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
              }`}
            >
              1×
            </button>

            <button
              type="button"
              data-testid="m03-standalone-step"
              onClick={() =>
                setInternalPlayIntent((prev) => ({
                  ...prev,
                  isPlaying: false,
                  stepCounter: prev.stepCounter + 1,
                }))
              }
              className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
            >
              <StepForward className="h-4 w-4" aria-hidden="true" />
              <span>單步</span>
            </button>

            <button
              type="button"
              data-testid="m03-standalone-reset"
              onClick={() =>
                setInternalPlayIntent((prev) => ({
                  ...prev,
                  isPlaying: false,
                  resetCounter: prev.resetCounter + 1,
                }))
              }
              className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>重設</span>
            </button>
          </div>

          <span className="font-mono text-xs font-semibold text-slate-600 tabular-nums">
            單步次數：{internalPlayIntent.stepCounter} · 速率 {internalPlayIntent.speed}×
          </span>
        </div>
      ) : null}
    </section>
  );
}
