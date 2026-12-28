import { Gauge, Pause, Play, RotateCcw, StepForward } from 'lucide-react';
import {
  PLAYBACK_SPEED_OPTIONS,
  type PlayIntentState,
  type PlaybackSpeed,
} from '../../types/simulation';

export interface PlaybackBarProps {
  playIntent: PlayIntentState;
  elapsedTime: number;
  stepCount: number;
  onTogglePlay: () => void;
  onSpeedChange: (speed: PlaybackSpeed) => void;
  onStep: () => void;
  onReset: () => void;
}

export function PlaybackBar({
  playIntent,
  elapsedTime,
  stepCount,
  onTogglePlay,
  onSpeedChange,
  onStep,
  onReset,
}: PlaybackBarProps) {
  return (
    <footer
      aria-label="模擬播放控制列"
      className="sticky bottom-0 z-20 shrink-0 border-t border-slate-300 bg-white/95 backdrop-blur supports-[backdrop-filter]:bg-white/90"
    >
      <div className="mx-auto flex w-full max-w-[1600px] flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-4">
        {/* 主要操作鈕：播放/暫停、慢速與速率、單步、重設 */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="playback-toggle"
            aria-pressed={playIntent.isPlaying}
            onClick={onTogglePlay}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-bold whitespace-nowrap shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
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

          <div
            role="group"
            aria-label="模擬速率控制"
            className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-slate-100 p-1"
          >
            <span className="hidden items-center gap-1 px-2 text-xs font-semibold text-slate-600 sm:inline-flex">
              <Gauge className="h-3.5 w-3.5" aria-hidden="true" />
              速率
            </span>
            {PLAYBACK_SPEED_OPTIONS.map((speedOption) => {
              const isSelected = playIntent.speed === speedOption;
              const isSlow = speedOption === 0.25;
              const label = isSlow ? '慢速 0.25×' : `${speedOption}×`;
              return (
                <button
                  key={speedOption}
                  type="button"
                  data-testid={isSlow ? 'playback-slow' : `playback-speed-${speedOption}`}
                  aria-pressed={isSelected}
                  onClick={() => onSpeedChange(speedOption)}
                  className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg px-2.5 py-1.5 font-mono text-xs font-bold whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                    isSelected
                      ? 'bg-slate-900 text-white shadow-sm'
                      : 'text-slate-700 hover:bg-white hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            data-testid="playback-step"
            onClick={onStep}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 whitespace-nowrap shadow-sm transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
          >
            <StepForward className="h-4 w-4 shrink-0 text-slate-700" aria-hidden="true" />
            <span>單步</span>
          </button>

          <button
            type="button"
            data-testid="playback-reset"
            onClick={onReset}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 whitespace-nowrap shadow-sm transition-colors hover:border-rose-300 hover:bg-rose-50 hover:text-rose-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
          >
            <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>重設</span>
          </button>
        </div>

        {/* 播放意圖狀態與計時遙測 */}
        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
          <span
            data-testid="playback-status-badge"
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 ${
              playIntent.isPlaying
                ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                : 'border-slate-300 bg-slate-100 text-slate-800'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                playIntent.isPlaying ? 'bg-emerald-600' : 'bg-slate-500'
              }`}
              aria-hidden="true"
            />
            {playIntent.isPlaying ? `進行中（${playIntent.speed}×）` : '預設暫停待命'}
          </span>

          <div className="inline-flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-slate-800 tabular-nums">
            <span data-testid="playback-elapsed">t = {elapsedTime.toFixed(2)} s</span>
            <span className="text-slate-300" aria-hidden="true">|</span>
            <span data-testid="playback-steps">步數 {stepCount}</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
