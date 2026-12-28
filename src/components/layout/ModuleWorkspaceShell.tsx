import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Eye,
  EyeOff,
  Layers,
  LineChart,
  Microscope,
  Sparkles,
  Table2,
  TrendingUp,
  Wrench,
} from 'lucide-react';
import { CSVExporter, DataTable, LivePlotter } from '../data-logger';
import { MicroLensOverlay } from '../micro-view';
import type { ElectrolyteId, ParticleSimMode } from '../../engines/particleEngine';
import {
  PLAYBACK_SPEED_OPTIONS,
  formatPhysicalState,
  physicalInvalid,
  physicalPausedCondition,
  physicalRunning,
  physicalUnmodeled,
  physicalValue,
  type DataPoint,
  type EphemeralInteractionState,
  type ModuleId,
  type ModuleRegistryEntry,
  type PhysicalState,
  type PlayIntentState,
  type PlaybackSpeed,
  type SimulationConfigBase,
  type SimulationMode,
  type SimulationProgressState,
} from '../../types/simulation';

export interface ModuleWorkspaceShellProps {
  moduleEntry: ModuleRegistryEntry;
  mode: SimulationMode;
  config: SimulationConfigBase;
  progress: SimulationProgressState<DataPoint>;
  playIntent: PlayIntentState;
  ephemeral: EphemeralInteractionState;
  onToggleMicroLens: () => void;
  onSelectMission: (missionId: string) => void;
}

const STATE_BADGE_STYLES: Record<PhysicalState['kind'], string> = {
  value: 'border-emerald-300 bg-emerald-50 text-emerald-950',
  paused_condition: 'border-amber-300 bg-amber-50 text-amber-950',
  invalid: 'border-rose-300 bg-rose-50 text-rose-950',
  unmodeled: 'border-slate-300 bg-slate-100 text-slate-900',
  running: 'border-sky-300 bg-sky-50 text-sky-950',
};

const STATE_KIND_LABEL: Record<PhysicalState['kind'], string> = {
  value: '可觀察數值',
  paused_condition: '條件不足暫停',
  invalid: '物理不成立',
  unmodeled: '未建模狀態',
  running: '進行中',
};

export function MacroSlotView({
  moduleEntry,
  progress,
  playIntent,
}: Pick<ModuleWorkspaceShellProps, 'moduleEntry' | 'progress' | 'playIntent'>) {
  const isDarkCanvas = moduleEntry.canvasTheme === 'dark-exception';

  const physicalSamples = useMemo(() => {
    const runningValue = Number((progress.elapsedTime * 1.25).toFixed(2));
    return [
      {
        title: '可觀察零值',
        state: physicalValue(0, { unit: 'g', precision: 2 }),
      },
      {
        title: '條件不足',
        state: physicalPausedCondition('尚未置入樣本'),
      },
      {
        title: '物理不成立',
        state: physicalInvalid('體積不可 ≦ 0'),
      },
      {
        title: '未建模效應',
        state: physicalUnmodeled('未計入空氣浮力'),
      },
      {
        title: '動態模擬量',
        state: playIntent.isPlaying
          ? physicalRunning('即時取樣中', {
              previewValue: runningValue,
              unit: 's',
              precision: 2,
            })
          : physicalRunning(
              progress.stepCount > 0 ? '單步已更新' : '待命等待播放',
              progress.stepCount > 0
                ? { previewValue: runningValue, unit: 's', precision: 2 }
                : undefined,
            ),
      },
    ] as const;
  }, [playIntent.isPlaying, progress.elapsedTime, progress.stepCount]);

  return (
    <div className="flex flex-1 min-h-0 flex-col rounded-2xl border border-slate-300 bg-white shadow-sm overflow-hidden">
      {/* 巨觀插槽頂部資訊列 */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/90 px-3.5 py-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="rounded-lg bg-slate-900 px-2 py-0.5 font-mono text-xs font-bold text-white">
            {moduleEntry.id}
          </span>
          <span className="rounded-md border border-slate-300 bg-white px-2 py-0.5 text-xs font-semibold text-slate-700">
            {moduleEntry.gradeLabel}
          </span>
          <h2 className="truncate text-sm font-bold text-slate-900 sm:text-base">
            巨觀操作區：{moduleEntry.title}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {isDarkCanvas ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-sky-300 bg-sky-50 px-2.5 py-0.5 text-xs font-semibold text-sky-900">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              深色物理畫布例外
            </span>
          ) : null}
          <span
            data-testid="module-status-pill"
            className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-900"
          >
            <Layers className="h-3.5 w-3.5" aria-hidden="true" />
            {moduleEntry.status === 'ready' ? '模組已就緒' : '架構殼層預覽'}
          </span>
        </div>
      </div>

      {/* 巨觀實驗畫布區（依模組物理特性切換淺色白板或深色光學/示波/太空畫布） */}
      <div
        data-testid="macro-canvas-stage"
        data-canvas-theme={moduleEntry.canvasTheme}
        className={`relative flex flex-1 min-h-0 flex-col justify-between gap-3 p-3.5 ${
          isDarkCanvas
            ? 'lab-grid-dark text-slate-100'
            : 'lab-grid-light text-slate-900'
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="max-w-2xl space-y-1">
            <div className="text-xs font-bold uppercase tracking-wider">
              <span className={isDarkCanvas ? 'text-sky-300' : 'text-teal-700'}>
                MACRO EXPERIMENT WORKSPACE · {moduleEntry.code}
              </span>
            </div>
            <h3
              className={`text-base font-bold sm:text-lg ${
                isDarkCanvas ? 'text-white' : 'text-slate-900'
              }`}
            >
              {moduleEntry.macroSlotTitle}
            </h3>
            <p
              className={`text-sm leading-relaxed ${
                isDarkCanvas ? 'text-slate-300' : 'text-slate-700'
              }`}
            >
              {moduleEntry.macroSlotSummary}
            </p>
            {moduleEntry.canvasThemeNote ? (
              <p className="text-xs font-medium text-sky-300">
                說明：{moduleEntry.canvasThemeNote}
              </p>
            ) : null}
          </div>

          {/* 預留共用儀器接點標籤 */}
          <div
            className={`rounded-xl border px-3 py-2 text-xs ${
              isDarkCanvas
                ? 'border-slate-700 bg-slate-900/85 text-slate-200'
                : 'border-slate-300 bg-white/95 text-slate-800 shadow-sm'
            }`}
          >
            <div className="mb-1 flex items-center gap-1.5 font-bold">
              <Wrench className="h-3.5 w-3.5 text-teal-600" aria-hidden="true" />
              掛載共用儀器插槽
            </div>
            <div className="flex flex-wrap gap-1">
              {moduleEntry.sharedInstruments.map((instrument) => (
                <span
                  key={instrument}
                  className={`rounded-md border px-2 py-0.5 font-medium ${
                    isDarkCanvas
                      ? 'border-slate-700 bg-slate-800 text-slate-100'
                      : 'border-slate-200 bg-slate-100 text-slate-800'
                  }`}
                >
                  {instrument}
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* 五種物理狀態語意展示列 */}
        <div
          className={`rounded-xl border p-2.5 ${
            isDarkCanvas
              ? 'border-slate-700 bg-slate-900/90'
              : 'border-slate-300 bg-white/95 shadow-sm'
          }`}
        >
          <div className="mb-1.5 flex items-center justify-between gap-2 text-xs font-bold">
            <span className={isDarkCanvas ? 'text-slate-200' : 'text-slate-700'}>
              五種物理狀態統一顯示規範（含可觀察零值與未建模「—」）
            </span>
            <span
              className={`font-mono tabular-nums ${
                isDarkCanvas ? 'text-sky-300' : 'text-teal-700'
              }`}
            >
              {playIntent.isPlaying ? '模擬運行中' : '預設暫停待命'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
            {physicalSamples.map((sample) => {
              const formatted = formatPhysicalState(sample.state);
              return (
                <div
                  key={sample.title}
                  data-testid={`physical-state-${formatted.kind}`}
                  className={`rounded-lg border px-2 py-1.5 text-xs ${STATE_BADGE_STYLES[formatted.kind]}`}
                >
                  <div className="flex items-center justify-between gap-1 text-[11px] font-semibold opacity-80">
                    <span>{STATE_KIND_LABEL[formatted.kind]}</span>
                  </div>
                  <div className="mt-0.5 font-mono text-sm font-bold tabular-nums">
                    {formatted.text}
                  </div>
                  {formatted.reason ? (
                    <div className="text-[11px] font-medium leading-tight opacity-90">
                      {formatted.reason}
                    </div>
                  ) : (
                    <div className="text-[11px] font-medium leading-tight opacity-80">
                      {sample.title}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

export function getDefaultMicroModeForModule(moduleId: ModuleId): ParticleSimMode {
  switch (moduleId) {
    case 'M02':
      return 'dissolution';
    case 'M07':
      return 'reaction';
    case 'M08':
      return 'dissociation';
    case 'M09':
      return 'brownian';
    case 'M05':
    default:
      return 'thermal';
  }
}

function readPlaybackSpeedFromDom(): PlaybackSpeed {
  if (typeof document === 'undefined') return 1;
  for (const speedOption of PLAYBACK_SPEED_OPTIONS) {
    const testId = speedOption === 0.25 ? 'playback-slow' : `playback-speed-${speedOption}`;
    const btn = document.querySelector(`[data-testid="${testId}"]`);
    if (btn?.getAttribute('aria-pressed') === 'true') {
      return speedOption;
    }
  }
  return 1;
}

function usePlaybackIntentWithFallback(explicitPlayIntent?: PlayIntentState): {
  isPlaying: boolean;
  speed: PlaybackSpeed;
  resetCounter: number;
} {
  const [domState, setDomState] = useState<{
    isPlaying: boolean;
    speed: PlaybackSpeed;
    resetCounter: number;
  }>({
    isPlaying: false,
    speed: 1,
    resetCounter: 0,
  });

  useEffect(() => {
    if (explicitPlayIntent) return;
    if (typeof document === 'undefined') return;

    const syncFromDom = () => {
      const toggleBtn = document.querySelector('[data-testid="playback-toggle"]');
      const nextPlaying = toggleBtn?.getAttribute('aria-pressed') === 'true';
      const nextSpeed = readPlaybackSpeedFromDom();
      setDomState((prev) =>
        prev.isPlaying === nextPlaying && prev.speed === nextSpeed
          ? prev
          : { ...prev, isPlaying: nextPlaying, speed: nextSpeed },
      );
    };

    syncFromDom();

    const observer = new MutationObserver(syncFromDom);
    const footer = document.querySelector('footer[aria-label="模擬播放控制列"]') ?? document.body;
    observer.observe(footer, {
      subtree: true,
      attributes: true,
      attributeFilter: ['aria-pressed'],
    });

    const handleResetClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('[data-testid="playback-reset"]')) {
        setDomState((prev) => ({
          ...prev,
          isPlaying: false,
          resetCounter: prev.resetCounter + 1,
        }));
      }
    };
    document.addEventListener('click', handleResetClick, true);

    return () => {
      observer.disconnect();
      document.removeEventListener('click', handleResetClick, true);
    };
  }, [explicitPlayIntent]);

  if (explicitPlayIntent) {
    return {
      isPlaying: explicitPlayIntent.isPlaying,
      speed: explicitPlayIntent.speed,
      resetCounter: explicitPlayIntent.resetCounter,
    };
  }

  return domState;
}

export function MicroSlotView({
  moduleEntry,
  config,
  progress,
  playIntent,
  onToggleMicroLens,
  syncedMode,
  syncedTemperatureC,
  electrolyteId,
  activationEnergy,
  subExperimentKey,
  onSyncedModeChange,
  onSyncedTemperatureChange,
}: Pick<
  ModuleWorkspaceShellProps,
  'moduleEntry' | 'config' | 'progress' | 'onToggleMicroLens'
> & {
  playIntent?: PlayIntentState;
  syncedMode?: ParticleSimMode;
  syncedTemperatureC?: number;
  electrolyteId?: ElectrolyteId;
  activationEnergy?: number;
  subExperimentKey?: string;
  onSyncedModeChange?: (mode: ParticleSimMode) => void;
  onSyncedTemperatureChange?: (tempC: number) => void;
}) {
  const effectiveIntent = usePlaybackIntentWithFallback(playIntent);
  const [modeSelection, setModeSelection] = useState<{
    moduleId: ModuleId;
    mode: ParticleSimMode;
  }>(() => ({
    moduleId: moduleEntry.id,
    mode: syncedMode ?? getDefaultMicroModeForModule(moduleEntry.id),
  }));
  const [microTempC, setMicroTempC] = useState<number>(syncedTemperatureC ?? 25);

  useEffect(() => {
    if (syncedMode !== undefined) {
      setModeSelection({ moduleId: moduleEntry.id, mode: syncedMode });
    }
  }, [syncedMode, moduleEntry.id]);

  useEffect(() => {
    if (syncedTemperatureC !== undefined) {
      setMicroTempC(syncedTemperatureC);
    }
  }, [syncedTemperatureC]);

  const microMode =
    modeSelection.moduleId === moduleEntry.id
      ? modeSelection.mode
      : syncedMode ?? getDefaultMicroModeForModule(moduleEntry.id);

  return (
    <div
      data-testid="micro-slot"
      className="flex flex-1 min-h-0 flex-col rounded-2xl border border-slate-300 bg-white shadow-sm overflow-hidden"
    >
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-1">
        <div className="flex items-center gap-2 min-w-0">
          <Microscope className="h-4 w-4 shrink-0 text-teal-700" aria-hidden="true" />
          <h2
            title={`${moduleEntry.microSlotTitle}：${moduleEntry.microSlotSummary}`}
            className="truncate text-xs font-bold text-slate-900 sm:text-sm"
          >
            微觀放大鏡 · {moduleEntry.microSlotTitle}
          </h2>
        </div>

        <button
          type="button"
          data-testid="micro-lens-toggle"
          aria-pressed={config.showMicroLens}
          onClick={onToggleMicroLens}
          className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 whitespace-nowrap hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
        >
          {config.showMicroLens ? (
            <>
              <Eye className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
              <span>已開啟</span>
            </>
          ) : (
            <>
              <EyeOff className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
              <span>已收合</span>
            </>
          )}
        </button>
      </div>

      <div className="flex flex-1 min-h-0 flex-col p-2">
        {config.showMicroLens ? (
          <MicroLensOverlay
            key={subExperimentKey ? `${moduleEntry.id}-${subExperimentKey}` : moduleEntry.id}
            mode={microMode}
            onModeChange={(nextMode) => {
              setModeSelection({ moduleId: moduleEntry.id, mode: nextMode });
              onSyncedModeChange?.(nextMode);
            }}
            temperatureC={microTempC}
            onTemperatureChange={(nextTemp) => {
              setMicroTempC(nextTemp);
              onSyncedTemperatureChange?.(nextTemp);
            }}
            electrolyteId={electrolyteId}
            activationEnergy={activationEnergy}
            isPlaying={effectiveIntent.isPlaying}
            speed={effectiveIntent.speed}
            stepCount={progress.stepCount}
            elapsedTime={progress.elapsedTime}
            resetSignal={effectiveIntent.resetCounter}
          />
        ) : (
          <div className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3 text-center text-xs font-medium text-slate-600">
            微觀放大鏡已暫時收合，點擊右上角「已收合」可重新檢視微觀粒子視窗。
          </div>
        )}
      </div>
    </div>
  );
}

export function DataSlotView({
  moduleEntry,
  progress,
  xLabel = '時間 t',
  xUnit = 's',
}: Pick<ModuleWorkspaceShellProps, 'moduleEntry' | 'progress'> & {
  xLabel?: string;
  xUnit?: string;
}) {
  const [viewMode, setViewMode] = useState<'chart' | 'table'>('chart');
  const [showTrendline, setShowTrendline] = useState<boolean>(false);
  const [activePointId, setActivePointId] = useState<string | null>(null);

  return (
    <div
      data-testid="data-slot"
      className="flex flex-1 min-h-0 flex-col rounded-2xl border border-slate-300 bg-white shadow-sm overflow-hidden"
    >
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-1.5">
        <div className="flex items-center gap-2 min-w-0">
          <LineChart className="h-4 w-4 shrink-0 text-sky-700" aria-hidden="true" />
          <h2
            title={moduleEntry.dataSlotSummary}
            className="truncate text-xs font-bold text-slate-900 sm:text-sm"
          >
            {moduleEntry.dataSlotTitle}
          </h2>
        </div>

        <span
          data-testid="data-point-count"
          className="shrink-0 rounded-md border border-slate-300 bg-white px-2 py-0.5 font-mono text-xs font-semibold text-slate-700 tabular-nums"
        >
          {progress.dataPoints.length} 筆數據點
        </span>
      </div>

      {/* 圖表 / 數據表切換與趨勢線、CSV 匯出工具列（全按鈕 >= 44x44 px） */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-100 bg-white px-2.5 py-1">
        <div
          role="tablist"
          aria-label="數據檢視切換"
          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-0.5"
        >
          <button
            type="button"
            role="tab"
            data-testid="data-tab-chart"
            aria-selected={viewMode === 'chart'}
            onClick={() => setViewMode('chart')}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 ${
              viewMode === 'chart'
                ? 'bg-white text-sky-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <LineChart className="h-3.5 w-3.5" aria-hidden="true" />
            <span>圖表</span>
          </button>
          <button
            type="button"
            role="tab"
            data-testid="data-tab-table"
            aria-selected={viewMode === 'table'}
            onClick={() => setViewMode('table')}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 ${
              viewMode === 'table'
                ? 'bg-white text-sky-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Table2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>表格</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {viewMode === 'chart' ? (
            <button
              type="button"
              data-testid="plotter-trendline-toggle"
              aria-pressed={showTrendline}
              onClick={() => setShowTrendline((prev) => !prev)}
              className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 ${
                showTrendline
                  ? 'border-sky-700 bg-sky-50 text-sky-900'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
              }`}
            >
              <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
              <span>趨勢線</span>
            </button>
          ) : null}

          <CSVExporter
            dataPoints={progress.dataPoints}
            filenamePrefix={moduleEntry.id}
            xLabel={xLabel}
            xUnit={xUnit}
          />
        </div>
      </div>

      <div className="flex flex-1 min-h-0 flex-col p-1.5">
        {viewMode === 'chart' ? (
          <LivePlotter
            dataPoints={progress.dataPoints}
            xLabel={xLabel}
            xUnit={xUnit}
            hideControls
            showTrendline={showTrendline}
            onToggleTrendline={setShowTrendline}
            emptyHint={moduleEntry.dataSlotSummary}
            onActivePointChange={(pt) => setActivePointId(pt?.id ?? null)}
          />
        ) : (
          <DataTable
            dataPoints={progress.dataPoints}
            xLabel={xLabel}
            xUnit={xUnit}
            activePointId={activePointId}
            emptyMessage={moduleEntry.dataSlotSummary}
          />
        )}
      </div>
    </div>
  );
}

export function ControlSlotView({
  moduleEntry,
  mode,
  config,
  progress,
  playIntent,
  ephemeral,
  onSelectMission,
}: Pick<
  ModuleWorkspaceShellProps,
  'moduleEntry' | 'mode' | 'config' | 'progress' | 'playIntent' | 'ephemeral' | 'onSelectMission'
>) {
  if (mode === 'mission') {
    return (
      <div
        data-testid="mission-panel"
        className="rounded-2xl border border-teal-300 bg-white p-3 shadow-sm"
      >
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <CheckCircle2 className="h-4 w-4 text-teal-700" aria-hidden="true" />
            <span>{moduleEntry.id} 過關任務預覽（不重設既有進度與暫停設定）</span>
          </div>
          <span className="font-mono text-xs font-semibold text-teal-800">
            已完成 {progress.completedMissionIds.length} / {moduleEntry.missionPreviews.length}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
          {moduleEntry.missionPreviews.map((mission, idx) => {
            const isSelected =
              progress.activeMissionId === mission.id ||
              (!progress.activeMissionId && idx === 0);
            return (
              <button
                key={mission.id}
                type="button"
                data-testid={`mission-card-${mission.id}`}
                aria-pressed={isSelected}
                onClick={() => onSelectMission(mission.id)}
                className={`flex min-h-[44px] flex-col items-start rounded-xl border p-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                  isSelected
                    ? 'border-teal-700 bg-teal-50/90 text-teal-950'
                    : 'border-slate-200 bg-slate-50 text-slate-800 hover:border-slate-300 hover:bg-white'
                }`}
              >
                <div className="flex w-full items-center justify-between gap-1 text-xs font-bold">
                  <span>
                    任務 {idx + 1}：{mission.title}
                  </span>
                </div>
                <p className="mt-1 text-xs leading-snug text-slate-700">
                  {mission.prompt}
                </p>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="explore-panel"
      className="rounded-2xl border border-slate-300 bg-white p-3 shadow-sm"
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <Activity className="h-4 w-4 text-teal-700" aria-hidden="true" />
          <span>自由探究模式 · 四層狀態架構監看</span>
        </div>
        <span className="text-xs font-medium text-slate-600">
          {moduleEntry.summary}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2">
          <div className="font-mono font-bold text-slate-700">config（實驗配置）</div>
          <div className="mt-0.5 text-slate-900">
            預設組態 · 微觀鏡{config.showMicroLens ? '開' : '關'}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2">
          <div className="font-mono font-bold text-slate-700">progress（實驗進度）</div>
          <div className="mt-0.5 font-mono text-slate-900 tabular-nums">
            {progress.stepCount} 步 / {progress.dataPoints.length} 筆
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2">
          <div className="font-mono font-bold text-slate-700">playIntent（播放意圖）</div>
          <div className="mt-0.5 font-mono text-slate-900 tabular-nums">
            {playIntent.isPlaying ? '播放中' : '暫停'} · {playIntent.speed}×
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2">
          <div className="font-mono font-bold text-slate-700">ephemeral（互動暫態）</div>
          <div className="mt-0.5 truncate text-slate-900">
            {ephemeral.draggingTargetId ? `拖曳 ${ephemeral.draggingTargetId}` : '無作用中拖曳'}
          </div>
        </div>
      </div>
    </div>
  );
}
