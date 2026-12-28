import { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  HelpCircle,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type { MissionCheckResult } from '../../types/simulation';
import type { M12SubExperimentId } from './M12Module';
import {
  M12_MISSIONS,
  evaluateM12Mission,
  type M12MissionId,
  type M12MissionRuntimeState,
} from './m12Missions';

export interface M12MissionPanelProps {
  activeMissionId: string | null;
  completedMissionIds: readonly string[];
  missionState: M12MissionRuntimeState;
  resetCounter?: number;
  onSelectMission: (missionId: M12MissionId) => void;
  onMissionPassed: (missionId: M12MissionId) => void;
  onJumpToSubExperiment: (subExp: M12SubExperimentId) => void;
}

function getSubExpLabel(subExp: M12SubExperimentId): string {
  switch (subExp) {
    case 'sub1_first_law':
      return '子實驗 1';
    case 'sub2_second_law':
      return '子實驗 2';
    case 'sub3_elevator_apparent_weight':
      return '子實驗 3';
    case 'sub4_third_law':
      return '子實驗 4';
  }
}

function StatusChip({ done, label }: { done: boolean; label: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-bold ${
        done
          ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
          : 'border-slate-300 bg-white text-slate-700'
      }`}
    >
      <span>{done ? '✓' : '○'}</span>
      <span>{label}</span>
    </span>
  );
}

export function MissionPanel({
  activeMissionId,
  completedMissionIds,
  missionState,
  resetCounter = 0,
  onSelectMission,
  onMissionPassed,
  onJumpToSubExperiment,
}: M12MissionPanelProps) {
  const resolvedActiveId: M12MissionId =
    activeMissionId === 'M12-T1' ||
    activeMissionId === 'M12-T2' ||
    activeMissionId === 'M12-T3'
      ? activeMissionId
      : 'M12-T1';

  const activeSpec =
    M12_MISSIONS.find((m) => m.id === resolvedActiveId) ?? M12_MISSIONS[0];

  const [resultsByMission, setResultsByMission] = useState<
    Partial<Record<M12MissionId, MissionCheckResult>>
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
    const res = evaluateM12Mission(resolvedActiveId, missionState);
    setResultsByMission((prev) => ({ ...prev, [resolvedActiveId]: res }));
    if (res.passed) {
      onMissionPassed(resolvedActiveId);
    }
  };

  // 即時狀態檢查指標
  const secObs = missionState.secondLawObs;
  const t1CountOk = Boolean(secObs && secObs.fixedTotalMassTrialCount >= 3);
  const t1OriginOk = Boolean(secObs?.fixedTotalMassPassesOrigin);

  const elevObs = missionState.elevatorObs;
  const t2MassOk = Boolean(elevObs && Math.abs(elevObs.massKg - 60) <= 0.1);
  const t2RegimeOk = Boolean(elevObs && elevObs.analysis.regime === 'lighter');
  const t2ReadingOk = Boolean(
    elevObs &&
      elevObs.analysis.isValid &&
      Math.abs(elevObs.analysis.apparentMassKgw - 48.0) <= 0.5,
  );

  const thirdObs = missionState.thirdLawObs;
  const t3MassRatioOk = Boolean(
    thirdObs &&
      thirdObs.iceResult.isValid &&
      Math.abs(thirdObs.iceMassBKg / thirdObs.iceMassAKg - 3) <= 0.02,
  );
  const t3ExecutedOk = Boolean(
    thirdObs && thirdObs.iceHasExecutedPush && thirdObs.iceSimTimeS > 0,
  );
  const t3ForceAccelOk = Boolean(
    t3MassRatioOk &&
      thirdObs?.iceResult.forceMagnitudeRatioAtoB === 1 &&
      thirdObs?.iceResult.accelMagnitudeRatioAtoB !== null &&
      thirdObs?.iceResult.accelMagnitudeRatioAtoB !== undefined &&
      Math.abs(thirdObs.iceResult.accelMagnitudeRatioAtoB - 3) <= 0.02,
  );

  return (
    <div
      data-testid="mission-panel"
      className="rounded-2xl border border-teal-300 bg-white px-2.5 py-2 shadow-sm lg:max-h-[215px] lg:overflow-y-auto"
    >
      {/* 頂部：標題、通關進度與跳轉／提示按鈕 */}
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
          <Sparkles className="h-4 w-4 text-teal-700" aria-hidden="true" />
          <span>M12 過關任務挑戰</span>
          <span
            data-testid="m12-mission-progress-badge"
            className="rounded-full border border-teal-300 bg-teal-50 px-2 py-0.5 font-mono text-[11px] font-bold text-teal-900"
          >
            已通關 {completedMissionIds.filter((id) => id.startsWith('M12-')).length} / 3
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid={`m12-mission-jump-${activeSpec.id}`}
            onClick={() => onJumpToSubExperiment(activeSpec.recommendedSubExp)}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border border-sky-700 bg-sky-50 px-2.5 text-xs font-bold text-sky-950 hover:bg-sky-100"
          >
            <span>前往{getSubExpLabel(activeSpec.recommendedSubExp)}</span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            data-testid="m12-mission-hint-btn"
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
        {M12_MISSIONS.map((mission) => {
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
              className={`flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border px-2 py-1 text-center text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                isSelected
                  ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                  : isPassed
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-950 hover:bg-emerald-100'
                    : 'border-slate-300 bg-slate-50 text-slate-900 hover:bg-slate-100'
              }`}
            >
              <span className="whitespace-nowrap">任務 {mission.order}</span>
              {isPassed ? (
                <CheckCircle2
                  className={`h-4 w-4 shrink-0 ${isSelected ? 'text-emerald-200' : 'text-emerald-700'}`}
                  aria-label="已通關"
                />
              ) : null}
            </button>
          );
        })}
      </div>

      {/* 當前選定任務操作與即時判分區 */}
      <div className="mt-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5">
        <p className="mb-0.5 text-xs font-extrabold text-teal-900">
          任務 {activeSpec.order}：{activeSpec.title}
        </p>
        <p className="text-[11px] leading-snug font-medium text-slate-800">
          {activeSpec.prompt}
        </p>

        {resolvedActiveId === 'M12-T1' ? (
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <StatusChip
              done={t1CountOk}
              label={`固定總質量採集 ${secObs?.fixedTotalMassTrialCount ?? 0} / 3 組`}
            />
            <StatusChip
              done={t1OriginOk}
              label="a-F 過原點正比直線 (R² ≥ 0.99)"
            />
            <button
              type="button"
              data-testid="m12-mission-check-M12-T1"
              onClick={handleEvaluate}
              className="ml-auto min-h-[44px] min-w-[44px] rounded-xl bg-teal-700 px-3.5 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
            >
              {isCurrentPassed ? '已通關（重驗）' : '送出驗證'}
            </button>
          </div>
        ) : null}

        {resolvedActiveId === 'M12-T2' ? (
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <StatusChip
              done={t2MassOk}
              label={`乘客質量 ${elevObs ? elevObs.massKg : 60} / 60 kg`}
            />
            <StatusChip done={t2RegimeOk} label="減重狀態 (a < 0)" />
            <StatusChip
              done={t2ReadingOk}
              label={`視重 48.0±0.5 kgw（目前 ${
                elevObs?.analysis.isValid
                  ? `${elevObs.analysis.apparentMassKgw.toFixed(1)} kgw`
                  : '—'
              }）`}
            />
            <button
              type="button"
              data-testid="m12-mission-check-M12-T2"
              onClick={handleEvaluate}
              className="ml-auto min-h-[44px] min-w-[44px] rounded-xl bg-teal-700 px-3.5 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
            >
              {isCurrentPassed ? '已通關（重驗）' : '送出驗證'}
            </button>
          </div>
        ) : null}

        {resolvedActiveId === 'M12-T3' ? (
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <StatusChip
              done={t3MassRatioOk}
              label={`質量比 1:3（目前 ${
                thirdObs
                  ? `${thirdObs.iceMassAKg}:${thirdObs.iceMassBKg}`
                  : '未設定'
              }）`}
            />
            <StatusChip done={t3ExecutedOk} label="已執行互推" />
            <StatusChip done={t3ForceAccelOk} label="受力 1:1 · 加速度 3:1" />
            <button
              type="button"
              data-testid="m12-mission-check-M12-T3"
              onClick={handleEvaluate}
              className="ml-auto min-h-[44px] min-w-[44px] rounded-xl bg-teal-700 px-3.5 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
            >
              {isCurrentPassed ? '已通關（重驗）' : '送出驗證'}
            </button>
          </div>
        ) : null}

        {showHint ? (
          <ul
            data-testid="m12-mission-hints"
            className="mt-1.5 list-disc space-y-0.5 rounded-lg border border-amber-200 bg-amber-50 px-5 py-1 text-xs text-amber-950"
          >
            {activeSpec.hints.map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ul>
        ) : null}

        {currentResult ? (
          <div
            data-testid="m12-mission-feedback"
            className={`mt-1.5 flex items-center gap-2 rounded-xl border px-2.5 py-1 text-xs font-semibold ${
              currentResult.passed
                ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                : 'border-rose-300 bg-rose-50 text-rose-950'
            }`}
          >
            {currentResult.passed ? (
              <CheckCircle2
                className="h-4 w-4 shrink-0 text-emerald-700"
                aria-hidden="true"
              />
            ) : (
              <XCircle
                className="h-4 w-4 shrink-0 text-rose-700"
                aria-hidden="true"
              />
            )}
            <span>{currentResult.feedback}</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}
