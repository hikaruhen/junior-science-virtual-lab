import { useEffect, useMemo, useState } from 'react';
import {
  Flame,
  Gauge,
  Pause,
  Play,
  RotateCcw,
  Snowflake,
  StepForward,
  Sun,
  Thermometer,
} from 'lucide-react';
import {
  createDefaultPlayIntentState,
  type DataPoint,
  type PlayIntentState,
  type PlaybackSpeed,
  type SimulationMode,
} from '../../types/simulation';
import {
  SubExpHeatTransfer,
  type SubExpHeatTransferObservation,
} from './SubExpHeatTransfer';
import {
  SubExpPhaseChange,
  type SubExpPhaseChangeObservation,
} from './SubExpPhaseChange';
import {
  SubExpSpecificHeat,
  type SubExpSpecificHeatObservation,
} from './SubExpSpecificHeat';
import {
  SubExpThermalEquilibrium,
  type SubExpThermalEquilibriumObservation,
} from './SubExpThermalEquilibrium';

export type M05SubExperimentId =
  | 'sub1_specific_heat'
  | 'sub2_thermal_equilibrium'
  | 'sub3_phase_change'
  | 'sub4_heat_transfer';

export interface M05ModuleProps {
  initialSubExperiment?: M05SubExperimentId;
  activeSubExperiment?: M05SubExperimentId;
  onSubExperimentChange?: (subExp: M05SubExperimentId) => void;
  mode?: SimulationMode;
  playIntent?: PlayIntentState;
  resetCounter?: number;
  onSetPlaying?: (playing: boolean) => void;
  onRecordDataPoint?: (point: DataPoint) => void;
  onSpecificHeatObservationChange?: (obs: SubExpSpecificHeatObservation) => void;
  onThermalEquilibriumObservationChange?: (obs: SubExpThermalEquilibriumObservation) => void;
  onPhaseChangeObservationChange?: (obs: SubExpPhaseChangeObservation) => void;
  onHeatTransferObservationChange?: (obs: SubExpHeatTransferObservation) => void;
}

interface SubExpTabMeta {
  id: M05SubExperimentId;
  badge: string;
  title: string;
}

const SUB_EXPERIMENT_TABS: readonly SubExpTabMeta[] = [
  { id: 'sub1_specific_heat', badge: '1', title: '比熱加熱台' },
  { id: 'sub2_thermal_equilibrium', badge: '2', title: '冷熱量熱器' },
  { id: 'sub3_phase_change', badge: '3', title: '三態相變' },
  { id: 'sub4_heat_transfer', badge: '4', title: '熱傳播沙盒' },
] as const;

function renderTabIcon(id: M05SubExperimentId) {
  switch (id) {
    case 'sub1_specific_heat':
      return <Thermometer className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'sub2_thermal_equilibrium':
      return <Flame className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'sub3_phase_change':
      return <Snowflake className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'sub4_heat_transfer':
      return <Sun className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
}

export function M05Module({
  initialSubExperiment = 'sub1_specific_heat',
  activeSubExperiment,
  onSubExperimentChange,
  mode: _mode = 'explore',
  playIntent: externalPlayIntent,
  resetCounter = 0,
  onSetPlaying,
  onRecordDataPoint,
  onSpecificHeatObservationChange,
  onThermalEquilibriumObservationChange,
  onPhaseChangeObservationChange,
  onHeatTransferObservationChange,
}: M05ModuleProps) {
  const [internalSubExp, setInternalSubExp] =
    useState<M05SubExperimentId>(initialSubExperiment);
  const [internalPlayIntent, setInternalPlayIntent] = useState<PlayIntentState>(() =>
    createDefaultPlayIntentState(1),
  );

  const effectivePlayIntent = useMemo<PlayIntentState>(() => {
    const base = externalPlayIntent ?? internalPlayIntent;
    return {
      ...base,
      resetCounter: Math.max(base.resetCounter, resetCounter),
    };
  }, [externalPlayIntent, internalPlayIntent, resetCounter]);

  const currentSubExp = activeSubExperiment ?? internalSubExp;

  const handleRequestPlay = () => {
    if (onSetPlaying) {
      onSetPlaying(true);
    } else {
      setInternalPlayIntent((prev) => ({ ...prev, isPlaying: true }));
    }
  };

  const handleRequestPause = () => {
    if (onSetPlaying) {
      onSetPlaying(false);
    } else {
      setInternalPlayIntent((prev) => ({ ...prev, isPlaying: false }));
    }
  };

  const handleSelectSubExp = (next: M05SubExperimentId) => {
    // 切換子實驗時先回到待命暫停，避免不同實驗台互相干擾
    handleRequestPause();
    if (activeSubExperiment === undefined) {
      setInternalSubExp(next);
    }
    onSubExperimentChange?.(next);
  };

  const handleStandaloneSpeed = (speed: PlaybackSpeed) => {
    setInternalPlayIntent((prev) => ({ ...prev, speed }));
  };

  useEffect(() => {
    // 當外部 resetCounter 變更時維持乾淨待命
  }, [effectivePlayIntent.resetCounter]);

  return (
    <section
      data-testid="m05-module-root"
      className="flex flex-1 min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-300 bg-white text-slate-900 shadow-sm"
    >
      {/* 單行 44px 四子實驗分頁列 */}
      <header className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-200 bg-slate-50/90 px-2.5 py-1.5">
        <nav
          role="tablist"
          aria-label="M05 子實驗切換"
          className="grid flex-1 min-w-0 grid-cols-2 gap-1.5 sm:grid-cols-4"
        >
          {SUB_EXPERIMENT_TABS.map((tab) => {
            const isActive = currentSubExp === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                data-testid={`m05-subtab-${tab.id}`}
                aria-selected={isActive}
                onClick={() => handleSelectSubExp(tab.id)}
                className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border px-2 py-1 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                  isActive
                    ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                    : 'border-slate-300 bg-white text-slate-900 hover:bg-slate-100'
                }`}
              >
                {renderTabIcon(tab.id)}
                <span className="truncate">
                  {tab.badge}. {tab.title}
                </span>
              </button>
            );
          })}
        </nav>
      </header>

      {/* 巨觀實驗畫布區（桌面鎖定滿幅，手機／窄平板直向允許垂直捲動防擠壓） */}
      <div
        key={effectivePlayIntent.resetCounter}
        data-testid="macro-canvas-stage"
        data-canvas-theme="light"
        className="lab-grid-light flex flex-1 min-h-0 flex-col overflow-y-auto lg:overflow-hidden p-1.5"
      >
        {currentSubExp === 'sub1_specific_heat' ? (
          <SubExpSpecificHeat
            playIntent={effectivePlayIntent}
            onRequestPlay={handleRequestPlay}
            onRequestPause={handleRequestPause}
            onRecordDataPoint={onRecordDataPoint}
            onObservationChange={onSpecificHeatObservationChange}
          />
        ) : currentSubExp === 'sub2_thermal_equilibrium' ? (
          <SubExpThermalEquilibrium
            playIntent={effectivePlayIntent}
            onRequestPlay={handleRequestPlay}
            onRequestPause={handleRequestPause}
            onRecordDataPoint={onRecordDataPoint}
            onObservationChange={onThermalEquilibriumObservationChange}
          />
        ) : currentSubExp === 'sub3_phase_change' ? (
          <SubExpPhaseChange
            playIntent={effectivePlayIntent}
            onRequestPlay={handleRequestPlay}
            onRequestPause={handleRequestPause}
            onRecordDataPoint={onRecordDataPoint}
            onObservationChange={onPhaseChangeObservationChange}
          />
        ) : (
          <SubExpHeatTransfer
            playIntent={effectivePlayIntent}
            onRequestPlay={handleRequestPlay}
            onRequestPause={handleRequestPause}
            onRecordDataPoint={onRecordDataPoint}
            onObservationChange={onHeatTransferObservationChange}
          />
        )}
      </div>

      {/* 獨立預覽模式播放列 */}
      {externalPlayIntent === undefined ? (
        <div
          data-testid="m05-standalone-playback"
          className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-3 py-2"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="m05-standalone-play-toggle"
              aria-pressed={internalPlayIntent.isPlaying}
              onClick={() =>
                setInternalPlayIntent((prev) => ({
                  ...prev,
                  isPlaying: !prev.isPlaying,
                }))
              }
              className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold text-white shadow-sm ${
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
                  <span>開始</span>
                </>
              )}
            </button>
            {([0.25, 1, 2] as const).map((sp) => (
              <button
                key={sp}
                type="button"
                aria-pressed={internalPlayIntent.speed === sp}
                onClick={() => handleStandaloneSpeed(sp)}
                className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border px-3 py-1.5 font-mono text-xs font-bold ${
                  internalPlayIntent.speed === sp
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                }`}
              >
                {sp === 0.25 ? <Gauge className="h-3.5 w-3.5" aria-hidden="true" /> : null}
                <span>{sp}×</span>
              </button>
            ))}
            <button
              type="button"
              onClick={() =>
                setInternalPlayIntent((prev) => ({
                  ...prev,
                  isPlaying: false,
                  stepCounter: prev.stepCounter + 1,
                }))
              }
              className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
            >
              <StepForward className="h-4 w-4" aria-hidden="true" />
              <span>單步</span>
            </button>
            <button
              type="button"
              onClick={() =>
                setInternalPlayIntent((prev) => ({
                  ...prev,
                  isPlaying: false,
                  resetCounter: prev.resetCounter + 1,
                }))
              }
              className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 hover:bg-rose-50 hover:text-rose-900"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>重設</span>
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
