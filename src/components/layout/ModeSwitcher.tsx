import { Compass, Target } from 'lucide-react';
import type { SimulationMode } from '../../types/simulation';

export interface ModeSwitcherProps {
  mode: SimulationMode;
  onChange: (mode: SimulationMode) => void;
  missionSummary?: string;
}

export function ModeSwitcher({ mode, onChange, missionSummary }: ModeSwitcherProps) {
  return (
    <div
      role="group"
      aria-label="實驗模式切換"
      className="inline-flex items-center rounded-xl border border-slate-300 bg-slate-100 p-1 gap-1"
    >
      <button
        type="button"
        data-testid="mode-explore"
        aria-pressed={mode === 'explore'}
        onClick={() => onChange('explore')}
        className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
          mode === 'explore'
            ? 'bg-teal-700 text-white shadow-sm'
            : 'text-slate-700 hover:bg-white/80 hover:text-slate-900'
        }`}
      >
        <Compass className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>自由探究</span>
      </button>

      <button
        type="button"
        data-testid="mode-mission"
        aria-pressed={mode === 'mission'}
        onClick={() => onChange('mission')}
        className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
          mode === 'mission'
            ? 'bg-teal-700 text-white shadow-sm'
            : 'text-slate-700 hover:bg-white/80 hover:text-slate-900'
        }`}
      >
        <Target className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>過關任務</span>
        {missionSummary ? (
          <span
            className={`rounded-md px-1.5 py-0.5 font-mono text-xs tabular-nums ${
              mode === 'mission'
                ? 'bg-teal-800 text-teal-50'
                : 'bg-slate-200 text-slate-700'
            }`}
          >
            {missionSummary}
          </span>
        ) : null}
      </button>
    </div>
  );
}
