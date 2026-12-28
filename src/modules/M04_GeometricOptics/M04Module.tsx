import { useEffect, useMemo, useState } from 'react';
import {
  Aperture,
  Eye,
  FlipHorizontal2,
  Palette,
  ScanEye,
  Sparkles,
  Triangle,
  Trophy,
} from 'lucide-react';
import {
  createDefaultPlayIntentState,
  type DataPoint,
  type PlayIntentState,
  type SimulationMode,
} from '../../types/simulation';
import type {
  GeoLensObservation,
  GeoOpticsUnitId,
  GeoRefractionObservation,
} from './geoOptics/mountGeoOptics.js';
import { GeoOpticsWorkbench } from './GeoOpticsWorkbench';
import {
  SubExpVisionCorrection,
  type SubExpVisionCorrectionObservation,
} from './SubExpVisionCorrection';

export type M04SubExperimentId =
  | 'sub1_pinhole'
  | 'sub2_mirror'
  | 'sub3_refraction'
  | 'sub4_lens'
  | 'sub5_prism'
  | 'sub6_color'
  | 'sub7_vision';

export interface M04ModuleProps {
  initialSubExperiment?: M04SubExperimentId;
  activeSubExperiment?: M04SubExperimentId;
  onSubExperimentChange?: (subExp: M04SubExperimentId) => void;
  mode?: SimulationMode;
  showQuizInMissionMode?: boolean;
  onShowQuizInMissionModeChange?: (showQuiz: boolean) => void;
  playIntent?: PlayIntentState;
  resetCounter?: number;
  onRecordDataPoint?: (point: DataPoint) => void;
  onRefractionObservationChange?: (obs: GeoRefractionObservation) => void;
  onLensObservationChange?: (obs: GeoLensObservation) => void;
  onEyeObservationChange?: (obs: SubExpVisionCorrectionObservation) => void;
}

interface SubExpTabMeta {
  id: M04SubExperimentId;
  geoUnit?: GeoOpticsUnitId;
  title: string;
}

const SUB_EXPERIMENT_TABS: readonly SubExpTabMeta[] = [
  { id: 'sub1_pinhole', geoUnit: 'pinhole', title: '針孔成像' },
  { id: 'sub2_mirror', geoUnit: 'mirror', title: '面鏡' },
  { id: 'sub3_refraction', geoUnit: 'refraction', title: '光的折射' },
  { id: 'sub4_lens', geoUnit: 'lens', title: '透鏡' },
  { id: 'sub5_prism', geoUnit: 'prism', title: '三稜鏡與色散' },
  { id: 'sub6_color', geoUnit: 'color', title: '光與顏色' },
  { id: 'sub7_vision', title: '視力矯正' },
] as const;

function renderTabIcon(id: M04SubExperimentId) {
  switch (id) {
    case 'sub1_pinhole':
      return <Aperture className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'sub2_mirror':
      return <FlipHorizontal2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'sub3_refraction':
      return <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'sub4_lens':
      return <ScanEye className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'sub5_prism':
      return <Triangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'sub6_color':
      return <Palette className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'sub7_vision':
      return <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
}

function subExpToGeoUnit(id: M04SubExperimentId): GeoOpticsUnitId {
  const found = SUB_EXPERIMENT_TABS.find((t) => t.id === id);
  return found?.geoUnit ?? 'lens';
}

export function M04Module({
  initialSubExperiment = 'sub4_lens',
  activeSubExperiment,
  onSubExperimentChange,
  mode = 'explore',
  showQuizInMissionMode,
  onShowQuizInMissionModeChange,
  playIntent: externalPlayIntent,
  resetCounter = 0,
  onRecordDataPoint,
  onRefractionObservationChange,
  onLensObservationChange,
  onEyeObservationChange,
}: M04ModuleProps) {
  const [internalSubExp, setInternalSubExp] =
    useState<M04SubExperimentId>(initialSubExperiment);
  const [internalShowQuiz, setInternalShowQuiz] = useState<boolean>(mode === 'mission');
  const [lastGeoUnit, setLastGeoUnit] = useState<GeoOpticsUnitId>(() =>
    subExpToGeoUnit(activeSubExperiment ?? initialSubExperiment),
  );

  const effectivePlayIntent = useMemo<PlayIntentState>(() => {
    const base = externalPlayIntent ?? createDefaultPlayIntentState(1);
    return {
      ...base,
      resetCounter: Math.max(base.resetCounter, resetCounter),
    };
  }, [externalPlayIntent, resetCounter]);

  const currentSubExp = activeSubExperiment ?? internalSubExp;

  useEffect(() => {
    if (showQuizInMissionMode === undefined) {
      setInternalShowQuiz(mode === 'mission');
    }
  }, [mode, showQuizInMissionMode]);

  useEffect(() => {
    if (currentSubExp !== 'sub7_vision') {
      setLastGeoUnit(subExpToGeoUnit(currentSubExp));
    }
  }, [currentSubExp]);

  const isQuizActive =
    mode === 'mission' && (showQuizInMissionMode ?? internalShowQuiz);

  const setQuizActive = (next: boolean) => {
    if (showQuizInMissionMode === undefined) {
      setInternalShowQuiz(next);
    }
    onShowQuizInMissionModeChange?.(next);
  };

  const handleSelectSubExp = (next: M04SubExperimentId) => {
    if (activeSubExperiment === undefined) {
      setInternalSubExp(next);
    }
    onSubExperimentChange?.(next);
    if (isQuizActive) {
      setQuizActive(false);
    }
  };

  const isVisionActive = !isQuizActive && currentSubExp === 'sub7_vision';

  return (
    <section
      data-testid="m04-module-root"
      className="flex flex-1 min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-300 bg-white text-slate-900 shadow-sm"
    >
      <header className="shrink-0 flex items-center gap-1.5 border-b border-slate-200 bg-slate-50/90 px-2 py-1.5">
        <nav
          role="tablist"
          aria-label="M04 光學子單元切換"
          className="flex flex-1 min-w-0 items-center gap-1 overflow-x-auto pb-0.5"
        >
          {SUB_EXPERIMENT_TABS.map((tab) => {
            const isActive = !isQuizActive && currentSubExp === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                data-testid={`m04-subtab-${tab.id}`}
                aria-selected={isActive}
                onClick={() => handleSelectSubExp(tab.id)}
                className={`inline-flex shrink-0 min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-bold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                  isActive
                    ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                    : 'border-slate-300 bg-white text-slate-900 hover:bg-slate-100'
                }`}
              >
                {renderTabIcon(tab.id)}
                <span>{tab.title}</span>
              </button>
            );
          })}
        </nav>

        {mode === 'mission' ? (
          <button
            type="button"
            data-testid="m04-quiz-toggle-btn"
            aria-pressed={isQuizActive}
            onClick={() => setQuizActive(!isQuizActive)}
            className={`inline-flex shrink-0 min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border px-3 py-1 text-xs font-bold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
              isQuizActive
                ? 'border-amber-600 bg-amber-600 text-white shadow-sm'
                : 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
            }`}
          >
            <Trophy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>5 關測驗</span>
          </button>
        ) : null}
      </header>

      <div
        data-testid="macro-canvas-stage"
        data-canvas-theme="dark-exception"
        className="flex flex-1 min-h-0 flex-col overflow-hidden bg-slate-950/95 p-1"
      >
        <GeoOpticsWorkbench
          activeUnit={lastGeoUnit}
          activeMode={isQuizActive ? 'quiz' : 'explore'}
          hidden={isVisionActive}
          resetCounter={effectivePlayIntent.resetCounter}
          onRecordDataPoint={onRecordDataPoint}
          onRefractionObservationChange={onRefractionObservationChange}
          onLensObservationChange={onLensObservationChange}
        />

        {isVisionActive ? (
          <div
            key={effectivePlayIntent.resetCounter}
            className="flex flex-1 min-h-0 flex-col overflow-y-auto rounded-xl bg-slate-100/95 p-1.5"
          >
            <SubExpVisionCorrection
              playIntent={effectivePlayIntent}
              onRecordDataPoint={onRecordDataPoint}
              onObservationChange={onEyeObservationChange}
            />
          </div>
        ) : null}
      </div>
    </section>
  );
}
