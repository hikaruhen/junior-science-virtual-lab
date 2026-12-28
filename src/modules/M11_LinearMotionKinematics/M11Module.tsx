import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  ArrowDownToLine,
  Compass,
  LineChart,
  Timer,
} from 'lucide-react';
import {
  createDefaultPlayIntentState,
  type DataPoint,
  type PlayIntentState,
  type SimulationMode,
} from '../../types/simulation';
import {
  SubExpPositionDisplacement,
  type SubExpPositionObservation,
} from './SubExpPositionDisplacement';
import {
  SubExpTickerTape,
  type SubExpTickerTapeObservation,
} from './SubExpTickerTape';
import {
  SubExpKinematicsPlots,
  type SubExpKinematicsPlotsObservation,
} from './SubExpKinematicsPlots';
import {
  SubExpFreeFall,
  type SubExpFreeFallObservation,
} from './SubExpFreeFall';

export type M11SubExperimentId =
  | 'sub1_position_displacement'
  | 'sub2_ticker_tape'
  | 'sub3_kinematics_plots'
  | 'sub4_free_fall_drag';

export interface M11ModuleProps {
  activeSubExperiment?: M11SubExperimentId;
  onSubExperimentChange?: (subExp: M11SubExperimentId) => void;
  mode?: SimulationMode;
  playIntent?: PlayIntentState;
  resetCounter?: number;
  onRecordDataPoint?: (point: DataPoint) => void;
  onPositionObservationChange?: (obs: SubExpPositionObservation) => void;
  onTickerTapeObservationChange?: (obs: SubExpTickerTapeObservation) => void;
  onKinematicsPlotsObservationChange?: (
    obs: SubExpKinematicsPlotsObservation,
  ) => void;
  onFreeFallObservationChange?: (obs: SubExpFreeFallObservation) => void;
  /** 可選覆寫插槽：子實驗 3（x-t / v-t / a-t 三圖連動探究） */
  subExp3Slot?: ReactNode;
  /** 可選覆寫插槽：子實驗 4（自由落體真空 vs 空氣阻力） */
  subExp4Slot?: ReactNode;
}

const SUB_EXPERIMENTS: ReadonlyArray<{
  id: M11SubExperimentId;
  title: string;
  shortTitle: string;
  subtitle: string;
}> = [
  {
    id: 'sub1_position_displacement',
    title: '1. 位置、位移與路徑長',
    shortTitle: '折返位移',
    subtitle: '數線小車折返軌跡 · 比較路徑長與淨位移、平均速率與平均速度',
  },
  {
    id: 'sub2_ticker_tape',
    title: '2. 打點計時器紙帶分析',
    shortTitle: '打點紙帶',
    subtitle: '60 Hz / 50 Hz 紙帶拉出 · 虛擬直尺量測 Δx 與剪段直方圖驗證 Δx = aT²',
  },
  {
    id: 'sub3_kinematics_plots',
    title: '3. 三圖連動探究',
    shortTitle: '三圖連動',
    subtitle: 'x-t / v-t / a-t 同步繪圖、切線斜率與圖下面積解析',
  },
  {
    id: 'sub4_free_fall_drag',
    title: '4. 自由落體與空氣阻力',
    shortTitle: '自由落體',
    subtitle: '真空等加速度 g = 9.8 m/s² 與大氣二次阻力終端速度對照',
  },
];

function getSubExpIcon(id: M11SubExperimentId) {
  switch (id) {
    case 'sub1_position_displacement':
      return Compass;
    case 'sub2_ticker_tape':
      return Timer;
    case 'sub3_kinematics_plots':
      return LineChart;
    case 'sub4_free_fall_drag':
      return ArrowDownToLine;
  }
}

export function M11Module({
  activeSubExperiment,
  onSubExperimentChange,
  playIntent: externalPlayIntent,
  resetCounter: externalResetCounter,
  onRecordDataPoint,
  onPositionObservationChange,
  onTickerTapeObservationChange,
  onKinematicsPlotsObservationChange,
  onFreeFallObservationChange,
  subExp3Slot,
  subExp4Slot,
}: M11ModuleProps) {
  const [internalSubExp, setInternalSubExp] = useState<M11SubExperimentId>(
    'sub1_position_displacement',
  );
  const currentSubExp = activeSubExperiment ?? internalSubExp;

  const basePlayIntent = useMemo(
    () => externalPlayIntent ?? createDefaultPlayIntentState(1),
    [externalPlayIntent],
  );
  const effectiveResetCounter =
    externalResetCounter ?? basePlayIntent.resetCounter;

  const [localPlayOverride, setLocalPlayOverride] = useState<boolean | null>(
    null,
  );

  // 外部播放意圖或重設變化時清除局部覆寫
  useEffect(() => {
    setLocalPlayOverride(null);
  }, [basePlayIntent.isPlaying, effectiveResetCounter]);

  const handleToggleLocalPlay = useCallback(() => {
    setLocalPlayOverride((prev) => !(prev ?? basePlayIntent.isPlaying));
  }, [basePlayIntent.isPlaying]);

  const handleStopLocalPlay = useCallback(() => {
    setLocalPlayOverride(false);
  }, []);

  const handleSelectSubExperiment = (nextId: M11SubExperimentId) => {
    // 切換子實驗分頁不可偷偷自動播放
    setLocalPlayOverride(false);
    if (activeSubExperiment === undefined) {
      setInternalSubExp(nextId);
    }
    onSubExperimentChange?.(nextId);
  };

  return (
    <div
      data-testid="m11-module"
      className="flex flex-1 min-h-0 flex-col rounded-2xl border border-slate-300 bg-white shadow-sm overflow-hidden"
    >
      {/* 單行 44px 子實驗分頁列 */}
      <div className="shrink-0 border-b border-slate-200 bg-slate-50/90 px-2.5 py-1">
        <div
          role="tablist"
          aria-label="M11 子實驗切換"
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
                title={item.subtitle}
                data-testid={`m11-tab-${item.id}`}
                aria-selected={selected}
                onClick={() => handleSelectSubExperiment(item.id)}
                className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-bold whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                  selected
                    ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                    : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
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

      {/* 主操作區（保持高對比淺色實驗室主題與 data-testid="macro-canvas-stage"） */}
      <div
        data-testid="macro-canvas-stage"
        data-canvas-theme="light"
        className="flex flex-1 min-h-0 flex-col overflow-hidden bg-slate-50/40 [&_input[type='range']]:min-h-[44px]"
      >
        {currentSubExp === 'sub1_position_displacement' ? (
          <SubExpPositionDisplacement
            playIntent={basePlayIntent}
            resetCounter={effectiveResetCounter}
            localPlayOverride={localPlayOverride}
            onToggleLocalPlay={handleToggleLocalPlay}
            onStopLocalPlay={handleStopLocalPlay}
            onRecordDataPoint={onRecordDataPoint}
            onObservationChange={onPositionObservationChange}
          />
        ) : currentSubExp === 'sub2_ticker_tape' ? (
          <SubExpTickerTape
            playIntent={basePlayIntent}
            resetCounter={effectiveResetCounter}
            localPlayOverride={localPlayOverride}
            onToggleLocalPlay={handleToggleLocalPlay}
            onStopLocalPlay={handleStopLocalPlay}
            onRecordDataPoint={onRecordDataPoint}
            onObservationChange={onTickerTapeObservationChange}
          />
        ) : currentSubExp === 'sub3_kinematics_plots' ? (
          subExp3Slot ?? (
            <SubExpKinematicsPlots
              playIntent={basePlayIntent}
              resetCounter={effectiveResetCounter}
              localPlayOverride={localPlayOverride}
              onToggleLocalPlay={handleToggleLocalPlay}
              onStopLocalPlay={handleStopLocalPlay}
              onRecordDataPoint={onRecordDataPoint}
              onObservationChange={onKinematicsPlotsObservationChange}
            />
          )
        ) : (
          subExp4Slot ?? (
            <SubExpFreeFall
              playIntent={basePlayIntent}
              resetCounter={effectiveResetCounter}
              localPlayOverride={localPlayOverride}
              onToggleLocalPlay={handleToggleLocalPlay}
              onStopLocalPlay={handleStopLocalPlay}
              onRecordDataPoint={onRecordDataPoint}
              onObservationChange={onFreeFallObservationChange}
            />
          )
        )}
      </div>
    </div>
  );
}
