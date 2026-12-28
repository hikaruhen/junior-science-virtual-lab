import { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  HelpCircle,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type { MissionCheckResult } from '../../types/simulation';
import type { M11SubExperimentId } from './M11Module';
import {
  M11_MISSIONS,
  evaluateM11Mission,
  type M11MissionId,
  type M11MissionRuntimeState,
} from './m11Missions';

export interface M11MissionPanelProps {
  activeMissionId: string | null;
  completedMissionIds: readonly string[];
  missionState: M11MissionRuntimeState;
  resetCounter?: number;
  onSelectMission: (missionId: M11MissionId) => void;
  onUpdateMissionState: (patch: Partial<M11MissionRuntimeState>) => void;
  onMissionPassed: (missionId: M11MissionId) => void;
  onJumpToSubExperiment: (subExp: M11SubExperimentId) => void;
}

function getSubExpLabel(subExp: M11SubExperimentId): string {
  switch (subExp) {
    case 'sub1_position_displacement':
      return '子實驗 1';
    case 'sub2_ticker_tape':
      return '子實驗 2';
    case 'sub3_kinematics_plots':
      return '子實驗 3';
    case 'sub4_free_fall_drag':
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
  onUpdateMissionState,
  onMissionPassed,
  onJumpToSubExperiment,
}: M11MissionPanelProps) {
  const resolvedActiveId: M11MissionId =
    activeMissionId === 'M11-T1' ||
    activeMissionId === 'M11-T2' ||
    activeMissionId === 'M11-T3'
      ? activeMissionId
      : 'M11-T1';

  const activeSpec =
    M11_MISSIONS.find((m) => m.id === resolvedActiveId) ?? M11_MISSIONS[0];

  const [resultsByMission, setResultsByMission] = useState<
    Partial<Record<M11MissionId, MissionCheckResult>>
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
    const res = evaluateM11Mission(resolvedActiveId, missionState);
    setResultsByMission((prev) => ({ ...prev, [resolvedActiveId]: res }));
    if (res.passed) {
      onMissionPassed(resolvedActiveId);
    }
  };

  const posObs = missionState.positionObs;
  const t1TurnOk = Boolean(posObs?.hasTurnedBack);
  const t1PathOk = Boolean(posObs && Math.abs(posObs.pathLengthM - 16) <= 0.15);
  const t1DispOk = Boolean(
    posObs && Math.abs(posObs.netDisplacementM - -4) <= 0.15,
  );

  const tickerObs = missionState.tickerObs;
  const t2AccelTapeOk = Boolean(
    tickerObs?.isValidTape &&
      tickerObs.theoreticalAccelerationMps2 !== null &&
      Math.abs(tickerObs.theoreticalAccelerationMps2) > 0.1,
  );
  const t2AnalyzedOk = Boolean(
    tickerObs &&
      (tickerObs.measuredStripCount >= 3 || tickerObs.isCutHistogramVisible),
  );

  const plotsObs = missionState.plotsObs;
  const t3SignOk = Boolean(
    plotsObs && plotsObs.initialVelocityMps > 0 && plotsObs.accelerationMps2 < 0,
  );
  const t3TurnOk = Boolean(
    t3SignOk &&
      plotsObs?.turnBackTimeS !== null &&
      plotsObs?.turnBackTimeS !== undefined &&
      Math.abs(plotsObs.turnBackTimeS - 4.0) <= 0.05,
  );
  const t3VisualOk = Boolean(
    plotsObs && (plotsObs.showTangentSlopes || plotsObs.showIntegralAreas),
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
          <span>M11 過關任務挑戰</span>
          <span
            data-testid="m11-mission-progress-badge"
            className="rounded-full border border-teal-300 bg-teal-50 px-2 py-0.5 font-mono text-[11px] font-bold text-teal-900"
          >
            已通關 {completedMissionIds.filter((id) => id.startsWith('M11-')).length} / 3
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid={`m11-mission-jump-${activeSpec.id}`}
            onClick={() => onJumpToSubExperiment(activeSpec.recommendedSubExp)}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border border-sky-700 bg-sky-50 px-2.5 text-xs font-bold text-sky-950 hover:bg-sky-100"
          >
            <span>前往{getSubExpLabel(activeSpec.recommendedSubExp)}</span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            data-testid="m11-mission-hint-btn"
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
        {M11_MISSIONS.map((mission) => {
          const isSelected = mission.id === resolvedActiveId;
          const isPassed = completedMissionIds.includes(mission.id);
          return (
            <button
              key={mission.id}
              type="button"
              data-testid={`mission-card-${mission.id}`}
              title={mission.title}
              aria-pressed={isSelected}
              onClick={() => {
                onSelectMission(mission.id);
                setShowHint(false);
              }}
              className={`flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border px-2 py-1 text-xs font-bold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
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
        <p className="text-[11px] leading-snug font-medium text-slate-800">
          {activeSpec.prompt}
        </p>

        {resolvedActiveId === 'M11-T1' ? (
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <StatusChip done={t1TurnOk} label="完成方向折返" />
            <StatusChip
              done={t1PathOk}
              label={`路徑長 16.0 m（目前 ${posObs ? posObs.pathLengthM.toFixed(1) : '0.0'} m）`}
            />
            <StatusChip
              done={t1DispOk}
              label={`淨位移 -4.0 m（目前 ${posObs ? posObs.netDisplacementM.toFixed(1) : '0.0'} m）`}
            />
            <button
              type="button"
              data-testid="m11-mission-check-M11-T1"
              onClick={handleEvaluate}
              className="ml-auto min-h-[44px] min-w-[44px] rounded-xl bg-teal-700 px-3.5 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
            >
              {isCurrentPassed ? '已通關（重驗）' : '送出驗證'}
            </button>
          </div>
        ) : null}

        {resolvedActiveId === 'M11-T2' ? (
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <StatusChip done={t2AccelTapeOk} label="等加速紙帶 (a ≠ 0)" />
            <StatusChip
              done={t2AnalyzedOk}
              label={`量測 ${tickerObs?.measuredStripCount ?? 0} 段或已剪段直方圖`}
            />
            <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
              <span>推算加速度 a</span>
              <input
                type="text"
                inputMode="decimal"
                data-testid="m11-t2-accel-input"
                placeholder="例 1.44"
                value={missionState.t2AccelerationInput}
                onChange={(e) =>
                  onUpdateMissionState({ t2AccelerationInput: e.target.value })
                }
                className="min-h-[44px] w-24 rounded-lg border border-slate-300 bg-white px-2 font-mono text-xs font-bold text-slate-900"
              />
              <span className="font-mono text-[11px] text-slate-600">m/s²</span>
            </label>
            <button
              type="button"
              data-testid="m11-mission-check-M11-T2"
              onClick={handleEvaluate}
              className="ml-auto min-h-[44px] min-w-[44px] rounded-xl bg-teal-700 px-3.5 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
            >
              {isCurrentPassed ? '已通關（重驗）' : '送出驗證'}
            </button>
          </div>
        ) : null}

        {resolvedActiveId === 'M11-T3' ? (
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <StatusChip done={t3SignOk} label="v₀ > 0 且 a < 0" />
            <StatusChip
              done={t3TurnOk}
              label={`t = 4.0 s 折返（目前 ${
                plotsObs?.turnBackTimeS !== null &&
                plotsObs?.turnBackTimeS !== undefined
                  ? `${plotsObs.turnBackTimeS.toFixed(2)} s`
                  : '—'
              }）`}
            />
            <StatusChip done={t3VisualOk} label="開啟切線斜率或圖下面積" />
            <button
              type="button"
              data-testid="m11-mission-check-M11-T3"
              onClick={handleEvaluate}
              className="ml-auto min-h-[44px] min-w-[44px] rounded-xl bg-teal-700 px-3.5 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
            >
              {isCurrentPassed ? '已通關（重驗）' : '送出驗證'}
            </button>
          </div>
        ) : null}

        {showHint ? (
          <ul
            data-testid="m11-mission-hints"
            className="mt-1.5 list-disc space-y-0.5 rounded-lg border border-amber-200 bg-amber-50 px-5 py-1 text-xs text-amber-950"
          >
            {activeSpec.hints.map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ul>
        ) : null}

        {currentResult ? (
          <div
            data-testid="m11-mission-feedback"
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
