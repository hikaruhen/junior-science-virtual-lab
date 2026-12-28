import { type ReactNode, useEffect, useState } from 'react';
import {
  Beaker,
  CheckCircle2,
  Ruler as RulerIcon,
  Scale as ScaleIcon,
} from 'lucide-react';
import type { DataPoint, SimulationMode } from '../../types/simulation';
import { SubExpBalanceScale } from './SubExpBalanceScale';
import { SubExpDensityLab } from './SubExpDensityLab';
import { SubExpScaleReading } from './SubExpScaleReading';
import type { M01DensityObservation } from './m01Missions';

export type M01SubExperimentId = 'sub1_scale_reading' | 'sub2_balance' | 'sub3_density';

export interface M01ModuleProps {
  /** 預設開啟的子實驗分頁 */
  initialSubExperiment?: M01SubExperimentId;
  /** 受控子實驗分頁（供任務面板快速跳轉） */
  activeSubExperiment?: M01SubExperimentId;
  onSubExperimentChange?: (subExp: M01SubExperimentId) => void;
  /** 外部傳入目前模式（自由探究 / 過關任務） */
  mode?: SimulationMode;
  /** 重設計數器（僅於使用者明確點擊重設時遞增，切換模式不重設） */
  resetCounter?: number;
  /** 記錄數據點至共用的 DataTable / LivePlotter */
  onRecordDataPoint?: (point: DataPoint) => void;
  /** 回報刻度與天平練習檢核 */
  onPracticeVerified?: (kind: 'ruler' | 'cylinder' | 'zeroed' | 'weighed') => void;
  /** 回報子實驗 3 密度量測觀察 */
  onDensityObserved?: (obs: M01DensityObservation) => void;
  /** 預留覆寫子實驗 3 之插槽（預設掛載 SubExpDensityLab） */
  subExp3Slot?: ReactNode;
}

interface SubExpTabMeta {
  id: M01SubExperimentId;
  badge: string;
  title: string;
}

const SUB_EXPERIMENT_TABS: readonly SubExpTabMeta[] = [
  {
    id: 'sub1_scale_reading',
    badge: '子實驗 1',
    title: '刻度讀取與估計值',
  },
  {
    id: 'sub2_balance',
    badge: '子實驗 2',
    title: '天平歸零與測量',
  },
  {
    id: 'sub3_density',
    badge: '子實驗 3',
    title: '排水法與密度探究',
  },
] as const;

interface ChecklistState {
  ruler: boolean;
  cylinder: boolean;
  zeroed: boolean;
  weighed: boolean;
  densityRecorded: boolean;
}

const INITIAL_CHECKLIST: ChecklistState = {
  ruler: false,
  cylinder: false,
  zeroed: false,
  weighed: false,
  densityRecorded: false,
};

export function M01Module({
  initialSubExperiment = 'sub1_scale_reading',
  activeSubExperiment,
  onSubExperimentChange,
  resetCounter = 0,
  onRecordDataPoint,
  onPracticeVerified,
  onDensityObserved,
  subExp3Slot,
}: M01ModuleProps) {
  const [internalSubExp, setInternalSubExp] =
    useState<M01SubExperimentId>(initialSubExperiment);
  const [completedChecklist, setCompletedChecklist] =
    useState<ChecklistState>(INITIAL_CHECKLIST);

  useEffect(() => {
    if (resetCounter > 0) {
      setCompletedChecklist(INITIAL_CHECKLIST);
    }
  }, [resetCounter]);

  const currentSubExp = activeSubExperiment ?? internalSubExp;

  const handleSelectSubExp = (next: M01SubExperimentId) => {
    if (activeSubExperiment === undefined) {
      setInternalSubExp(next);
    }
    onSubExperimentChange?.(next);
  };

  const handlePractice = (kind: 'ruler' | 'cylinder' | 'zeroed' | 'weighed') => {
    setCompletedChecklist((prev) => ({ ...prev, [kind]: true }));
    onPracticeVerified?.(kind);
  };

  const handleDensityObs = (obs: M01DensityObservation) => {
    if (obs.isValidFullImmersion) {
      setCompletedChecklist((prev) => ({ ...prev, densityRecorded: true }));
    }
    onDensityObserved?.(obs);
  };

  const completedCount = Object.values(completedChecklist).filter(Boolean).length;

  return (
    <section
      data-testid="m01-module-root"
      className="flex flex-1 min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-300 bg-white text-slate-900 shadow-sm"
    >
      {/* 精簡單行子實驗分頁列 */}
      <header className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-200 bg-slate-50/90 px-2 py-1 sm:flex-nowrap">
        <nav
          role="tablist"
          aria-label="M01 子實驗切換"
          className="grid flex-1 grid-cols-3 gap-1.5"
        >
          {SUB_EXPERIMENT_TABS.map((tab) => {
            const isActive = currentSubExp === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                data-testid={`m01-subtab-${tab.id}`}
                aria-selected={isActive}
                onClick={() => handleSelectSubExp(tab.id)}
                className={`flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border px-2.5 text-xs font-bold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                  isActive
                    ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                    : 'border-slate-300 bg-white text-slate-900 hover:bg-slate-100'
                }`}
              >
                {tab.id === 'sub1_scale_reading' ? (
                  <RulerIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ) : tab.id === 'sub2_balance' ? (
                  <ScaleIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <Beaker className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                )}
                <span className="truncate">{tab.title}</span>
              </button>
            );
          })}
        </nav>

        <div
          data-testid="m01-progress-pill"
          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-teal-300 bg-teal-50 px-2.5 py-1 text-xs font-bold whitespace-nowrap text-teal-950"
        >
          <CheckCircle2 className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
          {completedCount}/5
        </div>
      </header>

      {/* 巨觀實驗畫布區（滿版高屏佔比） */}
      <div
        key={resetCounter}
        data-testid="macro-canvas-stage"
        data-canvas-theme="light"
        className="lab-grid-light flex flex-1 min-h-0 flex-col overflow-y-auto p-1.5 sm:p-2"
      >
        {currentSubExp === 'sub1_scale_reading' ? (
          <SubExpScaleReading
            onRecordDataPoint={onRecordDataPoint}
            onPracticeVerified={handlePractice}
          />
        ) : currentSubExp === 'sub2_balance' ? (
          <SubExpBalanceScale
            onRecordDataPoint={onRecordDataPoint}
            onPracticeVerified={handlePractice}
          />
        ) : subExp3Slot ? (
          <div data-testid="m01-subexp-density-slot">{subExp3Slot}</div>
        ) : (
          <SubExpDensityLab
            onRecordDataPoint={onRecordDataPoint}
            onDensityObserved={handleDensityObs}
          />
        )}
      </div>
    </section>
  );
}
