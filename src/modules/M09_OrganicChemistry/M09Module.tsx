import { type ReactNode, useState } from 'react';
import {
  Droplets,
  Flame,
  FlaskConical,
} from 'lucide-react';
import type { DataPoint, PlayIntentState, SimulationMode } from '../../types/simulation';
import {
  SubExpDryDistillation,
  type DryDistillationObservation,
} from './SubExpDryDistillation';
import {
  SubExpEsterPolymers,
  type EsterPolymerObservation,
} from './SubExpEsterPolymers';
import {
  SubExpSoapMicelle,
  type SoapMicelleObservation,
} from './SubExpSoapMicelle';

export type M09SubExperimentId =
  | 'sub1_dry_distillation'
  | 'sub2_ester_polymers'
  | 'sub3_soap_detergent';

export interface M09ModuleProps {
  /** 預設開啟的子實驗分頁 */
  initialSubExperiment?: M09SubExperimentId;
  /** 受控子實驗分頁（供任務面板快速跳轉） */
  activeSubExperiment?: M09SubExperimentId;
  onSubExperimentChange?: (subExp: M09SubExperimentId) => void;
  /** 外部傳入目前模式（自由探究 / 過關任務） */
  mode?: SimulationMode;
  /** 頂部播放控制意圖 */
  playIntent?: PlayIntentState;
  /** 重設計數器（僅於使用者明確點擊重設時遞增，切換模式不重設） */
  resetCounter?: number;
  /** 記錄數據點至共用的 DataTable / LivePlotter */
  onRecordDataPoint?: (point: DataPoint) => void;
  /** 回報子實驗 1 乾餾觀察與鑑別結果 */
  onDryDistillationObserved?: (obs: DryDistillationObservation) => void;
  /** 回報子實驗 2 酯化合成與聚合物受熱觀察 */
  onEsterPolymerObserved?: (obs: EsterPolymerObservation) => void;
  /** 回報子實驗 3 肥皂皂化鹽析與微胞乳化去污觀察 */
  onSoapMicelleObserved?: (obs: SoapMicelleObservation) => void;
  /** 預留或覆寫子實驗 3（肥皂皂化鹽析與微觀去污）之插槽 */
  subExp3Slot?: ReactNode;
}

interface SubExpTabMeta {
  id: M09SubExperimentId;
  badge: string;
  title: string;
  subtitle: string;
}

const SUB_EXPERIMENT_TABS: readonly SubExpTabMeta[] = [
  {
    id: 'sub1_dry_distillation',
    badge: '子實驗 1',
    title: '乾餾鑑別實驗室',
    subtitle: '鋁箔隔絕空氣乾餾竹筷／糖粉／麵粉 vs 食鹽，檢驗白煙、焦油酸性與炭渣',
  },
  {
    id: 'sub2_ester_polymers',
    badge: '子實驗 2',
    title: '有機物性質、酯化與聚合物工坊',
    subtitle: '汽油／甘油／香蕉油分層對照、醇酸水浴合成酯類與鏈狀／網狀加熱微觀視窗',
  },
  {
    id: 'sub3_soap_detergent',
    badge: '子實驗 3',
    title: '肥皂皂化鹽析與微觀去污',
    subtitle: '油脂鹼液皂化、飽和食鹽水鹽析與介面活性劑親油／親水微胞乳化清潔',
  },
] as const;

export function M09Module({
  initialSubExperiment = 'sub1_dry_distillation',
  activeSubExperiment,
  onSubExperimentChange,
  playIntent,
  resetCounter = 0,
  onRecordDataPoint,
  onDryDistillationObserved,
  onEsterPolymerObserved,
  onSoapMicelleObserved,
  subExp3Slot,
}: M09ModuleProps) {
  const [internalSubExp, setInternalSubExp] =
    useState<M09SubExperimentId>(initialSubExperiment);

  const currentSubExp = activeSubExperiment ?? internalSubExp;

  const handleSelectSubExp = (next: M09SubExperimentId) => {
    if (activeSubExperiment === undefined) {
      setInternalSubExp(next);
    }
    onSubExperimentChange?.(next);
  };

  const handleDryObs = (obs: DryDistillationObservation) => {
    onDryDistillationObserved?.(obs);
  };

  const handleEsterPolymerObs = (obs: EsterPolymerObservation) => {
    onEsterPolymerObserved?.(obs);
  };

  const handleSoapMicelleObs = (obs: SoapMicelleObservation) => {
    onSoapMicelleObserved?.(obs);
  };

  return (
    <section
      data-testid="m09-module-root"
      className="flex flex-1 min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-300 bg-white text-slate-900 shadow-sm"
    >
      {/* 精簡單行子實驗分頁切換列（對齊 M07 單行 44px 標頭） */}
      <header className="shrink-0 border-b border-slate-200 bg-slate-50/90 px-2.5 py-1.5">
        <nav
          role="tablist"
          aria-label="M09 子實驗切換"
          className="grid grid-cols-1 gap-1.5 sm:grid-cols-3"
        >
          {SUB_EXPERIMENT_TABS.map((tab) => {
            const isActive = currentSubExp === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                data-testid={`m09-subtab-${tab.id}`}
                aria-selected={isActive}
                title={tab.subtitle}
                onClick={() => handleSelectSubExp(tab.id)}
                className={`flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border px-3 py-1 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                  isActive
                    ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                    : 'border-slate-300 bg-white text-slate-900 hover:bg-slate-100'
                }`}
              >
                {tab.id === 'sub1_dry_distillation' ? (
                  <Flame className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ) : tab.id === 'sub2_ester_polymers' ? (
                  <FlaskConical className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <Droplets className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                )}
                <span className="truncate">
                  {tab.badge} · {tab.title}
                </span>
              </button>
            );
          })}
        </nav>
      </header>

      {/* 巨觀實驗畫布區（保持高對比淺色主題與 data-testid="macro-canvas-stage"） */}
      <div
        key={resetCounter}
        data-testid="macro-canvas-stage"
        data-canvas-theme="light"
        className="lab-grid-light flex flex-1 min-h-0 flex-col overflow-hidden p-2 [&_input[type='range']]:min-h-[44px]"
      >
        {currentSubExp === 'sub1_dry_distillation' ? (
          <SubExpDryDistillation
            onRecordDataPoint={onRecordDataPoint}
            onObserved={handleDryObs}
          />
        ) : currentSubExp === 'sub2_ester_polymers' ? (
          <SubExpEsterPolymers
            onRecordDataPoint={onRecordDataPoint}
            onObserved={handleEsterPolymerObs}
          />
        ) : subExp3Slot ? (
          <div data-testid="m09-subexp-soap-slot" className="flex flex-1 min-h-0 flex-col">
            {subExp3Slot}
          </div>
        ) : (
          <div data-testid="m09-subexp-soap-slot" className="flex flex-1 min-h-0 flex-col">
            <SubExpSoapMicelle
              playIntent={playIntent}
              onRecordDataPoint={onRecordDataPoint}
              onObserved={handleSoapMicelleObs}
            />
          </div>
        )}
      </div>
    </section>
  );
}
