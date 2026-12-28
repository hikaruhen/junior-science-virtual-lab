import { useState } from 'react';
import {
  ArrowLeftRight,
  FlaskConical,
  Gauge,
} from 'lucide-react';
import type {
  DataPoint,
  PlayIntentState,
  SimulationMode,
} from '../../types/simulation';
import {
  SubExpElectrolyteNeutralization,
  type SubExpElectrolyteObservation,
} from './SubExpElectrolyteNeutralization';
import {
  SubExpReactionRate,
  type SubExpReactionRateObservation,
} from './SubExpReactionRate';
import {
  SubExpChemicalEquilibrium,
  type SubExpChemicalEquilibriumObservation,
} from './SubExpChemicalEquilibrium';

export type M08SubExperimentId =
  | 'sub1_electrolyte'
  | 'sub2_reaction_rate'
  | 'sub3_equilibrium';

export interface M08ModuleProps {
  initialSubExperiment?: M08SubExperimentId;
  activeSubExperiment?: M08SubExperimentId;
  onSubExperimentChange?: (subExp: M08SubExperimentId) => void;
  mode?: SimulationMode;
  playIntent?: PlayIntentState;
  resetCounter?: number;
  onRecordDataPoint?: (point: DataPoint) => void;
  onElectrolyteObservationChange?: (obs: SubExpElectrolyteObservation) => void;
  onReactionRateObservationChange?: (obs: SubExpReactionRateObservation) => void;
  onEquilibriumObservationChange?: (
    obs: SubExpChemicalEquilibriumObservation,
  ) => void;
}

interface SubExpTabMeta {
  id: M08SubExperimentId;
  badge: string;
  title: string;
  subtitle: string;
}

const SUB_EXPERIMENT_TABS: readonly SubExpTabMeta[] = [
  {
    id: 'sub1_electrolyte',
    badge: '子實驗 1',
    title: '電解質導電與酸鹼中和',
    subtitle: '導電燈泡、石蕊試紙與未知液盲測分類；HCl＋NaOH 中和放熱與蒸發結晶',
  },
  {
    id: 'sub2_reaction_rate',
    badge: '子實驗 2',
    title: '反應速率控制變因',
    subtitle: '硫代硫酸鈉遮蔽「＋」字 (1/t)、大理岩表面積／濃度、雙氧水＋MnO₂ 催化',
  },
  {
    id: 'sub3_equilibrium',
    badge: '子實驗 3',
    title: '可逆反應與化學平衡',
    subtitle: 'CrO₄²⁻/Cr₂O₇²⁻ 酸鹼調控與 N₂O₄/NO₂ 溫度擾動，觀察正逆速率收斂曲線',
  },
] as const;

export function M08Module({
  initialSubExperiment = 'sub1_electrolyte',
  activeSubExperiment,
  onSubExperimentChange,
  playIntent,
  resetCounter = 0,
  onRecordDataPoint,
  onElectrolyteObservationChange,
  onReactionRateObservationChange,
  onEquilibriumObservationChange,
}: M08ModuleProps) {
  const [internalSubExp, setInternalSubExp] =
    useState<M08SubExperimentId>(initialSubExperiment);

  const effectiveResetCounter = playIntent?.resetCounter ?? resetCounter;

  const currentSubExp = activeSubExperiment ?? internalSubExp;

  const handleSelectSubExp = (next: M08SubExperimentId) => {
    if (activeSubExperiment === undefined) {
      setInternalSubExp(next);
    }
    onSubExperimentChange?.(next);
  };

  const handleElectrolyteObs = (obs: SubExpElectrolyteObservation) => {
    onElectrolyteObservationChange?.(obs);
  };

  const handleReactionRateObs = (obs: SubExpReactionRateObservation) => {
    onReactionRateObservationChange?.(obs);
  };

  const handleEquilibriumObs = (obs: SubExpChemicalEquilibriumObservation) => {
    onEquilibriumObservationChange?.(obs);
  };

  return (
    <section
      data-testid="m08-module-root"
      className="flex flex-1 min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-300 bg-white text-slate-900 shadow-sm"
    >
      {/* 精簡單行子實驗分頁切換列（對齊 M07 單行 44px 標頭） */}
      <header className="shrink-0 border-b border-slate-200 bg-slate-50/90 px-2.5 py-1.5">
        <nav
          role="tablist"
          aria-label="M08 子實驗切換"
          className="grid grid-cols-1 gap-1.5 sm:grid-cols-3"
        >
          {SUB_EXPERIMENT_TABS.map((tab) => {
            const isActive = currentSubExp === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                data-testid={`m08-subtab-${tab.id}`}
                aria-selected={isActive}
                title={tab.subtitle}
                onClick={() => handleSelectSubExp(tab.id)}
                className={`flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border px-3 py-1 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                  isActive
                    ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                    : 'border-slate-300 bg-white text-slate-900 hover:bg-slate-100'
                }`}
              >
                {tab.id === 'sub1_electrolyte' ? (
                  <FlaskConical className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ) : tab.id === 'sub2_reaction_rate' ? (
                  <Gauge className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                )}
                <span className="truncate">
                  {tab.badge} · {tab.title}
                </span>
              </button>
            );
          })}
        </nav>
      </header>

      {/* 巨觀實驗畫布區（高對比淺色科學主題） */}
      <div
        key={effectiveResetCounter}
        data-testid="macro-canvas-stage"
        data-canvas-theme="light"
        className="lab-grid-light flex flex-1 min-h-0 flex-col overflow-hidden p-1.5 [&_input[type='range']]:min-h-[44px]"
      >
        <div className={currentSubExp === 'sub1_electrolyte' ? 'flex flex-1 min-h-0 flex-col overflow-hidden' : 'hidden'}>
          <SubExpElectrolyteNeutralization
            playIntent={currentSubExp === 'sub1_electrolyte' ? playIntent : undefined}
            resetCounter={effectiveResetCounter}
            onRecordDataPoint={onRecordDataPoint}
            onObservationChange={handleElectrolyteObs}
          />
        </div>
        <div className={currentSubExp === 'sub2_reaction_rate' ? 'flex flex-1 min-h-0 flex-col overflow-hidden' : 'hidden'}>
          <SubExpReactionRate
            playIntent={currentSubExp === 'sub2_reaction_rate' ? playIntent : undefined}
            resetCounter={effectiveResetCounter}
            onRecordDataPoint={onRecordDataPoint}
            onObservationChange={handleReactionRateObs}
          />
        </div>
        <div className={currentSubExp === 'sub3_equilibrium' ? 'flex flex-1 min-h-0 flex-col overflow-hidden' : 'hidden'}>
          <SubExpChemicalEquilibrium
            playIntent={currentSubExp === 'sub3_equilibrium' ? playIntent : undefined}
            resetCounter={effectiveResetCounter}
            onRecordDataPoint={onRecordDataPoint}
            onObservationChange={handleEquilibriumObs}
          />
        </div>
      </div>
    </section>
  );
}
