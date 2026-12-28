import './m06.css';
import { type ReactNode, useMemo, useState } from 'react';
import { Atom, Flame, FlaskConical, Gauge, Grid2x2, Pause, Play, RotateCcw, StepForward } from 'lucide-react';
import {
  createDefaultPlayIntentState,
  type DataPoint,
  type PlayIntentState,
  type PlaybackSpeed,
  type SimulationMode,
} from '../../types/simulation';
import { SubExpAtomBuilder, type SubExpAtomBuilderObservation } from './SubExpAtomBuilder';
import {
  SubExpElementClassification,
  type SubExpElementClassificationObservation,
} from './SubExpElementClassification';
import { SubExpPeriodicMolecules, type SubExpPeriodicMoleculesObservation } from './SubExpPeriodicMolecules';

export type M06SubExperimentId =
  | 'sub4_decomposition'
  | 'sub1_element_classification'
  | 'sub2_atom_builder'
  | 'sub3_periodic_molecules';

export interface M06ModuleProps {
  /** 預設開啟的子實驗分頁 */
  initialSubExperiment?: M06SubExperimentId;
  /** 受控子實驗分頁（供過關任務面板快速跳轉） */
  activeSubExperiment?: M06SubExperimentId;
  onSubExperimentChange?: (subExp: M06SubExperimentId) => void;
  /** 外部傳入目前模式（自由探究 / 過關任務） */
  mode?: SimulationMode;
  /** 外部傳入四層架構之 playIntent（預設暫停待命） */
  playIntent?: PlayIntentState;
  /** 重設計數器（僅於使用者明確點擊重設時遞增，切換模式不重設） */
  resetCounter?: number;
  /** 記錄數據點至共用的 DataTable / LivePlotter */
  onRecordDataPoint?: (point: DataPoint) => void;
  /** 回報子實驗 1 元素與化合物觀察狀態 */
  onClassificationObservationChange?: (obs: SubExpElementClassificationObservation) => void;
  /** 回報子實驗 2 原子與離子建構觀察狀態 */
  onAtomBuilderObservationChange?: (obs: SubExpAtomBuilderObservation) => void;
  /** 回報子實驗 3 週期表與分子觀察狀態 */
  onPeriodicMoleculesObservationChange?: (obs: SubExpPeriodicMoleculesObservation) => void;
  /** 選用之外部自訂子實驗 3 插槽（未提供時渲染內建 SubExpPeriodicMolecules） */
  subExp3Slot?: ReactNode;
}

interface SubExpTabMeta {
  id: M06SubExperimentId;
  title: string;
  subtitle: string;
}

const SUB_EXPERIMENT_TABS: readonly SubExpTabMeta[] = [
  {
    id: 'sub1_element_classification',
    title: '元素性質',
    subtitle: '打磨、通電、敲擊與拉伸，依觀察結果分類',
  },
  {
    id: 'sub4_decomposition',
    title: '化合物分解',
    subtitle: '電解水或加熱氧化汞，觀察生成物',
  },
  {
    id: 'sub2_atom_builder',
    title: '組裝原子',
    subtitle: '質子／中子／電子拖曳與 2-8-8-2 殼層、原子序 Z／質量數 A／淨電荷與同位素比對',
  },
  {
    id: 'sub3_periodic_molecules',
    title: '週期表與分子',
    subtitle: '重理解同族規律不強求死背、鹼金屬水中活性比較與常見分子／晶格拼裝',
  },
] as const;

function renderTabIcon(id: M06SubExperimentId) {
  switch (id) {
    case 'sub4_decomposition':
      return <Flame size={16} />;
    case 'sub1_element_classification':
      return <FlaskConical className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'sub2_atom_builder':
      return <Atom className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'sub3_periodic_molecules':
      return <Grid2x2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
}

export function M06Module({
  initialSubExperiment = 'sub1_element_classification',
  activeSubExperiment,
  onSubExperimentChange,
  mode = 'explore',
  playIntent: externalPlayIntent,
  resetCounter = 0,
  onRecordDataPoint,
  onClassificationObservationChange,
  onAtomBuilderObservationChange,
  onPeriodicMoleculesObservationChange,
  subExp3Slot,
}: M06ModuleProps) {
  const [internalSubExp, setInternalSubExp] = useState<M06SubExperimentId>(initialSubExperiment);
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

  const handleSelectSubExp = (next: M06SubExperimentId) => {
    if (activeSubExperiment === undefined) {
      setInternalSubExp(next);
    }
    onSubExperimentChange?.(next);
  };

  const handleStandaloneSpeed = (speed: PlaybackSpeed) => {
    setInternalPlayIntent((prev) => ({ ...prev, speed }));
  };

  return (
    <section
      data-testid="m06-module-root"
      className="flex flex-1 min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-300 bg-white text-slate-900 shadow-sm"
    >
      {/* 精簡單行子實驗分頁列（對齊 M07 單行 44px 標頭） */}
      <header className="shrink-0 border-b border-slate-200 bg-slate-50/90 px-2.5 py-1.5">
        <nav role="tablist" aria-label="M06 子實驗切換" className="grid grid-cols-2 sm:grid-cols-4 gap-1">
          {SUB_EXPERIMENT_TABS.map((tab) => {
            const isActive = currentSubExp === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                data-testid={
                  tab.id === 'sub4_decomposition' ? 'm06-sub1-tab-decomposition' : `m06-subtab-${tab.id}`
                }
                aria-selected={isActive}
                title={tab.subtitle}
                onClick={() => handleSelectSubExp(tab.id)}
                className={`flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border px-1 py-1 text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                  isActive
                    ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                    : 'border-slate-300 bg-white text-slate-900 hover:bg-slate-100'
                }`}
              >
                {renderTabIcon(tab.id)}
                <span className="truncate">{tab.title}</span>
              </button>
            );
          })}
        </nav>
      </header>

      {/* 巨觀實驗畫布區（高對比淺色主題與 data-testid="macro-canvas-stage"） */}
      <div
        key={effectivePlayIntent.resetCounter}
        data-testid="macro-canvas-stage"
        data-canvas-theme="light"
        className="bg-slate-50 flex flex-1 min-h-0 flex-col overflow-hidden p-1.5"
      >
        <div
          className={
            currentSubExp === 'sub1_element_classification' || currentSubExp === 'sub4_decomposition'
              ? 'flex flex-1 min-h-0'
              : 'hidden'
          }
        >
          <SubExpElementClassification
            activeWorkbench={currentSubExp === 'sub4_decomposition' ? 'decomposition' : 'classification'}
            visible={
              currentSubExp === 'sub1_element_classification' || currentSubExp === 'sub4_decomposition'
            }
            playIntent={effectivePlayIntent}
            onRecordDataPoint={onRecordDataPoint}
            onObservationChange={onClassificationObservationChange}
          />
        </div>
        {currentSubExp === 'sub1_element_classification' ||
        currentSubExp === 'sub4_decomposition' ? null : currentSubExp === 'sub2_atom_builder' ? (
          <SubExpAtomBuilder
            mode={mode}
            resetCounter={effectivePlayIntent.resetCounter}
            onRecordDataPoint={onRecordDataPoint}
            onObservationChange={onAtomBuilderObservationChange}
          />
        ) : subExp3Slot ? (
          <div data-testid="m06-subexp-periodic-slot">{subExp3Slot}</div>
        ) : (
          <SubExpPeriodicMolecules
            playIntent={effectivePlayIntent}
            resetCounter={effectivePlayIntent.resetCounter}
            onRecordDataPoint={onRecordDataPoint}
            onObservationChange={onPeriodicMoleculesObservationChange}
          />
        )}
      </div>

      {/* 獨立預覽模式（未傳入外部 playIntent 時）才顯示本地精簡播放列 */}
      {externalPlayIntent === undefined ? (
        <div
          data-testid="m06-standalone-playback"
          className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-3 py-2"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="m06-standalone-play-toggle"
              aria-pressed={internalPlayIntent.isPlaying}
              onClick={() =>
                setInternalPlayIntent((prev) => ({
                  ...prev,
                  isPlaying: !prev.isPlaying,
                }))
              }
              className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold text-white shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                internalPlayIntent.isPlaying
                  ? 'bg-amber-600 hover:bg-amber-700'
                  : 'bg-teal-700 hover:bg-teal-800'
              }`}
            >
              {internalPlayIntent.isPlaying ? (
                <>
                  <Pause className="h-4 w-4" aria-hidden="true" />
                  <span>暫停分解</span>
                </>
              ) : (
                <>
                  <Play className="h-4 w-4" aria-hidden="true" />
                  <span>開始分解演示</span>
                </>
              )}
            </button>

            <button
              type="button"
              data-testid="m06-standalone-slow"
              aria-pressed={internalPlayIntent.speed === 0.25}
              onClick={() => handleStandaloneSpeed(0.25)}
              className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border px-3 py-1.5 font-mono text-xs font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                internalPlayIntent.speed === 0.25
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
              }`}
            >
              <Gauge className="h-3.5 w-3.5" aria-hidden="true" />
              <span>慢速 0.25×</span>
            </button>

            <button
              type="button"
              data-testid="m06-standalone-normal"
              aria-pressed={internalPlayIntent.speed === 1}
              onClick={() => handleStandaloneSpeed(1)}
              className={`inline-flex min-h-[44px] min-w-[44px] items-center rounded-xl border px-3 py-1.5 font-mono text-xs font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                internalPlayIntent.speed === 1
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
              }`}
            >
              1×
            </button>

            <button
              type="button"
              data-testid="m06-standalone-fast"
              aria-pressed={internalPlayIntent.speed === 2}
              onClick={() => handleStandaloneSpeed(2)}
              className={`inline-flex min-h-[44px] min-w-[44px] items-center rounded-xl border px-3 py-1.5 font-mono text-xs font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                internalPlayIntent.speed === 2
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
              }`}
            >
              2×
            </button>

            <button
              type="button"
              data-testid="m06-standalone-step"
              onClick={() =>
                setInternalPlayIntent((prev) => ({
                  ...prev,
                  isPlaying: false,
                  stepCounter: prev.stepCounter + 1,
                }))
              }
              className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
            >
              <StepForward className="h-4 w-4" aria-hidden="true" />
              <span>單步</span>
            </button>

            <button
              type="button"
              data-testid="m06-standalone-reset"
              onClick={() =>
                setInternalPlayIntent((prev) => ({
                  ...prev,
                  isPlaying: false,
                  resetCounter: prev.resetCounter + 1,
                }))
              }
              className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>重設</span>
            </button>
          </div>

          <span className="font-mono text-xs font-semibold text-slate-600 tabular-nums">
            單步次數：{internalPlayIntent.stepCounter} · 速率 {internalPlayIntent.speed}×
          </span>
        </div>
      ) : null}
    </section>
  );
}
