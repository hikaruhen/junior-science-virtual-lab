import { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  HelpCircle,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type { MissionCheckResult } from '../../types/simulation';
import type { M13SubExperimentId } from './M13Module';
import {
  M13_MISSIONS,
  evaluateM13Mission,
  findFourToOneRubberTrialPair,
  type M13MissionId,
  type M13MissionRuntimeState,
} from './m13Missions';

export interface M13MissionPanelProps {
  activeMissionId: string | null;
  completedMissionIds: readonly string[];
  missionState: M13MissionRuntimeState;
  resetCounter?: number;
  onSelectMission: (missionId: M13MissionId) => void;
  onMissionPassed: (missionId: M13MissionId) => void;
  onJumpToSubExperiment: (subExp: M13SubExperimentId) => void;
}

function getSubExpLabel(subExp: M13SubExperimentId): string {
  switch (subExp) {
    case 'sub1_circular_cut':
      return '子實驗 1';
    case 'sub2_rubber_stopper':
      return '子實驗 2';
    case 'sub3_gravity_kepler':
      return '子實驗 3';
  }
}

export function MissionPanel({
  activeMissionId,
  completedMissionIds,
  missionState,
  resetCounter = 0,
  onSelectMission,
  onMissionPassed,
  onJumpToSubExperiment,
}: M13MissionPanelProps) {
  const resolvedActiveId: M13MissionId =
    activeMissionId === 'M13-T1' ||
    activeMissionId === 'M13-T2' ||
    activeMissionId === 'M13-T3'
      ? activeMissionId
      : 'M13-T1';

  const activeSpec =
    M13_MISSIONS.find((m) => m.id === resolvedActiveId) ?? M13_MISSIONS[0];

  const [resultsByMission, setResultsByMission] = useState<
    Partial<Record<M13MissionId, MissionCheckResult>>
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
    const res = evaluateM13Mission(resolvedActiveId, missionState);
    setResultsByMission((prev) => ({ ...prev, [resolvedActiveId]: res }));
    if (res.passed) {
      onMissionPassed(resolvedActiveId);
    }
  };

  const t1Hit =
    missionState.t1TargetHitLatched ||
    Boolean(missionState.circularObs?.isCut && missionState.circularObs?.targetHit);
  const t2Pair = findFourToOneRubberTrialPair(missionState.rubberObs);
  const gravObs = missionState.gravityObs;
  const t3Ready =
    gravObs?.orbitRegime === 'elliptical' &&
    !gravObs.crashed &&
    gravObs.showKeplerSectors;

  return (
    <div
      data-testid="mission-panel"
      className="rounded-2xl border border-teal-300 bg-white p-2.5 shadow-sm lg:max-h-[215px] lg:overflow-y-auto"
    >
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
          <Sparkles className="h-4 w-4 text-teal-700" aria-hidden="true" />
          <span>M13 過關任務挑戰</span>
          <span
            data-testid="m13-mission-progress-badge"
            className="rounded-full border border-teal-300 bg-teal-50 px-2 py-0.5 font-mono text-[11px] font-bold text-teal-900"
          >
            已通關 {completedMissionIds.filter((id) => id.startsWith('M13-')).length} / 3
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid={`m13-mission-jump-${activeSpec.id}`}
            onClick={() => onJumpToSubExperiment(activeSpec.recommendedSubExp)}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border border-sky-700 bg-sky-50 px-2.5 text-xs font-bold text-sky-950 hover:bg-sky-100"
          >
            <span>前往{getSubExpLabel(activeSpec.recommendedSubExp)}</span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            data-testid="m13-mission-hint-btn"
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
        {M13_MISSIONS.map((mission) => {
          const isSelected = mission.id === resolvedActiveId;
          const isPassed = completedMissionIds.includes(mission.id);
          return (
            <button
              key={mission.id}
              type="button"
              data-testid={`mission-card-${mission.id}`}
              aria-pressed={isSelected}
              onClick={() => {
                onSelectMission(mission.id);
                setShowHint(false);
              }}
              className={`flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border px-2 py-1.5 text-center text-xs font-bold ${
                isSelected
                  ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                  : isPassed
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                    : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
              }`}
            >
              <span className="whitespace-nowrap">任務 {mission.order}</span>
              {isPassed ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : null}
            </button>
          );
        })}
      </div>

      <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50/80 p-2">
        <p className="mb-0.5 text-xs font-extrabold text-teal-900">
          任務 {activeSpec.order}：{activeSpec.title}
        </p>
        <p className="text-xs leading-relaxed text-slate-800">{activeSpec.prompt}</p>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
            {resolvedActiveId === 'M13-T1' ? (
              <span
                className={`rounded-lg border px-2 py-1 ${
                  t1Hit
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                    : 'border-slate-300 bg-white text-slate-600'
                }`}
              >
                {t1Hit ? '✓ 切線飛出已命中圓外靶心' : '○ 尚未命中圓外靶心'}
              </span>
            ) : resolvedActiveId === 'M13-T2' ? (
              <span
                className={`rounded-lg border px-2 py-1 ${
                  t2Pair
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                    : 'border-slate-300 bg-white text-slate-600'
                }`}
              >
                {t2Pair
                  ? `✓ 已驗證 4:1 砝碼頻率比 ${t2Pair.freqRatio.toFixed(2)}×`
                  : `○ 已記錄平衡筆數：${missionState.rubberObs?.recordedBalancedTrials.filter((t) => t.isBalanced).length ?? 0} 筆`}
              </span>
            ) : (
              <span
                className={`rounded-lg border px-2 py-1 ${
                  t3Ready
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                    : 'border-slate-300 bg-white text-slate-600'
                }`}
              >
                {t3Ready
                  ? '✓ 穩定橢圓軌道＋克卜勒等時面積已開啟'
                  : '○ 尚未達成穩定橢圓軌道並開啟面積掃描'}
              </span>
            )}
          </div>

          <button
            type="button"
            data-testid={`m13-mission-check-${activeSpec.id}`}
            onClick={handleEvaluate}
            className="min-h-[44px] min-w-[44px] rounded-xl bg-teal-700 px-4 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
          >
            {isCurrentPassed ? '已通關 (重驗)' : '送出檢核'}
          </button>
        </div>

        {showHint ? (
          <ul
            data-testid="m13-mission-hints"
            className="mt-2 list-disc space-y-0.5 rounded-lg border border-amber-200 bg-amber-50/90 py-1.5 pl-6 pr-2 text-[11px] text-amber-950"
          >
            {activeSpec.hints.map((hint, i) => (
              <li key={i}>{hint}</li>
            ))}
          </ul>
        ) : null}

        {currentResult ? (
          <div
            data-testid="m13-mission-feedback"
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
