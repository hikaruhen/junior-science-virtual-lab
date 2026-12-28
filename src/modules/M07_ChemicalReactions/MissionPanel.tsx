import { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  HelpCircle,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type { MissionCheckResult } from '../../types/simulation';
import type { M07SubExperimentId } from './M07Module';
import {
  M07_MISSIONS,
  evaluateM07Mission,
  isM07T3MetalsBurned,
  isM07T3OrderCorrect,
  isM07T3RedoxObserved,
  type M07MissionId,
  type M07MissionRuntimeState,
} from './m07Missions';

export interface M07MissionPanelProps {
  activeMissionId: string | null;
  completedMissionIds: readonly string[];
  missionState: M07MissionRuntimeState;
  resetCounter?: number;
  onSelectMission: (missionId: M07MissionId) => void;
  onMissionPassed: (missionId: M07MissionId) => void;
  onJumpToSubExperiment: (subExp: M07SubExperimentId) => void;
}

function getSubExpLabel(subExp: M07SubExperimentId): string {
  switch (subExp) {
    case 'sub1_mass':
      return '子實驗 1';
    case 'sub2_balance':
      return '子實驗 2';
    case 'sub3_redox':
      return '子實驗 3';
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
}: M07MissionPanelProps) {
  const resolvedActiveId: M07MissionId =
    activeMissionId === 'M07-T1' ||
    activeMissionId === 'M07-T2' ||
    activeMissionId === 'M07-T3'
      ? activeMissionId
      : 'M07-T1';

  const activeSpec =
    M07_MISSIONS.find((m) => m.id === resolvedActiveId) ?? M07_MISSIONS[0];

  const [resultsByMission, setResultsByMission] = useState<
    Partial<Record<M07MissionId, MissionCheckResult>>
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
    const res = evaluateM07Mission(resolvedActiveId, missionState);
    setResultsByMission((prev) => ({ ...prev, [resolvedActiveId]: res }));
    if (res.passed) {
      onMissionPassed(resolvedActiveId);
    }
  };

  const t1BeforeReady = missionState.t1BeforeClosedGasMassG !== null;
  const t1AfterReady = missionState.t1AfterClosedGasMassG !== null;
  const t1EqualReady =
    t1BeforeReady &&
    t1AfterReady &&
    Math.abs(
      missionState.t1BeforeClosedGasMassG! - missionState.t1AfterClosedGasMassG!,
    ) < 0.001;

  const t3BurnedCount = (['Mg', 'Zn', 'Cu'] as const).filter((s) =>
    missionState.t3BurnedSamples.includes(s),
  ).length;

  return (
    <div
      data-testid="mission-panel"
      className="rounded-2xl border border-teal-300 bg-white px-2 py-1.5 shadow-sm lg:max-h-[215px] lg:overflow-y-auto"
    >
      {/* 頂部：標題、通關進度與跳轉／提示按鈕 */}
      <div className="mb-1 flex flex-wrap items-center justify-between gap-1">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
          <Sparkles className="h-4 w-4 text-teal-700" aria-hidden="true" />
          <span>M07 過關任務挑戰</span>
          <span
            data-testid="m07-mission-progress-badge"
            className="rounded-full border border-teal-300 bg-teal-50 px-2 py-0.5 font-mono text-[11px] font-bold text-teal-900"
          >
            已通關 {completedMissionIds.filter((id) => id.startsWith('M07-')).length} / 3
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid={`m07-mission-jump-${activeSpec.id}`}
            onClick={() => onJumpToSubExperiment(activeSpec.recommendedSubExp)}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border border-sky-700 bg-sky-50 px-2.5 text-xs font-bold text-sky-950 hover:bg-sky-100"
          >
            <span>前往{getSubExpLabel(activeSpec.recommendedSubExp)}</span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            data-testid="m07-mission-hint-btn"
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
        {M07_MISSIONS.map((mission) => {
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
              className={`flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-xl border px-2 py-1 text-center text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                isSelected
                  ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                  : isPassed
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-950 hover:bg-emerald-100'
                    : 'border-slate-300 bg-slate-50 text-slate-900 hover:bg-slate-100'
              }`}
            >
              <span>任務 {mission.order}</span>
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
      <div className="mt-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2">
        <div className="mb-1 text-xs font-bold text-slate-900">
          任務 {activeSpec.order}：{activeSpec.title}
        </div>
        <p className="text-[11px] leading-tight font-medium text-slate-800">
          {activeSpec.prompt}
        </p>

        {resolvedActiveId === 'M07-T1' ? (
          <div className="mt-1 flex flex-wrap items-center gap-1">
            <StatusChip
              done={t1BeforeReady}
              label={
                t1BeforeReady
                  ? `密閉反應前 ${missionState.t1BeforeClosedGasMassG!.toFixed(2)} g`
                  : '待記錄密閉反應前 (0%)'
              }
            />
            <StatusChip
              done={t1AfterReady}
              label={
                t1AfterReady
                  ? `密閉反應後 ${missionState.t1AfterClosedGasMassG!.toFixed(2)} g`
                  : '待記錄密閉反應後 (100%)'
              }
            />
            <StatusChip done={t1EqualReady} label="質量前後相等" />
            <button
              type="button"
              data-testid="m07-mission-check-M07-T1"
              onClick={handleEvaluate}
              className="ml-auto min-h-[44px] min-w-[44px] rounded-xl bg-teal-700 px-3.5 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
            >
              {isCurrentPassed ? '已通關（重驗）' : '送出驗證'}
            </button>
          </div>
        ) : null}

        {resolvedActiveId === 'M07-T2' ? (
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <StatusChip
              done={missionState.t2BalancedEquationNames.length >= 2}
              label={`已平衡最簡反應式 (${missionState.t2BalancedEquationNames.length}/2)`}
            />
            {missionState.t2BalancedEquationNames.length > 0 ? (
              <span className="text-[11px] font-semibold text-teal-900">
                已完成：{missionState.t2BalancedEquationNames.join('、')}
              </span>
            ) : null}
            <button
              type="button"
              data-testid="m07-mission-check-M07-T2"
              onClick={handleEvaluate}
              className="ml-auto min-h-[44px] min-w-[44px] rounded-xl bg-teal-700 px-3.5 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
            >
              {isCurrentPassed ? '已通關（重驗）' : '送出驗證'}
            </button>
          </div>
        ) : null}

        {resolvedActiveId === 'M07-T3' ? (
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <StatusChip
              done={isM07T3MetalsBurned(missionState.t3BurnedSamples)}
              label={`燃燒比較 Mg/Zn/Cu (${t3BurnedCount}/3)`}
            />
            <StatusChip
              done={isM07T3RedoxObserved(missionState.t3RedoxDemosObserved)}
              label="Mg+CO₂ 與 C+CuO 演示"
            />
            <StatusChip
              done={isM07T3OrderCorrect(missionState.t3ActivityOrder)}
              label="排序 Mg > C > Zn > Cu"
            />
            <button
              type="button"
              data-testid="m07-mission-check-M07-T3"
              onClick={handleEvaluate}
              className="ml-auto min-h-[44px] min-w-[44px] rounded-xl bg-teal-700 px-3.5 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
            >
              {isCurrentPassed ? '已通關（重驗）' : '送出驗證'}
            </button>
          </div>
        ) : null}

        {showHint ? (
          <ul
            data-testid="m07-mission-hints"
            className="mt-1.5 list-disc space-y-0.5 rounded-lg border border-amber-200 bg-amber-50 px-5 py-1 text-xs text-amber-950"
          >
            {activeSpec.hints.map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ul>
        ) : null}

        {currentResult ? (
          <div
            data-testid="m07-mission-feedback"
            className={`mt-1 flex items-center gap-2 rounded-xl border px-2.5 py-1 text-xs font-semibold ${
              currentResult.passed
                ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                : 'border-rose-300 bg-rose-50 text-rose-950'
            }`}
          >
            {currentResult.passed ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
            ) : (
              <XCircle className="h-4 w-4 shrink-0 text-rose-700" aria-hidden="true" />
            )}
            <span>{currentResult.feedback}</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}
