import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  Compass,
  Orbit,
  Pause,
  Play,
  RotateCcw,
  Scale,
  StepForward,
} from 'lucide-react';
import {
  PLAYBACK_SPEED_OPTIONS,
  createDefaultPlayIntentState,
  type DataPoint,
  type PlayIntentState,
  type PlaybackSpeed,
  type SimulationMode,
} from '../../types/simulation';
import {
  SubExpCircularMotion,
  type SubExpCircularMotionObservation,
} from './SubExpCircularMotion';
import {
  SubExpGravityKepler,
  type SubExpGravityKeplerObservation,
} from './SubExpGravityKepler';
import {
  SubExpRubberStopper,
  type SubExpRubberStopperObservation,
} from './SubExpRubberStopper';

export type M13SubExperimentId =
  | 'sub1_circular_cut'
  | 'sub2_rubber_stopper'
  | 'sub3_gravity_kepler';

export interface M13ModuleProps {
  activeSubExperiment?: M13SubExperimentId;
  onSubExperimentChange?: (subExp: M13SubExperimentId) => void;
  mode?: SimulationMode;
  playIntent?: PlayIntentState;
  resetCounter?: number;
  onRecordDataPoint?: (point: DataPoint) => void;
  onCircularMotionObservationChange?: (
    obs: SubExpCircularMotionObservation,
  ) => void;
  onRubberStopperObservationChange?: (
    obs: SubExpRubberStopperObservation,
  ) => void;
  onGravityKeplerObservationChange?: (
    obs: SubExpGravityKeplerObservation,
  ) => void;
  /** 可選覆寫子實驗 3 插槽（預設直接掛載完整 SubExpGravityKepler） */
  subExp3Slot?: ReactNode;
}

const SUB_EXPERIMENTS: ReadonlyArray<{
  id: M13SubExperimentId;
  title: string;
  shortTitle: string;
  subtitle: string;
}> = [
  {
    id: 'sub1_circular_cut',
    title: '1. 等速率圓周運動與剪斷細繩',
    shortTitle: '切線飛出',
    subtitle: '即時觀察 v ⊥ Fc（90°）與斷線瞬間沿切線等速度直線慣性飛出',
  },
  {
    id: 'sub2_rubber_stopper',
    title: '2. 手搖橡皮塞向心力實驗',
    shortTitle: '手搖橡皮塞',
    subtitle: '玻璃管懸掛砝碼 Mg 提供向心力 · 紙夾停穩平衡驗證 f ∝ √M',
  },
  {
    id: 'sub3_gravity_kepler',
    title: '3. 萬有引力與克卜勒行星軌道',
    shortTitle: '萬有引力軌道',
    subtitle: '深色太空軌道畫布 · 引力平方反比、第一／第二宇宙速度與等時掃掠面積',
  },
];

function getSubExpIcon(id: M13SubExperimentId) {
  switch (id) {
    case 'sub1_circular_cut':
      return Compass;
    case 'sub2_rubber_stopper':
      return Scale;
    case 'sub3_gravity_kepler':
      return Orbit;
  }
}

export function M13Module({
  activeSubExperiment,
  onSubExperimentChange,
  playIntent: externalPlayIntent,
  resetCounter: externalResetCounter,
  onRecordDataPoint,
  onCircularMotionObservationChange,
  onRubberStopperObservationChange,
  onGravityKeplerObservationChange,
  subExp3Slot,
}: M13ModuleProps) {
  const [internalSubExp, setInternalSubExp] =
    useState<M13SubExperimentId>('sub1_circular_cut');
  const currentSubExp = activeSubExperiment ?? internalSubExp;

  const [internalPlayIntent, setInternalPlayIntent] = useState<PlayIntentState>(() =>
    createDefaultPlayIntentState(1),
  );
  const basePlayIntent = useMemo(
    () => externalPlayIntent ?? internalPlayIntent,
    [externalPlayIntent, internalPlayIntent],
  );
  const effectiveResetCounter = Math.max(
    externalResetCounter ?? 0,
    basePlayIntent.resetCounter,
  );

  const [localPlayOverride, setLocalPlayOverride] = useState<boolean | null>(
    null,
  );

  // 外部播放狀態或重設變動時清除局部覆寫
  useEffect(() => {
    setLocalPlayOverride(null);
  }, [basePlayIntent.isPlaying, effectiveResetCounter]);

  const handleToggleLocalPlay = useCallback(() => {
    if (externalPlayIntent === undefined) {
      setInternalPlayIntent((prev) => ({
        ...prev,
        isPlaying: !prev.isPlaying,
      }));
      return;
    }
    setLocalPlayOverride((prev) => !(prev ?? basePlayIntent.isPlaying));
  }, [externalPlayIntent, basePlayIntent.isPlaying]);

  const handleStopLocalPlay = useCallback(() => {
    if (externalPlayIntent === undefined) {
      setInternalPlayIntent((prev) => ({ ...prev, isPlaying: false }));
      return;
    }
    setLocalPlayOverride(false);
  }, [externalPlayIntent]);

  const handleSelectSubExperiment = (nextId: M13SubExperimentId) => {
    // 切換子實驗分頁不得偷偷自動播放
    if (externalPlayIntent === undefined) {
      setInternalPlayIntent((prev) => ({ ...prev, isPlaying: false }));
    }
    setLocalPlayOverride(false);
    if (activeSubExperiment === undefined) {
      setInternalSubExp(nextId);
    }
    onSubExperimentChange?.(nextId);
  };

  const handleStandaloneSpeed = (speed: PlaybackSpeed) => {
    setInternalPlayIntent((prev) => ({ ...prev, speed }));
  };

  return (
    <div
      data-testid="m13-module"
      className="flex flex-1 min-h-0 flex-col rounded-2xl border border-slate-300 bg-white shadow-sm overflow-hidden"
    >
      {/* 單行 44px 子實驗分頁切換列 */}
      <div className="border-b border-slate-200 bg-slate-50 px-3 py-1">
        <div
          role="tablist"
          aria-label="M13 子實驗切換"
          className="flex flex-wrap items-center gap-1.5"
        >
          {SUB_EXPERIMENTS.map((item) => {
            const Icon = getSubExpIcon(item.id);
            const selected = currentSubExp === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                data-testid={`m13-tab-${item.id}`}
                aria-selected={selected}
                onClick={() => handleSelectSubExperiment(item.id)}
                className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl border px-3 py-1 text-xs font-bold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                  selected
                    ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                    : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">{item.title}</span>
                <span className="sm:hidden">{item.shortTitle}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 外層舞台容器：依物理暗底例外規範標記 dark-exception，並保持所有按鈕／滑桿 >= 44 px */}
      <div
        data-testid="macro-canvas-stage"
        data-canvas-theme="dark-exception"
        className="lab-grid-light flex flex-1 min-h-0 flex-col overflow-hidden [&_input[type='range']]:min-h-[44px]"
      >
        {currentSubExp === 'sub1_circular_cut' ? (
          <SubExpCircularMotion
            playIntent={basePlayIntent}
            resetCounter={effectiveResetCounter}
            localPlayOverride={localPlayOverride}
            onToggleLocalPlay={handleToggleLocalPlay}
            onStopLocalPlay={handleStopLocalPlay}
            onRecordDataPoint={onRecordDataPoint}
            onObservationChange={onCircularMotionObservationChange}
          />
        ) : currentSubExp === 'sub2_rubber_stopper' ? (
          <SubExpRubberStopper
            playIntent={basePlayIntent}
            resetCounter={effectiveResetCounter}
            localPlayOverride={localPlayOverride}
            onToggleLocalPlay={handleToggleLocalPlay}
            onStopLocalPlay={handleStopLocalPlay}
            onRecordDataPoint={onRecordDataPoint}
            onObservationChange={onRubberStopperObservationChange}
          />
        ) : subExp3Slot ? (
          <div data-testid="m13-sub3-slot" className="flex flex-1 min-h-0 flex-col">
            {subExp3Slot}
          </div>
        ) : (
          <SubExpGravityKepler
            playIntent={basePlayIntent}
            resetCounter={effectiveResetCounter}
            localPlayOverride={localPlayOverride}
            onToggleLocalPlay={handleToggleLocalPlay}
            onStopLocalPlay={handleStopLocalPlay}
            onRecordDataPoint={onRecordDataPoint}
            onObservationChange={onGravityKeplerObservationChange}
          />
        )}
      </div>

      {/* 獨立預覽模式（未傳入外部 playIntent 時）才顯示本地精簡播放列 */}
      {externalPlayIntent === undefined ? (
        <div
          data-testid="m13-standalone-playback"
          className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-3 py-2"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="m13-standalone-play-toggle"
              aria-pressed={internalPlayIntent.isPlaying}
              onClick={handleToggleLocalPlay}
              className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold ${
                internalPlayIntent.isPlaying
                  ? 'border-amber-500 bg-amber-50 text-amber-950'
                  : 'border-teal-700 bg-teal-700 text-white'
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
              data-testid="m13-standalone-step"
              onClick={() =>
                setInternalPlayIntent((prev) => ({
                  ...prev,
                  isPlaying: false,
                  stepCounter: prev.stepCounter + 1,
                }))
              }
              className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800"
            >
              <StepForward className="h-4 w-4" aria-hidden="true" />
              <span>單步</span>
            </button>

            <button
              type="button"
              data-testid="m13-standalone-reset"
              onClick={() =>
                setInternalPlayIntent((prev) => ({
                  ...prev,
                  isPlaying: false,
                  resetCounter: prev.resetCounter + 1,
                }))
              }
              className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>重設</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {PLAYBACK_SPEED_OPTIONS.map((spd) => (
              <button
                key={spd}
                type="button"
                aria-pressed={internalPlayIntent.speed === spd}
                onClick={() => handleStandaloneSpeed(spd)}
                className={`min-h-[44px] min-w-[44px] rounded-lg border px-2 text-xs font-mono font-bold ${
                  internalPlayIntent.speed === spd
                    ? 'border-teal-700 bg-teal-700 text-white'
                    : 'border-slate-300 bg-white text-slate-700'
                }`}
              >
                {spd}×
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
