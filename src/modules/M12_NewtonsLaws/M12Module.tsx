import { useState, type ReactNode } from 'react';
import { ArrowUpDown, Compass, Gauge, Scale } from 'lucide-react';
import type {
  DataPoint,
  PlayIntentState,
  SimulationMode,
} from '../../types/simulation';
import {
  SubExpNewtonsFirstLaw,
  type SubExpNewtonsFirstLawObservation,
} from './SubExpNewtonsFirstLaw';
import {
  SubExpNewtonsSecondLaw,
  type SubExpNewtonsSecondLawObservation,
} from './SubExpNewtonsSecondLaw';
import {
  SubExpElevatorWeight,
  type SubExpElevatorWeightObservation,
} from './SubExpElevatorWeight';
import {
  SubExpNewtonsThirdLaw,
  type SubExpNewtonsThirdLawObservation,
} from './SubExpNewtonsThirdLaw';

export type M12SubExperimentId =
  | 'sub1_first_law'
  | 'sub2_second_law'
  | 'sub3_elevator_apparent_weight'
  | 'sub4_third_law';

export interface M12ModuleProps {
  activeSubExperiment?: M12SubExperimentId;
  onSubExperimentChange?: (subExp: M12SubExperimentId) => void;
  mode?: SimulationMode;
  playIntent?: PlayIntentState;
  resetCounter?: number;
  onRecordDataPoint?: (point: DataPoint) => void;
  onFirstLawObservationChange?: (obs: SubExpNewtonsFirstLawObservation) => void;
  onSecondLawObservationChange?: (obs: SubExpNewtonsSecondLawObservation) => void;
  onElevatorObservationChange?: (obs: SubExpElevatorWeightObservation) => void;
  onThirdLawObservationChange?: (obs: SubExpNewtonsThirdLawObservation) => void;
  /** 可選覆寫插槽：子實驗 3（連接體與電梯視重模擬） */
  subExp3Slot?: ReactNode;
  /** 可選覆寫插槽：子實驗 4（牛頓第三運動定律：雙彈簧秤／冰面互推／火箭推進） */
  subExp4Slot?: ReactNode;
}

const SUB_EXPERIMENTS: ReadonlyArray<{
  id: M12SubExperimentId;
  label: string;
  subtitle: string;
}> = [
  {
    id: 'sub1_first_law',
    label: '1. 牛頓第一運動定律',
    subtitle: '慣性現象（硬幣塔、伽利略雙斜面、公車雙參考系）',
  },
  {
    id: 'sub2_second_law',
    label: '2. 牛頓第二運動定律',
    subtitle: '滑車－定滑輪系統與 a-F、a-1/M 控制變因探究',
  },
  {
    id: 'sub3_elevator_apparent_weight',
    label: '3. 電梯視重與連接體',
    subtitle: '電梯升降超重、減重與失重之磅秤正向力變化',
  },
  {
    id: 'sub4_third_law',
    label: '4. 牛頓第三運動定律',
    subtitle: '雙彈簧秤對拉、冰面互推與火箭噴氣作用力配對',
  },
];

export function M12Module({
  activeSubExperiment: controlledSubExp,
  onSubExperimentChange,
  playIntent,
  resetCounter = 0,
  onRecordDataPoint,
  onFirstLawObservationChange,
  onSecondLawObservationChange,
  onElevatorObservationChange,
  onThirdLawObservationChange,
  subExp3Slot,
  subExp4Slot,
}: M12ModuleProps) {
  const [internalSubExp, setInternalSubExp] =
    useState<M12SubExperimentId>('sub1_first_law');
  const activeSubExp = controlledSubExp ?? internalSubExp;

  const handleSelectSubExp = (next: M12SubExperimentId) => {
    if (onSubExperimentChange) {
      onSubExperimentChange(next);
    } else {
      setInternalSubExp(next);
    }
  };

  const effectiveResetCounter = playIntent?.resetCounter ?? resetCounter;

  return (
    <div
      data-testid="m12-module"
      className="flex flex-1 min-h-0 flex-col rounded-2xl border border-slate-300 bg-white text-slate-900 shadow-sm overflow-hidden"
    >
      {/* 單行 44px 子實驗分頁導覽列 */}
      <div className="border-b border-slate-200 bg-slate-50 px-3 py-1">
        <div
          role="tablist"
          aria-label="M12 子實驗切換"
          className="flex flex-wrap items-center gap-1.5"
        >
          {SUB_EXPERIMENTS.map((item) => {
            const isSelected = activeSubExp === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                data-testid={`m12-subexp-tab-${item.id}`}
                aria-selected={isSelected}
                onClick={() => handleSelectSubExp(item.id)}
                className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl border px-3 py-1 text-xs font-bold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                  isSelected
                    ? 'border-slate-900 bg-slate-900 text-white shadow-sm'
                    : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                }`}
              >
                {item.id === 'sub1_first_law' ? (
                  <Compass className="h-3.5 w-3.5" aria-hidden="true" />
                ) : item.id === 'sub2_second_law' ? (
                  <Gauge className="h-3.5 w-3.5" aria-hidden="true" />
                ) : item.id === 'sub3_elevator_apparent_weight' ? (
                  <ArrowUpDown className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Scale className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 子實驗主工作區（保留外層舞台標記與高對比淺色實驗室主題） */}
      <div
        data-testid="macro-canvas-stage"
        data-canvas-theme="light"
        className="flex flex-1 min-h-0 flex-col overflow-hidden bg-slate-50/60 p-2 [&_input[type='range']]:min-h-[44px]"
      >
        {activeSubExp === 'sub1_first_law' ? (
          <SubExpNewtonsFirstLaw
            playIntent={playIntent}
            resetCounter={effectiveResetCounter}
            onRecordDataPoint={onRecordDataPoint}
            onObservationChange={onFirstLawObservationChange}
          />
        ) : activeSubExp === 'sub2_second_law' ? (
          <SubExpNewtonsSecondLaw
            playIntent={playIntent}
            resetCounter={effectiveResetCounter}
            onRecordDataPoint={onRecordDataPoint}
            onObservationChange={onSecondLawObservationChange}
          />
        ) : activeSubExp === 'sub3_elevator_apparent_weight' ? (
          subExp3Slot ?? (
            <SubExpElevatorWeight
              playIntent={playIntent}
              resetCounter={effectiveResetCounter}
              onRecordDataPoint={onRecordDataPoint}
              onObservationChange={onElevatorObservationChange}
            />
          )
        ) : (
          subExp4Slot ?? (
            <SubExpNewtonsThirdLaw
              playIntent={playIntent}
              resetCounter={effectiveResetCounter}
              onRecordDataPoint={onRecordDataPoint}
              onObservationChange={onThirdLawObservationChange}
            />
          )
        )}
      </div>
    </div>
  );
}
