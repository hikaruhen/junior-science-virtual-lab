import { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  HelpCircle,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type { MissionCheckResult } from '../../types/simulation';
import type { M06SubExperimentId } from './M06Module';
import {
  M06_MISSIONS,
  REQUIRED_T1_SAMPLES,
  evaluateM06Mission,
  type M06MissionId,
  type M06MissionRuntimeState,
} from './m06Missions';

export interface M06MissionPanelProps {
  activeMissionId: string | null;
  completedMissionIds: readonly string[];
  missionState: M06MissionRuntimeState;
  resetCounter?: number;
  onSelectMission: (missionId: M06MissionId) => void;
  onMissionPassed: (missionId: M06MissionId) => void;
  onJumpToSubExperiment: (subExp: M06SubExperimentId) => void;
}

export function MissionPanel({
  activeMissionId,
  completedMissionIds,
  missionState,
  resetCounter = 0,
  onSelectMission,
  onMissionPassed,
  onJumpToSubExperiment,
}: M06MissionPanelProps) {
  const resolvedActiveId: M06MissionId =
    activeMissionId === 'M06-T1' ||
    activeMissionId === 'M06-T2' ||
    activeMissionId === 'M06-T3'
      ? activeMissionId
      : 'M06-T1';

  const activeSpec =
    M06_MISSIONS.find((m) => m.id === resolvedActiveId) ?? M06_MISSIONS[0];

  const [result, setResult] = useState<MissionCheckResult | null>(null);
  const [showHint, setShowHint] = useState(false);
  const steps = missionSteps(resolvedActiveId, missionState);
  const progressKey = JSON.stringify(steps);

  useEffect(() => {
    setShowHint(false);
  }, [resetCounter, resolvedActiveId]);

  useEffect(() => {
    setResult(null);
  }, [resetCounter, resolvedActiveId, progressKey]);

  const handleEvaluate = () => {
    const check = evaluateM06Mission(resolvedActiveId, missionState);
    setResult(check);
    if (check.passed) onMissionPassed(resolvedActiveId);
  };

  return (
    <div data-testid="mission-panel" className="space-y-3 bg-white p-3 text-sm text-slate-900">
      <div className="flex items-center gap-2 font-bold">
        <Sparkles className="h-5 w-5 text-teal-700" aria-hidden="true" />
        <span>實驗挑戰</span>
        <span data-testid="m06-mission-progress-badge" className="ml-auto text-teal-800">
          已通關 {M06_MISSIONS.filter(m => completedMissionIds.includes(m.id)).length} / 3
        </span>
      </div>
      <div className="grid grid-cols-3 gap-1">
        {M06_MISSIONS.map(mission => (
          <button key={mission.id} type="button"
            data-testid={'mission-card-' + mission.id}
            aria-pressed={mission.id === resolvedActiveId}
            onClick={() => onSelectMission(mission.id)}
            className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl bg-slate-100 px-1 font-bold hover:bg-teal-100 aria-pressed:bg-teal-700 aria-pressed:text-white">
            {mission.title}
            {completedMissionIds.includes(mission.id) && <CheckCircle2 className="h-4 w-4 shrink-0" aria-label="已通關" />}
          </button>
        ))}
      </div>
      <p className="text-base font-semibold leading-relaxed">{activeSpec.prompt}</p>
      <ul className="space-y-1">
        {steps.map(([label, done], i) => (
          <li key={i} className={'flex items-center gap-2 ' + (done ? 'font-semibold text-teal-800' : 'text-slate-700')}>
            {done ? <CheckCircle2 aria-label="已完成" className="h-5 w-5 shrink-0" />
              : <span aria-label="待完成" className="inline-block h-5 w-5 shrink-0 rounded-full border-2 border-slate-300" />}
            {label}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2 font-bold">
        <button type="button" data-testid={'m06-mission-jump-' + activeSpec.id}
          onClick={() => onJumpToSubExperiment(activeSpec.recommendedSubExp)}
          className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-xl bg-teal-50 px-3 text-teal-900 hover:bg-teal-100">
          去實驗 <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
        </button>
        <button type="button" data-testid="m06-mission-hint-btn"
          aria-expanded={showHint} onClick={() => setShowHint(prev => !prev)}
          className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-slate-300 px-3 text-slate-700 hover:bg-slate-100">
          <HelpCircle className="h-4 w-4" aria-hidden="true" />提示
        </button>
        <button type="button" data-testid={'m06-mission-check-' + activeSpec.id} onClick={handleEvaluate}
          className="min-h-[44px] flex-1 whitespace-nowrap rounded-xl bg-teal-700 px-3 text-white hover:bg-teal-800">
          檢查成果
        </button>
      </div>
      {showHint && (
        <ul data-testid="m06-mission-hints" className="list-disc space-y-1 rounded-xl bg-amber-50 py-2 pl-7 pr-3 text-amber-950">
          {activeSpec.hints.map(h => <li key={h}>{h}</li>)}
        </ul>
      )}
      {result && (
        <div data-testid="m06-mission-feedback" role="status"
          className={'flex items-start gap-2 rounded-xl p-3 font-semibold ' + (result.passed
            ? 'bg-emerald-50 text-emerald-950' : 'bg-sky-50 text-sky-950')}>
          {result.passed ? <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
            : <XCircle className="h-5 w-5 shrink-0" aria-hidden="true" />}
          {result.feedback}
        </div>
      )}
    </div>
  );
}

function missionSteps(id: M06MissionId, state: M06MissionRuntimeState): [string, boolean][] {
  switch (id) {
    case 'M06-T1':
      return REQUIRED_T1_SAMPLES.map(({ id: sample, label }) => {
        const tasks = [];
        if (!state.t1ConductivityTestedIds.includes(sample)) tasks.push('導電');
        if (!state.t1HammerTestedIds.includes(sample)) tasks.push('敲擊');
        if (!state.t1CorrectClassificationIds.includes(sample) ||
            (sample === 'graphite' && !state.t1GraphiteExceptionIdentified)) tasks.push('分類');
        return [tasks.length ? label + ' · 尚需' + tasks.join('、') : label, tasks.length === 0];
      });
    case 'M06-T2':
      return [
        ['做出 Mg²⁺ 或 Cl⁻', state.t2Mg2PlusBuilt || state.t2ClMinusBuilt],
        ['一對同位素快照', state.t2IsotopeSnapshotPaired],
      ];
    case 'M06-T3':
      return [
        ['比較金屬（' + Math.min(2, state.t3TestedAlkaliMetals.length) + '/2）', state.t3TestedAlkaliMetals.length >= 2],
        ['判斷 M 的族別', state.t3UnknownElementAssignedGroup === 1],
        ['選出水分子', state.t3H2OAssembled],
      ];
  }
}
