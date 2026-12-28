import type { RefObject } from 'react';
import {
  BarChart3,
  ChevronDown,
  FlaskConical,
  LayoutGrid,
  Microscope,
  Pause,
  Play,
  QrCode,
  RotateCcw,
  StepForward,
  Target,
} from 'lucide-react';
import {
  PLAYBACK_SPEED_OPTIONS,
  type ModuleRegistryEntry,
  type PlayIntentState,
  type PlaybackSpeed,
  type SimulationMode,
} from '../../types/simulation';
import { FullscreenToggle } from './FullscreenToggle';

export type RightDrawerTab = 'micro' | 'data' | 'mission' | null;

export interface TopNavProps {
  activeModule: ModuleRegistryEntry;
  isSoloMode?: boolean;
  /** 動態模擬模組／子實驗顯示播放／速率／單步；靜態操作場景僅保留精簡重設鈕以減少雜訊 */
  showPlaybackControls?: boolean;
  /** 僅於具備粒子微觀連動之單元（M02、M05、M07、M08、M09）顯示「微觀」鈕 */
  showMicroTab?: boolean;
  mode: SimulationMode;
  missionSummary?: string;
  dataPointCount?: number;
  playIntent: PlayIntentState;
  onTogglePlay: () => void;
  onSpeedChange: (speed: PlaybackSpeed) => void;
  onStep: () => void;
  onReset: () => void;
  activeDrawer: RightDrawerTab;
  onToggleDrawer: (tab: Exclude<RightDrawerTab, null>) => void;
  onOpenUnitCatalog?: () => void;
  onOpenShareModal?: () => void;
  fullscreenTargetRef?: RefObject<HTMLElement | null>;
}

export function TopNav({
  activeModule,
  isSoloMode = false,
  showPlaybackControls = true,
  showMicroTab = true,
  mode,
  missionSummary,
  dataPointCount = 0,
  playIntent,
  onTogglePlay,
  onSpeedChange,
  onStep,
  onReset,
  activeDrawer,
  onToggleDrawer,
  onOpenUnitCatalog,
  onOpenShareModal,
  fullscreenTargetRef,
}: TopNavProps) {
  const handleCycleSpeed = () => {
    const idx = PLAYBACK_SPEED_OPTIONS.indexOf(playIntent.speed);
    const next = PLAYBACK_SPEED_OPTIONS[(idx + 1) % PLAYBACK_SPEED_OPTIONS.length];
    onSpeedChange(next);
  };

  return (
    <header className="shrink-0 border-b border-slate-300 bg-white shadow-sm">
      <div className="mx-auto flex w-full max-w-[1920px] flex-wrap items-center justify-between gap-1.5 px-2 py-1 sm:px-3">
        {/* 左區：單元目錄切換（非單一單元模式）＋ 目前單元標題 */}
        <div className="flex items-center gap-1.5 min-w-0">
          {!isSoloMode && onOpenUnitCatalog ? (
            <button
              type="button"
              data-testid="unit-catalog-toggle"
              onClick={onOpenUnitCatalog}
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-sm font-bold text-white shadow-sm hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
            >
              <LayoutGrid className="h-4 w-4 shrink-0 text-teal-300" aria-hidden="true" />
              <span className="whitespace-nowrap">切換單元</span>
              <ChevronDown className="h-4 w-4 shrink-0 text-slate-300" aria-hidden="true" />
            </button>
          ) : (
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-700 text-white shadow-sm">
              <FlaskConical className="h-5 w-5" aria-hidden="true" />
            </div>
          )}

          <div className="flex items-center gap-1.5 min-w-0">
            <span className="shrink-0 rounded-lg bg-teal-700 px-2 py-1 font-mono text-xs font-bold text-white">
              {activeModule.id}
            </span>
            <h1 className="truncate text-sm font-bold tracking-tight text-slate-900 sm:text-base">
              {activeModule.shortTitle}
            </h1>
            <span className="hidden truncate text-xs font-medium text-slate-500 2xl:inline">
              · {activeModule.title}
            </span>
          </div>
        </div>

        {/* 中區：精簡播放控制膠囊（靜態操作單元自動隱藏播放／速率／單步，僅留重設） */}
        {showPlaybackControls ? (
          <div
            role="group"
            aria-label="模擬播放控制"
            className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-0.5"
          >
            <button
              type="button"
              data-testid="playback-toggle"
              aria-pressed={playIntent.isPlaying}
              title={playIntent.isPlaying ? '暫停模擬' : '開始播放模擬'}
              onClick={onTogglePlay}
              className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold whitespace-nowrap shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                playIntent.isPlaying
                  ? 'bg-amber-600 text-white hover:bg-amber-700'
                  : 'bg-teal-700 text-white hover:bg-teal-800'
              }`}
            >
              {playIntent.isPlaying ? (
                <>
                  <Pause className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>暫停</span>
                </>
              ) : (
                <>
                  <Play className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>播放</span>
                </>
              )}
            </button>

            <button
              type="button"
              data-testid="playback-speed-cycle"
              title="點擊循環切換播放速率（0.25× / 0.5× / 1× / 2×）"
              aria-label={`目前播放速率 ${playIntent.speed} 倍，點擊切換`}
              onClick={handleCycleSpeed}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-transparent bg-white px-2 py-1.5 font-mono text-xs font-bold text-slate-800 whitespace-nowrap hover:border-slate-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
            >
              {playIntent.speed}×
            </button>

            <button
              type="button"
              data-testid="playback-step"
              title="單步前進"
              aria-label="單步"
              onClick={onStep}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-lg bg-white px-2 py-1.5 text-xs font-semibold text-slate-800 whitespace-nowrap hover:bg-slate-200/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
            >
              <StepForward className="h-4 w-4 shrink-0 text-slate-700" aria-hidden="true" />
              <span className="hidden xl:inline">單步</span>
            </button>

            <button
              type="button"
              data-testid="playback-reset"
              title="重設本實驗"
              aria-label="重設"
              onClick={onReset}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-lg bg-white px-2 py-1.5 text-xs font-semibold text-slate-800 whitespace-nowrap hover:bg-rose-50 hover:text-rose-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
            >
              <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="hidden xl:inline">重設</span>
            </button>
          </div>
        ) : null}

        {/* 右區：按需右側抽屜開關（微觀／圖表／任務／儀器）＋ 重設（靜態單元）＋ 分享 QR ＋ 全螢幕 */}
        <div className="flex flex-wrap items-center gap-1.5">
          {!showPlaybackControls ? (
            <button
              type="button"
              data-testid="playback-reset"
              title="重設本實驗"
              aria-label="重設"
              onClick={onReset}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800 whitespace-nowrap hover:bg-rose-50 hover:text-rose-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
            >
              <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>重設</span>
            </button>
          ) : null}
          {showMicroTab ? (
            <button
              type="button"
              data-testid="drawer-tab-micro"
              aria-pressed={activeDrawer === 'micro'}
              onClick={() => onToggleDrawer('micro')}
              className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-bold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                activeDrawer === 'micro'
                  ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                  : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
              }`}
            >
              <Microscope className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>微觀</span>
            </button>
          ) : null}

          <button
            type="button"
            data-testid="drawer-tab-data"
            aria-pressed={activeDrawer === 'data'}
            onClick={() => onToggleDrawer('data')}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-bold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
              activeDrawer === 'data'
                ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
            }`}
          >
            <BarChart3 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>圖表</span>
            {dataPointCount > 0 ? (
              <span
                className={`rounded-full px-1.5 py-0.5 font-mono text-[11px] leading-none ${
                  activeDrawer === 'data'
                    ? 'bg-teal-900/60 text-teal-50'
                    : 'bg-teal-100 text-teal-800'
                }`}
              >
                {dataPointCount}
              </span>
            ) : null}
          </button>

          <button
            type="button"
            data-testid="drawer-tab-mission"
            aria-pressed={activeDrawer === 'mission' || mode === 'mission'}
            onClick={() => onToggleDrawer('mission')}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-bold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
              activeDrawer === 'mission'
                ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                : mode === 'mission'
                  ? 'border-teal-600 bg-teal-50 text-teal-900'
                  : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
            }`}
          >
            <Target className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>任務</span>
            {missionSummary ? (
              <span
                className={`rounded-full px-1.5 py-0.5 font-mono text-[11px] leading-none ${
                  activeDrawer === 'mission'
                    ? 'bg-teal-900/60 text-teal-50'
                    : 'bg-slate-200 text-slate-800'
                }`}
              >
                {missionSummary}
              </span>
            ) : null}
          </button>

          {!isSoloMode && onOpenShareModal ? (
            <button
              type="button"
              data-testid="share-unit-button"
              title="產生單一單元直連網址與 QR Code（給學生平板掃描）"
              onClick={onOpenShareModal}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border border-teal-300 bg-teal-50 px-2.5 py-1.5 text-xs font-bold text-teal-900 whitespace-nowrap hover:bg-teal-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
            >
              <QrCode className="h-4 w-4 shrink-0 text-teal-700" aria-hidden="true" />
              <span>分享</span>
            </button>
          ) : null}

          <FullscreenToggle targetRef={fullscreenTargetRef} compactLabel />
        </div>
      </div>
    </header>
  );
}
