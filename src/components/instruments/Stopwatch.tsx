import { useEffect, useRef, useState } from 'react';
import { Flag, Pause, Play, RotateCcw } from 'lucide-react';
import {
  appendStopwatchLap,
  formatStopwatchTime,
  type StopwatchLap,
} from '../../engines/instrumentMath';

export interface StopwatchProps {
  /** 若由外部模擬提供時間（秒），則同步顯示外部時間；否則以內部獨立碼錶運作 */
  externalSeconds?: number;
  className?: string;
}

export function Stopwatch({ externalSeconds, className = '' }: StopwatchProps) {
  const isControlled = externalSeconds !== undefined;
  const [running, setRunning] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [laps, setLaps] = useState<StopwatchLap[]>([]);
  const lastTickRef = useRef<number | null>(null);

  useEffect(() => {
    if (isControlled || !running) {
      lastTickRef.current = null;
      return;
    }

    let rafId = 0;
    const tick = (now: number) => {
      if (lastTickRef.current !== null) {
        const dt = (now - lastTickRef.current) / 1000;
        setElapsedSeconds((prev) => prev + dt);
      }
      lastTickRef.current = now;
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isControlled, running]);

  const currentSeconds = isControlled ? externalSeconds : elapsedSeconds;
  const formatted = formatStopwatchTime(currentSeconds);

  const handleLap = () => {
    setLaps((prev) => appendStopwatchLap(prev, currentSeconds));
  };

  const handleReset = () => {
    setRunning(false);
    setElapsedSeconds(0);
    setLaps([]);
  };

  return (
    <div
      data-testid="instrument-stopwatch"
      className={`flex flex-col gap-2.5 rounded-2xl border border-slate-300 bg-white p-3 shadow-sm ${className}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="rounded-md bg-slate-900 px-2 py-0.5 text-xs font-bold text-white">
          數位碼錶 Stopwatch
        </span>
        <span className="text-xs font-semibold text-slate-600">
          {isControlled ? '同步模擬時鐘' : running ? '計時中' : '待機'}
        </span>
      </div>

      {/* 高對比數位面板 */}
      <div className="flex items-center justify-between rounded-xl border-2 border-slate-800 bg-slate-950 px-4 py-3 text-emerald-400 shadow-inner">
        <span
          data-testid="stopwatch-display"
          className="font-mono text-2xl font-bold tracking-wider tabular-nums"
        >
          {formatted}
        </span>
        <span className="font-mono text-xs text-slate-400">MM:SS.cc</span>
      </div>

      {/* 三大觸控操作鈕（皆 >= 44px） */}
      <div className="grid grid-cols-3 gap-2">
        <button
          type="button"
          data-testid="stopwatch-toggle"
          disabled={isControlled}
          onClick={() => setRunning((prev) => !prev)}
          className={`inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border text-xs font-bold transition-colors disabled:opacity-50 ${
            running
              ? 'border-amber-600 bg-amber-600 text-white hover:bg-amber-700'
              : 'border-teal-700 bg-teal-700 text-white hover:bg-teal-800'
          }`}
        >
          {running ? (
            <>
              <Pause className="h-4 w-4" aria-hidden="true" />
              暫停
            </>
          ) : (
            <>
              <Play className="h-4 w-4" aria-hidden="true" />
              計時
            </>
          )}
        </button>

        <button
          type="button"
          data-testid="stopwatch-lap"
          onClick={handleLap}
          className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-slate-300 bg-slate-50 text-xs font-bold text-slate-800 hover:bg-slate-100"
        >
          <Flag className="h-4 w-4 text-sky-700" aria-hidden="true" />
          分圈
        </button>

        <button
          type="button"
          data-testid="stopwatch-reset"
          onClick={handleReset}
          className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-slate-300 bg-slate-50 text-xs font-bold text-slate-800 hover:bg-slate-100"
        >
          <RotateCcw className="h-4 w-4 text-slate-600" aria-hidden="true" />
          歸零
        </button>
      </div>

      {laps.length > 0 ? (
        <div
          data-testid="stopwatch-laps"
          className="max-h-20 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs tabular-nums"
        >
          {laps.slice(-3).reverse().map((lap) => (
            <div key={lap.index} className="flex justify-between text-slate-800">
              <span>#{lap.index}</span>
              <span>Δ {formatStopwatchTime(lap.deltaSeconds)}</span>
              <span className="font-bold">{formatStopwatchTime(lap.totalSeconds)}</span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
