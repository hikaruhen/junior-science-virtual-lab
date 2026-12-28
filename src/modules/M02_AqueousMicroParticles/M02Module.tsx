import { type ReactNode, useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Filter,
  FlaskConical,
  Thermometer,
} from 'lucide-react';
import type { DataPoint, PlayIntentState, SimulationMode } from '../../types/simulation';
import {
  SubExpGasCollection,
  type SubExpGasCollectionObservation,
} from './SubExpGasCollection';
import {
  SubExpSeparation,
  type SubExpSeparationObservation,
} from './SubExpSeparation';
import {
  SubExpSolubilityLab,
  type SubExpSolubilityObservation,
} from './SubExpSolubilityLab';

export type M02SubExperimentId =
  | 'sub1_gas_collection'
  | 'sub2_separation'
  | 'sub3_solubility';

export interface M02ModuleProps {
  /** 預設開啟的子實驗分頁 */
  initialSubExperiment?: M02SubExperimentId;
  /** 受控子實驗分頁（供任務面板快速跳轉） */
  activeSubExperiment?: M02SubExperimentId;
  onSubExperimentChange?: (subExp: M02SubExperimentId) => void;
  /** 外部傳入目前模式（自由探究 / 過關任務） */
  mode?: SimulationMode;
  /** 頂部播放控制意圖（與子實驗 1 集氣動畫雙向同步） */
  playIntent?: PlayIntentState;
  /** 重設計數器（僅於使用者明確點擊重設時遞增，切換模式不重設） */
  resetCounter?: number;
  /** 記錄數據點至共用的 DataTable / LivePlotter */
  onRecordDataPoint?: (point: DataPoint) => void;
  /** 回報子實驗 1 製氣與檢驗觀察狀態（供過關任務串接） */
  onGasObservationChange?: (obs: SubExpGasCollectionObservation) => void;
  /** 回報子實驗 2 混合物分離觀察狀態（供過關任務串接） */
  onSeparationObservationChange?: (obs: SubExpSeparationObservation) => void;
  /** 回報子實驗 3 濃度與溶解度曲線觀察狀態（供過關任務串接） */
  onSolubilityObservationChange?: (obs: SubExpSolubilityObservation) => void;
  /** 預留覆寫子實驗 3（濃度配製與溶解度溫度曲線）之插槽 */
  subExp3Slot?: ReactNode;
}

interface SubExpTabMeta {
  id: M02SubExperimentId;
  badge: string;
  title: string;
}

const SUB_EXPERIMENT_TABS: readonly SubExpTabMeta[] = [
  {
    id: 'sub1_gas_collection',
    badge: '子實驗 1',
    title: '製氧排水集氣與氣體檢驗',
  },
  {
    id: 'sub2_separation',
    badge: '子實驗 2',
    title: '食鹽＋細砂混合物分離',
  },
  {
    id: 'sub3_solubility',
    badge: '子實驗 3',
    title: '濃度配製與溶解度曲線',
  },
] as const;

interface M02ChecklistState {
  o2Verified: boolean;
  co2Verified: boolean;
  separationCompleted: boolean;
  solubilityVerified: boolean;
}

const INITIAL_CHECKLIST: M02ChecklistState = {
  o2Verified: false,
  co2Verified: false,
  separationCompleted: false,
  solubilityVerified: false,
};

export function M02Module({
  initialSubExperiment = 'sub1_gas_collection',
  activeSubExperiment,
  onSubExperimentChange,
  playIntent,
  resetCounter = 0,
  onRecordDataPoint,
  onGasObservationChange,
  onSeparationObservationChange,
  onSolubilityObservationChange,
  subExp3Slot,
}: M02ModuleProps) {
  const [internalSubExp, setInternalSubExp] =
    useState<M02SubExperimentId>(initialSubExperiment);
  const [checklist, setChecklist] =
    useState<M02ChecklistState>(INITIAL_CHECKLIST);

  useEffect(() => {
    if (resetCounter > 0) {
      setChecklist(INITIAL_CHECKLIST);
    }
  }, [resetCounter]);

  const currentSubExp = activeSubExperiment ?? internalSubExp;

  const handleSelectSubExp = (next: M02SubExperimentId) => {
    if (activeSubExperiment === undefined) {
      setInternalSubExp(next);
    }
    onSubExperimentChange?.(next);
  };

  const handleGasObservation = useCallback(
    (obs: SubExpGasCollectionObservation) => {
      if (
        obs.gasType === 'O2' &&
        obs.lastTest?.outcome === 'reignited'
      ) {
        setChecklist((prev) =>
          prev.o2Verified ? prev : { ...prev, o2Verified: true },
        );
      }
      if (
        obs.gasType === 'CO2' &&
        obs.lastTest?.outcome === 'turned_cloudy'
      ) {
        setChecklist((prev) =>
          prev.co2Verified ? prev : { ...prev, co2Verified: true },
        );
      }
      onGasObservationChange?.(obs);
    },
    [onGasObservationChange],
  );

  const handleSeparationObservation = useCallback(
    (obs: SubExpSeparationObservation) => {
      if (obs.stage === 'crystallized' && obs.isMassConserved) {
        setChecklist((prev) =>
          prev.separationCompleted
            ? prev
            : { ...prev, separationCompleted: true },
        );
      }
      onSeparationObservationChange?.(obs);
    },
    [onSeparationObservationChange],
  );

  const handleSolubilityObservation = useCallback(
    (obs: SubExpSolubilityObservation) => {
      if (obs.coolingVerified !== null || obs.precipitateG > 0 || obs.status === 'saturated') {
        setChecklist((prev) =>
          prev.solubilityVerified
            ? prev
            : { ...prev, solubilityVerified: true },
        );
      }
      onSolubilityObservationChange?.(obs);
    },
    [onSolubilityObservationChange],
  );

  const completedCount = Object.values(checklist).filter(Boolean).length;

  return (
    <section
      data-testid="m02-module-root"
      className="flex flex-1 min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-300 bg-white text-slate-900 shadow-sm"
    >
      {/* 精簡單行子實驗分頁列 */}
      <header className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-200 bg-slate-50/90 px-2 py-1 sm:flex-nowrap">
        <nav
          role="tablist"
          aria-label="M02 子實驗切換"
          className="grid flex-1 grid-cols-3 gap-1.5"
        >
          {SUB_EXPERIMENT_TABS.map((tab) => {
            const isActive = currentSubExp === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                data-testid={`m02-subtab-${tab.id}`}
                aria-selected={isActive}
                onClick={() => handleSelectSubExp(tab.id)}
                className={`flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border px-2.5 text-xs font-bold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                  isActive
                    ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                    : 'border-slate-300 bg-white text-slate-900 hover:bg-slate-100'
                }`}
              >
                {tab.id === 'sub1_gas_collection' ? (
                  <FlaskConical className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ) : tab.id === 'sub2_separation' ? (
                  <Filter className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <Thermometer className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                )}
                <span className="truncate">{tab.title}</span>
              </button>
            );
          })}
        </nav>

        <div
          data-testid="m02-progress-pill"
          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-teal-300 bg-teal-50 px-2.5 py-1 text-xs font-bold whitespace-nowrap text-teal-950"
        >
          <CheckCircle2 className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
          {completedCount}/4
        </div>
      </header>

      {/* 巨觀實驗畫布區（滿版高屏佔比、嚴格防重疊） */}
      <div
        key={resetCounter}
        data-testid="macro-canvas-stage"
        data-canvas-theme="light"
        className="lab-grid-light flex flex-1 min-h-0 flex-col overflow-hidden p-1.5 sm:p-2"
      >
        {currentSubExp === 'sub1_gas_collection' ? (
          <SubExpGasCollection
            playIntent={playIntent}
            onRecordDataPoint={onRecordDataPoint}
            onObservationChange={handleGasObservation}
          />
        ) : currentSubExp === 'sub2_separation' ? (
          <SubExpSeparation
            onRecordDataPoint={onRecordDataPoint}
            onObservationChange={handleSeparationObservation}
          />
        ) : subExp3Slot ? (
          <div data-testid="m02-subexp-solubility-slot">{subExp3Slot}</div>
        ) : (
          <SubExpSolubilityLab
            onRecordDataPoint={onRecordDataPoint}
            onObservationChange={handleSolubilityObservation}
          />
        )}
      </div>
    </section>
  );
}
