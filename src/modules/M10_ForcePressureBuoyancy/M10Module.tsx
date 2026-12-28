import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  Anchor,
  Compass,
  Droplets,
  Gauge,
  Pause,
  Play,
  RotateCcw,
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
  SubExpBuoyancy,
  type SubExpBuoyancyObservation,
} from './SubExpBuoyancy';
import {
  SubExpHookeEquilibrium,
  type SubExpHookeEquilibriumObservation,
} from './SubExpHookeEquilibrium';
import {
  SubExpFriction,
  type SubExpFrictionObservation,
} from './SubExpFriction';
import {
  SubExpPressure,
  type SubExpPressureObservation,
} from './SubExpPressure';

export type M10SubExperimentId =
  | 'sub1_hooke_equilibrium'
  | 'sub2_friction'
  | 'sub3_pressure'
  | 'sub4_buoyancy';

export interface M10ModuleProps {
  activeSubExperiment?: M10SubExperimentId;
  onSubExperimentChange?: (subExp: M10SubExperimentId) => void;
  mode?: SimulationMode;
  playIntent?: PlayIntentState;
  resetCounter?: number;
  onRecordDataPoint?: (point: DataPoint) => void;
  onHookeEquilibriumObservationChange?: (
    obs: SubExpHookeEquilibriumObservation,
  ) => void;
  onFrictionObservationChange?: (obs: SubExpFrictionObservation) => void;
  onPressureObservationChange?: (obs: SubExpPressureObservation) => void;
  onBuoyancyObservationChange?: (obs: SubExpBuoyancyObservation) => void;
  /** 可選覆寫子實驗 3 插槽（預設直接掛載完整 SubExpPressure） */
  subExp3Slot?: ReactNode;
  /** 可選覆寫子實驗 4 插槽（預設直接掛載完整 SubExpBuoyancy） */
  subExp4Slot?: ReactNode;
}

const SUB_EXPERIMENTS: ReadonlyArray<{
  id: M10SubExperimentId;
  title: string;
  shortTitle: string;
  subtitle: string;
}> = [
  {
    id: 'sub1_hooke_equilibrium',
    title: '1. 虎克定律與鋼圈平衡',
    shortTitle: '虎克與平衡',
    subtitle: '彈簧串並聯與超限形變 · 鋼圈二力／三力水平平衡檯',
  },
  {
    id: 'sub2_friction',
    title: '2. 摩擦力探究實驗室',
    shortTitle: '摩擦力實驗',
    subtitle: '接觸面材質、正向力與面積無關性驗證 · f-F 折線與 FBD 向量',
  },
  {
    id: 'sub3_pressure',
    title: '3. 固體壓力與靜液壓',
    shortTitle: '壓力與液壓',
    subtitle: '海綿壓痕 P=F/A、水壓探針 P=hD、托里切利與帕斯卡液壓機',
  },
  {
    id: 'sub4_buoyancy',
    title: '4. 浮力與阿基米德原理',
    shortTitle: '浮力與溢水',
    subtitle: '彈簧秤視重 B=W-W\'、溢水重驗證與潛水艇懸浮配重',
  },
];

function getSubExpIcon(id: M10SubExperimentId) {
  switch (id) {
    case 'sub1_hooke_equilibrium':
      return Compass;
    case 'sub2_friction':
      return Gauge;
    case 'sub3_pressure':
      return Droplets;
    case 'sub4_buoyancy':
      return Anchor;
  }
}

export function M10Module({
  activeSubExperiment,
  onSubExperimentChange,
  playIntent: externalPlayIntent,
  resetCounter: externalResetCounter,
  onRecordDataPoint,
  onHookeEquilibriumObservationChange,
  onFrictionObservationChange,
  onPressureObservationChange,
  onBuoyancyObservationChange,
  subExp3Slot,
  subExp4Slot,
}: M10ModuleProps) {
  const [internalSubExp, setInternalSubExp] =
    useState<M10SubExperimentId>('sub1_hooke_equilibrium');
  const currentSubExp = activeSubExperiment ?? internalSubExp;

  const [internalPlayIntent, setInternalPlayIntent] = useState<PlayIntentState>(
    () => createDefaultPlayIntentState(1),
  );
  const basePlayIntent = useMemo(
    () => externalPlayIntent ?? internalPlayIntent,
    [externalPlayIntent, internalPlayIntent],
  );
  const effectiveResetCounter = Math.max(
    externalResetCounter ?? 0,
    basePlayIntent.resetCounter,
  );

  const handleToggleLocalPlay = useCallback(() => {
    if (externalPlayIntent === undefined) {
      setInternalPlayIntent((prev) => ({
        ...prev,
        isPlaying: !prev.isPlaying,
      }));
    }
  }, [externalPlayIntent]);

  const handleSelectSubExperiment = (nextId: M10SubExperimentId) => {
    // 切換子實驗分頁不得偷偷自動播放
    if (externalPlayIntent === undefined) {
      setInternalPlayIntent((prev) => ({ ...prev, isPlaying: false }));
    }
    if (activeSubExperiment === undefined) {
      setInternalSubExp(nextId);
    }
    onSubExperimentChange?.(nextId);
  };

  useEffect(() => {
    // 若外部傳入重置訊號，確保獨立模式亦維持暫停
    if (externalPlayIntent === undefined) {
      setInternalPlayIntent((prev) => ({ ...prev, isPlaying: false }));
    }
  }, [externalResetCounter, externalPlayIntent]);

  const handleStandaloneSpeed = (speed: PlaybackSpeed) => {
    setInternalPlayIntent((prev) => ({ ...prev, speed }));
  };

  return (
    <div
      data-testid="m10-module"
      className="flex flex-1 min-h-0 flex-col rounded-2xl border border-slate-300 bg-white text-slate-900 shadow-sm overflow-hidden"
    >
      {/* 精簡單行子實驗分頁切換列（對齊 M07 單行 44px 標頭） */}
      <div className="shrink-0 border-b border-slate-200 bg-slate-50/90 px-2.5 py-1.5">
        <div
          role="tablist"
          aria-label="M10 子實驗切換"
          className="grid grid-cols-2 gap-1.5 sm:grid-cols-4"
        >
          {SUB_EXPERIMENTS.map((item) => {
            const Icon = getSubExpIcon(item.id);
            const selected = currentSubExp === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                data-testid={`m10-tab-${item.id}`}
                aria-selected={selected}
                title={item.subtitle}
                onClick={() => handleSelectSubExperiment(item.id)}
                className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-bold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                  selected
                    ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                    : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate hidden sm:inline">{item.title}</span>
                <span className="truncate sm:hidden">{item.shortTitle}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 外層舞台容器：高對比淺色科學實驗室主題 */}
      <div
        data-testid="macro-canvas-stage"
        data-canvas-theme="light"
        className="lab-grid-light flex flex-1 min-h-0 flex-col overflow-hidden [&_input[type='range']]:min-h-[44px]"
      >
        {currentSubExp === 'sub1_hooke_equilibrium' ? (
          <SubExpHookeEquilibrium
            playIntent={basePlayIntent}
            resetCounter={effectiveResetCounter}
            onRecordDataPoint={onRecordDataPoint}
            onObservationChange={onHookeEquilibriumObservationChange}
          />
        ) : currentSubExp === 'sub2_friction' ? (
          <SubExpFriction
            playIntent={basePlayIntent}
            resetCounter={effectiveResetCounter}
            onRecordDataPoint={onRecordDataPoint}
            onObservationChange={onFrictionObservationChange}
          />
        ) : currentSubExp === 'sub3_pressure' ? (
          subExp3Slot ? (
            <div data-testid="m10-sub3-slot" className="flex flex-1 min-h-0 flex-col">
              {subExp3Slot}
            </div>
          ) : (
            <SubExpPressure
              playIntent={basePlayIntent}
              resetCounter={effectiveResetCounter}
              onRecordDataPoint={onRecordDataPoint}
              onObservationChange={onPressureObservationChange}
            />
          )
        ) : subExp4Slot ? (
          <div data-testid="m10-sub4-slot" className="flex flex-1 min-h-0 flex-col">
            {subExp4Slot}
          </div>
        ) : (
          <SubExpBuoyancy
            playIntent={basePlayIntent}
            resetCounter={effectiveResetCounter}
            onRecordDataPoint={onRecordDataPoint}
            onObservationChange={onBuoyancyObservationChange}
          />
        )}
      </div>

      {/* 獨立預覽模式（未傳入外部 playIntent 時）顯示本地精簡播放列 */}
      {externalPlayIntent === undefined ? (
        <div
          data-testid="m10-standalone-playback"
          className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-3 py-2"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="m10-standalone-play-toggle"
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
              data-testid="m10-standalone-step"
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
              data-testid="m10-standalone-reset"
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
