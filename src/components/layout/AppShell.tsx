import { useRef, type ReactNode } from 'react';
import { BarChart3, Microscope, Target, X } from 'lucide-react';
import type {
  ModuleRegistryEntry,
  PlayIntentState,
  PlaybackSpeed,
  SimulationMode,
} from '../../types/simulation';
import { TopNav, type RightDrawerTab } from './TopNav';

export interface AppShellProps {
  activeModule: ModuleRegistryEntry;
  isSoloMode?: boolean;
  showPlaybackControls?: boolean;
  showMicroTab?: boolean;
  mode: SimulationMode;
  missionSummary?: string;
  activeMissionPrompt?: string | null;
  dataPointCount?: number;
  playIntent: PlayIntentState;
  onTogglePlay: () => void;
  onSpeedChange: (speed: PlaybackSpeed) => void;
  onStep: () => void;
  onReset: () => void;
  activeDrawer: RightDrawerTab;
  onToggleDrawer: (tab: Exclude<RightDrawerTab, null>) => void;
  onCloseDrawer: () => void;
  onExitMissionMode?: () => void;
  macroSlot: ReactNode;
  microSlot: ReactNode;
  dataSlot: ReactNode;
  /** 過關任務右側抽屜掛載節點回呼（供懶載入模組透過 createPortal 渲染 MissionPanel） */
  onMissionDrawerHostChange?: (el: HTMLDivElement | null) => void;
  onOpenUnitCatalog?: () => void;
  onOpenShareModal?: () => void;
  modalsSlot?: ReactNode;
}

export function AppShell({
  activeModule,
  isSoloMode = false,
  showPlaybackControls = true,
  showMicroTab = true,
  mode,
  missionSummary,
  activeMissionPrompt,
  dataPointCount = 0,
  playIntent,
  onTogglePlay,
  onSpeedChange,
  onStep,
  onReset,
  activeDrawer,
  onToggleDrawer,
  onCloseDrawer,
  onExitMissionMode,
  macroSlot,
  microSlot,
  dataSlot,
  onMissionDrawerHostChange,
  onOpenUnitCatalog,
  onOpenShareModal,
  modalsSlot,
}: AppShellProps) {
  const shellRef = useRef<HTMLDivElement>(null);
  const isDrawerOpen = activeDrawer !== null;

  return (
    <div
      ref={shellRef}
      data-stage-mode="giant"
      data-solo-mode={isSoloMode ? 'true' : 'false'}
      className="flex h-screen min-h-screen flex-col overflow-x-hidden bg-slate-100 text-slate-900 lg:overflow-hidden"
    >
      <TopNav
        activeModule={activeModule}
        isSoloMode={isSoloMode}
        showPlaybackControls={showPlaybackControls}
        showMicroTab={showMicroTab}
        mode={mode}
        missionSummary={missionSummary}
        dataPointCount={dataPointCount}
        playIntent={playIntent}
        onTogglePlay={onTogglePlay}
        onSpeedChange={onSpeedChange}
        onStep={onStep}
        onReset={onReset}
        activeDrawer={activeDrawer}
        onToggleDrawer={onToggleDrawer}
        onOpenUnitCatalog={onOpenUnitCatalog}
        onOpenShareModal={onOpenShareModal}
        fullscreenTargetRef={shellRef}
      />

      {/* 當位於過關任務模式但右側抽屜已收合時，僅顯示一行極薄任務目標條，讓實驗操作區保持最大高度 */}
      {mode === 'mission' && activeDrawer !== 'mission' ? (
        <div
          data-testid="mission-mini-banner"
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-teal-200 bg-teal-50/95 px-3 py-1 text-xs text-teal-950"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Target className="h-4 w-4 shrink-0 text-teal-700" aria-hidden="true" />
            <span className="shrink-0 font-bold">
              過關任務（{missionSummary ?? '0/3'}）：
            </span>
            <span className="truncate font-medium">
              {activeMissionPrompt || '請完成右側任務面板指定的實驗探索與作答'}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="mission-mini-expand"
              onClick={() => onToggleDrawer('mission')}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg bg-teal-700 px-3 py-1 text-xs font-bold text-white hover:bg-teal-800"
            >
              展開任務作答
            </button>
            {onExitMissionMode ? (
              <button
                type="button"
                data-testid="mission-mini-exit"
                onClick={onExitMissionMode}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-teal-300 bg-white px-2.5 py-1 text-xs font-semibold text-teal-900 hover:bg-teal-100"
              >
                返回自由探究
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* 巨幅主舞台區：預設 100% 滿寬滿高，無底欄、無開發者監看條 */}
      <main className="relative mx-auto flex w-full max-w-[1920px] flex-1 min-h-0 flex-col p-1 sm:p-1.5 lg:overflow-hidden">
        <div className="relative flex flex-1 min-h-0 gap-2">
            {/* 左側巨幅實驗操作舞台（抽屜收合時佔滿 100% 寬度與高度！） */}
            <section
              aria-label="巨觀實驗操作區"
              data-testid="giant-main-stage"
              className="flex min-h-0 min-w-0 flex-1 flex-col"
            >
              {macroSlot}
            </section>

            {/* 小於 lg 寬度時，抽屜開啟呈現半透明點擊收合背景 */}
            {isDrawerOpen ? (
              <div
                aria-hidden="true"
                onClick={onCloseDrawer}
                className="fixed inset-0 z-30 bg-slate-950/35 lg:hidden"
              />
            ) : null}

            {/* 按需右側工具抽屜（預設完全收合不佔任何空間，亦不空跑微觀動畫） */}
            {isDrawerOpen ? (
              <aside
                aria-label="右側實驗輔助抽屜"
                data-testid="right-tool-drawer"
                className="fixed bottom-2 right-2 top-[62px] z-40 flex w-[min(92vw,400px)] flex-col overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-2xl lg:static lg:z-auto lg:w-[375px] lg:shrink-0 lg:shadow-sm xl:w-[410px]"
              >
                {/* 抽屜頂部快速分頁與收合鈕 */}
                <div className="flex shrink-0 items-center justify-between gap-1 border-b border-slate-200 bg-slate-50 px-2 py-1.5">
                  <div className="flex items-center gap-1">
                    {showMicroTab ? (
                      <button
                        type="button"
                        onClick={() => onToggleDrawer('micro')}
                        aria-pressed={activeDrawer === 'micro'}
                        className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-lg px-2.5 text-xs font-bold ${
                          activeDrawer === 'micro'
                            ? 'bg-teal-700 text-white'
                            : 'text-slate-700 hover:bg-slate-200/70'
                        }`}
                      >
                        <Microscope className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>微觀</span>
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => onToggleDrawer('data')}
                      aria-pressed={activeDrawer === 'data'}
                      className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-lg px-2.5 text-xs font-bold ${
                        activeDrawer === 'data'
                          ? 'bg-teal-700 text-white'
                          : 'text-slate-700 hover:bg-slate-200/70'
                      }`}
                    >
                      <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>圖表</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleDrawer('mission')}
                      aria-pressed={activeDrawer === 'mission'}
                      className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-lg px-2.5 text-xs font-bold ${
                        activeDrawer === 'mission'
                          ? 'bg-teal-700 text-white'
                          : 'text-slate-700 hover:bg-slate-200/70'
                      }`}
                    >
                      <Target className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>任務</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    data-testid="right-drawer-close"
                    aria-label="收合右側抽屜"
                    title="收合抽屜，還原 100% 滿寬操作舞台"
                    onClick={onCloseDrawer}
                    className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                {/* 抽屜內容區 */}
                <div className="flex flex-1 min-h-0 flex-col overflow-y-auto p-2">
                  {activeDrawer === 'micro' ? (
                    <div className="flex flex-1 min-h-0 flex-col">{microSlot}</div>
                  ) : null}

                  {activeDrawer === 'data' ? (
                    <div className="flex flex-1 min-h-0 flex-col">{dataSlot}</div>
                  ) : null}

                  {activeDrawer === 'mission' ? (
                    <div
                      ref={onMissionDrawerHostChange}
                      data-testid="mission-drawer-host"
                      className="flex flex-1 min-h-0 flex-col"
                    />
                  ) : null}
                </div>
              </aside>
            ) : null}
          </div>
      </main>

      {modalsSlot}
    </div>
  );
}
