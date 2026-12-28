import { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  HelpCircle,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type { MissionCheckResult } from '../../types/simulation';
import type { M04SubExperimentId } from './M04Module';
import {
  M04_MISSIONS,
  evaluateM04Mission,
  type M04MissionId,
  type M04MissionRuntimeState,
} from './m04Missions';

export interface M04MissionPanelProps {
  activeMissionId: string | null;
  completedMissionIds: readonly string[];
  missionState: M04MissionRuntimeState;
  resetCounter?: number;
  onSelectMission: (missionId: M04MissionId) => void;
  onUpdateMissionState: (patch: Partial<M04MissionRuntimeState>) => void;
  onMissionPassed: (missionId: M04MissionId) => void;
  onJumpToSubExperiment: (subExp: M04SubExperimentId) => void;
}

function getSubExpLabel(subExp: M04SubExperimentId): string {
  switch (subExp) {
    case 'sub1_pinhole':
      return '針孔成像';
    case 'sub2_mirror':
      return '面鏡';
    case 'sub3_refraction':
      return '光的折射';
    case 'sub4_lens':
      return '透鏡';
    case 'sub5_prism':
      return '三稜鏡與色散';
    case 'sub6_color':
      return '光與顏色';
    case 'sub7_vision':
      return '視力矯正';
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
}: M04MissionPanelProps) {
  const resolvedActiveId: M04MissionId =
    activeMissionId === 'M04-T1' ||
    activeMissionId === 'M04-T2' ||
    activeMissionId === 'M04-T3'
      ? activeMissionId
      : 'M04-T1';

  const activeSpec =
    M04_MISSIONS.find((m) => m.id === resolvedActiveId) ?? M04_MISSIONS[0];

  const [resultsByMission, setResultsByMission] = useState<
    Partial<Record<M04MissionId, MissionCheckResult>>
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
    const res = evaluateM04Mission(resolvedActiveId, missionState);
    setResultsByMission((prev) => ({ ...prev, [resolvedActiveId]: res }));
    if (res.passed) {
      onMissionPassed(resolvedActiveId);
    }
  };

  const lensObs = missionState.lensObservation;
  const eyeObs = missionState.eyeObservation;

  return (
    <div
      data-testid="mission-panel"
      className="rounded-2xl border border-teal-300 bg-white p-2.5 shadow-sm lg:max-h-[215px] lg:overflow-y-auto"
    >
      {/* 頂部：標題、進度與跳轉／提示按鈕 */}
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
          <Sparkles className="h-4 w-4 text-teal-700" aria-hidden="true" />
          <span>M04 過關任務挑戰</span>
          <span
            data-testid="m04-mission-progress-badge"
            className="rounded-full border border-teal-300 bg-teal-50 px-2 py-0.5 font-mono text-[11px] font-bold text-teal-900"
          >
            已通關 {completedMissionIds.filter((id) => id.startsWith('M04-')).length} / 3
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid={`m04-mission-jump-${activeSpec.id}`}
            onClick={() => onJumpToSubExperiment(activeSpec.recommendedSubExp)}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border border-sky-700 bg-sky-50 px-2.5 text-xs font-bold text-sky-950 hover:bg-sky-100"
          >
            <span>前往{getSubExpLabel(activeSpec.recommendedSubExp)}</span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            data-testid="m04-mission-hint-btn"
            aria-pressed={showHint}
            onClick={() => setShowHint((prev) => !prev)}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
          >
            <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>提示</span>
          </button>
        </div>
      </div>

      {/* 3 題切換按鈕 */}
      <div className="grid grid-cols-3 gap-1.5">
        {M04_MISSIONS.map((mission) => {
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
              className={`flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-xl border px-2 py-1.5 text-center text-xs font-bold transition-colors ${
                isSelected
                  ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                  : isPassed
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                    : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
              }`}
            >
              <span>任務 {mission.order}</span>
              {isPassed ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : null}
            </button>
          );
        })}
      </div>

      {/* 題幹與互動判分列 */}
      <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50/80 p-2">
        <div className="mb-1 text-xs font-bold text-slate-900">
          任務 {activeSpec.order}：{activeSpec.title}
        </div>
        <p className="text-xs leading-relaxed text-slate-800">{activeSpec.prompt}</p>

        {resolvedActiveId === 'M04-T1' ? (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`rounded-lg border px-2 py-1 text-[11px] font-bold ${
                  missionState.glassTirTriggered
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                    : 'border-slate-300 bg-white text-slate-600'
                }`}
              >
                {missionState.glassTirTriggered
                  ? '✓ 已觸發全反射'
                  : '○ 尚未觸發全反射'}
              </span>
              <label
                htmlFor="m04-t1-critical-input"
                className="text-xs font-bold text-slate-800"
              >
                臨界角 (°)
              </label>
              <input
                id="m04-t1-critical-input"
                data-testid="m04-t1-critical-input"
                type="number"
                step="0.1"
                placeholder="例 41.8"
                value={missionState.t1CriticalAngleInput}
                onChange={(e) =>
                  onUpdateMissionState({ t1CriticalAngleInput: e.target.value })
                }
                className="min-h-[44px] w-28 rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-xs font-bold text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <button
              type="button"
              data-testid="m04-mission-check-M04-T1"
              onClick={handleEvaluate}
              className="min-h-[44px] min-w-[44px] rounded-xl bg-teal-700 px-4 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
            >
              {isCurrentPassed ? '已通關 (重驗)' : '送出判分'}
            </button>
          </div>
        ) : resolvedActiveId === 'M04-T2' ? (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
              <span className="rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-slate-800">
                目前放大率：
                {lensObs?.magnification !== null && lensObs?.magnification !== undefined
                  ? `${Math.abs(lensObs.magnification).toFixed(2)}×`
                  : '—'}
              </span>
              <span
                className={`rounded-lg border px-2 py-1 ${
                  lensObs?.isScreenFocused
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                    : 'border-slate-300 bg-white text-slate-600'
                }`}
              >
                {lensObs?.isScreenFocused ? '✓ 紙屏已對焦' : '○ 紙屏尚未對焦'}
              </span>
            </div>

            <button
              type="button"
              data-testid="m04-mission-check-M04-T2"
              onClick={handleEvaluate}
              className="min-h-[44px] min-w-[44px] rounded-xl bg-teal-700 px-4 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
            >
              {isCurrentPassed ? '已通關 (重驗)' : '檢核成像'}
            </button>
          </div>
        ) : (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
              <span
                className={`rounded-lg border px-2 py-1 ${
                  eyeObs?.visionType === 'myopia' && eyeObs?.isCorrected && eyeObs?.isFocusOnRetina
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                    : 'border-slate-300 bg-white text-slate-600'
                }`}
              >
                {eyeObs?.visionType === 'myopia' && eyeObs?.isCorrected && eyeObs?.isFocusOnRetina
                  ? '✓ 近視眼已精準對焦視網膜'
                  : '○ 請於「視力矯正」為近視眼配戴凹透鏡'}
              </span>
            </div>

            <button
              type="button"
              data-testid="m04-mission-check-M04-T3"
              onClick={handleEvaluate}
              className="min-h-[44px] min-w-[44px] rounded-xl bg-teal-700 px-4 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
            >
              {isCurrentPassed ? '已通關 (重驗)' : '檢核視力矯正'}
            </button>
          </div>
        )}

        {showHint ? (
          <ul
            data-testid="m04-mission-hints"
            className="mt-2 list-disc space-y-0.5 rounded-lg border border-amber-200 bg-amber-50/90 py-1.5 pl-6 pr-2 text-[11px] text-amber-950"
          >
            {activeSpec.hints.map((hint, i) => (
              <li key={i}>{hint}</li>
            ))}
          </ul>
        ) : null}

        {currentResult ? (
          <div
            data-testid="m04-mission-feedback"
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
