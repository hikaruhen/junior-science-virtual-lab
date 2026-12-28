import { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  HelpCircle,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type { MissionCheckResult } from '../../types/simulation';
import type { M10SubExperimentId } from './M10Module';
import {
  M10_MISSIONS,
  evaluateM10Mission,
  type M10MissionId,
  type M10MissionRuntimeState,
} from './m10Missions';

export interface M10MissionPanelProps {
  activeMissionId: string | null;
  completedMissionIds: readonly string[];
  missionState: M10MissionRuntimeState;
  resetCounter?: number;
  onSelectMission: (missionId: M10MissionId) => void;
  onUpdateMissionState: (patch: Partial<M10MissionRuntimeState>) => void;
  onMissionPassed: (missionId: M10MissionId) => void;
  onJumpToSubExperiment: (subExp: M10SubExperimentId) => void;
}

function getSubExpLabel(subExp: M10SubExperimentId): string {
  switch (subExp) {
    case 'sub1_hooke_equilibrium':
      return '子實驗 1';
    case 'sub2_friction':
      return '子實驗 2';
    case 'sub3_pressure':
      return '子實驗 3';
    case 'sub4_buoyancy':
      return '子實驗 4';
  }
}

export function MissionPanel({
  activeMissionId,
  completedMissionIds,
  missionState,
  resetCounter = 0,
  onSelectMission,
  onUpdateMissionState,
  onMissionPassed,
  onJumpToSubExperiment,
}: M10MissionPanelProps) {
  const resolvedActiveId: M10MissionId =
    activeMissionId === 'M10-T1' ||
    activeMissionId === 'M10-T2' ||
    activeMissionId === 'M10-T3'
      ? activeMissionId
      : 'M10-T1';

  const activeSpec =
    M10_MISSIONS.find((m) => m.id === resolvedActiveId) ?? M10_MISSIONS[0];

  const [resultsByMission, setResultsByMission] = useState<
    Partial<Record<M10MissionId, MissionCheckResult>>
  >({});
  const [showHint, setShowHint] = useState<boolean>(false);

  useEffect(() => {
    if (resetCounter > 0) {
      setResultsByMission({});
      setShowHint(false);
    }
  }, [resetCounter]);

  const currentResult = resultsByMission[resolvedActiveId] ?? null;
  const isCurrentPassed = completedMissionIds.includes(resolvedActiveId);

  const handleEvaluate = () => {
    const res = evaluateM10Mission(resolvedActiveId, missionState);
    setResultsByMission((prev) => ({ ...prev, [resolvedActiveId]: res }));
    if (res.passed) {
      onMissionPassed(resolvedActiveId);
    }
  };

  const t2Ok =
    missionState.t2WoodAreaInvarianceLatched ||
    Boolean(missionState.frictionObs?.hasVerifiedWoodAreaInvariance);
  const t3Ok =
    missionState.t3SubmarineSuspendedLatched ||
    Boolean(missionState.buoyancyObs?.submarineIsNeutrallySuspended);

  return (
    <div
      data-testid="mission-panel"
      className="rounded-2xl border border-teal-300 bg-white p-2.5 shadow-sm lg:max-h-[215px] lg:overflow-y-auto"
    >
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
          <Sparkles className="h-4 w-4 text-teal-700" aria-hidden="true" />
          <span>M10 過關任務挑戰</span>
          <span
            data-testid="m10-mission-progress-badge"
            className="rounded-full border border-teal-300 bg-teal-50 px-2 py-0.5 font-mono text-[11px] font-bold text-teal-900"
          >
            已通關 {completedMissionIds.filter((id) => id.startsWith('M10-')).length} / 3
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid={`m10-mission-jump-${activeSpec.id}`}
            onClick={() => onJumpToSubExperiment(activeSpec.recommendedSubExp)}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border border-sky-700 bg-sky-50 px-2.5 text-xs font-bold text-sky-950 hover:bg-sky-100"
          >
            <span>前往{getSubExpLabel(activeSpec.recommendedSubExp)}</span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            data-testid="m10-mission-hint-btn"
            aria-pressed={showHint}
            onClick={() => setShowHint((prev) => !prev)}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
          >
            <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>提示</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        {M10_MISSIONS.map((mission) => {
          const isSelected = mission.id === resolvedActiveId;
          const isPassed = completedMissionIds.includes(mission.id);
          return (
            <button
              key={mission.id}
              type="button"
              data-testid={`mission-card-${mission.id}`}
              aria-pressed={isSelected}
              title={`任務 ${mission.order}：${mission.title}`}
              onClick={() => {
                onSelectMission(mission.id);
                setShowHint(false);
              }}
              className={`flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-xl border px-2 py-1 text-center text-xs font-bold ${
                isSelected
                  ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                  : isPassed
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                    : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
              }`}
            >
              <span>任務 {mission.order}</span>
              {isPassed ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : null}
            </button>
          );
        })}
      </div>

      <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50/80 p-2">
        <div className="mb-1 text-xs font-bold text-slate-900">
          任務 {activeSpec.order}：{activeSpec.title}
        </div>
        <p className="text-xs leading-relaxed text-slate-800">{activeSpec.prompt}</p>

        {resolvedActiveId === 'M10-T1' ? (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <label htmlFor="m10-t1-k-input" className="text-xs font-bold text-slate-800">
                k (gw/cm)
              </label>
              <input
                id="m10-t1-k-input"
                data-testid="m10-t1-k-input"
                type="number"
                step="0.5"
                placeholder="例 25"
                value={missionState.t1SpringKInput}
                onChange={(e) =>
                  onUpdateMissionState({ t1SpringKInput: e.target.value })
                }
                className="min-h-[44px] w-24 rounded-lg border border-slate-300 bg-white px-2 font-mono text-xs font-bold text-slate-900"
              />
              <label htmlFor="m10-t1-w-input" className="text-xs font-bold text-slate-800">
                掛物重 (gw)
              </label>
              <input
                id="m10-t1-w-input"
                data-testid="m10-t1-w-input"
                type="number"
                step="1"
                placeholder="例 75"
                value={missionState.t1UnknownWeightInput}
                onChange={(e) =>
                  onUpdateMissionState({ t1UnknownWeightInput: e.target.value })
                }
                className="min-h-[44px] w-24 rounded-lg border border-slate-300 bg-white px-2 font-mono text-xs font-bold text-slate-900"
              />
            </div>

            <button
              type="button"
              data-testid="m10-mission-check-M10-T1"
              onClick={handleEvaluate}
              className="min-h-[44px] min-w-[44px] rounded-xl bg-teal-700 px-4 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
            >
              {isCurrentPassed ? '已通關 (重驗)' : '送出判分'}
            </button>
          </div>
        ) : resolvedActiveId === 'M10-T2' ? (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <span
              className={`rounded-lg border px-2 py-1 text-[11px] font-bold ${
                t2Ok
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                  : 'border-slate-300 bg-white text-slate-600'
              }`}
            >
              {t2Ok
                ? '✓ 已記錄木板同正向力寬面與窄面數據（面積無關已驗證）'
                : '○ 尚未湊齊木板同正向力寬／窄面雙筆記錄'}
            </span>
            <button
              type="button"
              data-testid="m10-mission-check-M10-T2"
              onClick={handleEvaluate}
              className="min-h-[44px] min-w-[44px] rounded-xl bg-teal-700 px-4 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
            >
              {isCurrentPassed ? '已通關 (重驗)' : '檢核面積無關'}
            </button>
          </div>
        ) : (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <span
              className={`rounded-lg border px-2 py-1 text-[11px] font-bold ${
                t3Ok
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                  : 'border-slate-300 bg-white text-slate-600'
              }`}
            >
              {t3Ok
                ? '✓ 潛水艇已達成水中懸浮平衡（B = W）'
                : '○ 尚未達成潛水艇懸浮平衡'}
            </span>
            <button
              type="button"
              data-testid="m10-mission-check-M10-T3"
              onClick={handleEvaluate}
              className="min-h-[44px] min-w-[44px] rounded-xl bg-teal-700 px-4 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
            >
              {isCurrentPassed ? '已通關 (重驗)' : '檢核懸浮狀態'}
            </button>
          </div>
        )}

        {showHint ? (
          <ul
            data-testid="m10-mission-hints"
            className="mt-2 list-disc space-y-0.5 rounded-lg border border-amber-200 bg-amber-50/90 py-1.5 pl-6 pr-2 text-[11px] text-amber-950"
          >
            {activeSpec.hints.map((hint, i) => (
              <li key={i}>{hint}</li>
            ))}
          </ul>
        ) : null}

        {currentResult ? (
          <div
            data-testid="m10-mission-feedback"
            className={`mt-2 flex items-start gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
              currentResult.passed
                ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                : 'border-rose-300 bg-rose-50 text-rose-950'
            }`}
          >
            {currentResult.passed ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
            ) : (
              <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" aria-hidden="true" />
            )}
            <span>{currentResult.feedback}</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}
