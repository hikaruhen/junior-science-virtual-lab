import { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  HelpCircle,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type { MissionCheckResult } from '../../types/simulation';
import { getM01MaterialById, type M01MaterialId } from './m01Engine';
import type { M01SubExperimentId } from './M01Module';
import {
  M01_MISSIONS,
  evaluateM01Mission,
  type M01MissionId,
  type M01MissionRuntimeState,
} from './m01Missions';

export interface MissionPanelProps {
  activeMissionId: string | null;
  completedMissionIds: readonly string[];
  missionState: M01MissionRuntimeState;
  resetCounter?: number;
  onSelectMission: (missionId: M01MissionId) => void;
  onUpdateMissionState: (patch: Partial<M01MissionRuntimeState>) => void;
  onMissionPassed: (missionId: M01MissionId) => void;
  onJumpToSubExperiment: (subExp: M01SubExperimentId) => void;
}

const KNOWN_MATERIAL_CHOICES: readonly M01MaterialId[] = [
  'iron',
  'aluminum',
  'copper',
  'wood',
  'styrofoam',
] as const;

export function MissionPanel({
  activeMissionId,
  completedMissionIds,
  missionState,
  resetCounter = 0,
  onSelectMission,
  onUpdateMissionState,
  onMissionPassed,
  onJumpToSubExperiment,
}: MissionPanelProps) {
  const resolvedActiveId: M01MissionId =
    activeMissionId === 'M01-T1' ||
    activeMissionId === 'M01-T2' ||
    activeMissionId === 'M01-T3'
      ? activeMissionId
      : 'M01-T1';

  const activeSpec =
    M01_MISSIONS.find((m) => m.id === resolvedActiveId) ?? M01_MISSIONS[0];

  const [resultsByMission, setResultsByMission] = useState<
    Partial<Record<M01MissionId, MissionCheckResult>>
  >({});
  const [showHint, setShowHint] = useState<boolean>(false);
  const lastResetRef = useRef(resetCounter);

  useEffect(() => {
    if (resetCounter !== lastResetRef.current) {
      lastResetRef.current = resetCounter;
      setResultsByMission({});
      setShowHint(false);
    }
  }, [resetCounter]);

  const currentResult = resultsByMission[resolvedActiveId] ?? null;
  const isCurrentPassed = completedMissionIds.includes(resolvedActiveId);

  const handleEvaluate = () => {
    const res = evaluateM01Mission(resolvedActiveId, missionState);
    setResultsByMission((prev) => ({ ...prev, [resolvedActiveId]: res }));
    if (res.passed) {
      onMissionPassed(resolvedActiveId);
    }
  };

  return (
    <div
      data-testid="mission-panel"
      className="rounded-2xl border border-teal-300 bg-white p-2.5 shadow-sm lg:max-h-[228px] lg:overflow-y-auto"
    >
      {/* 頂部：標題、通關進度與跳轉/提示 */}
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
          <Sparkles className="h-4 w-4 text-teal-700" aria-hidden="true" />
          <span>M01 過關任務挑戰</span>
          <span
            data-testid="m01-mission-progress-badge"
            className="rounded-full border border-teal-300 bg-teal-50 px-2 py-0.5 font-mono text-[11px] font-bold text-teal-900"
          >
            已通關 {completedMissionIds.filter((id) => id.startsWith('M01-')).length} / 3
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid={`m01-mission-jump-${activeSpec.id}`}
            onClick={() => onJumpToSubExperiment(activeSpec.recommendedSubExp)}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border border-sky-700 bg-sky-50 px-2.5 text-xs font-bold text-sky-950 hover:bg-sky-100"
          >
            <span>
              前往{activeSpec.recommendedSubExp === 'sub1_scale_reading' ? '子實驗 1' : '子實驗 3'}
            </span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            data-testid="m01-mission-hint-btn"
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
        {M01_MISSIONS.map((mission) => {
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
              className={`flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-xl border px-2 py-1 text-center text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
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

      {/* 當前選定任務操作與判分區 */}
      <div className="mt-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2">
        <div className="mb-1 text-xs font-bold text-teal-950">
          任務 {activeSpec.order}：{activeSpec.title}
        </div>
        <p className="text-xs leading-snug font-medium text-slate-800">
          {activeSpec.prompt}
        </p>

        {resolvedActiveId === 'M01-T1' ? (
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span
                data-testid="m01-t1-ruler-status"
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-bold ${
                  missionState.rulerVerified
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                    : 'border-slate-300 bg-white text-slate-700'
                }`}
              >
                {missionState.rulerVerified ? '✓' : '○'} 1A 直尺已驗證
              </span>
              <span
                data-testid="m01-t1-cylinder-status"
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-bold ${
                  missionState.cylinderVerified
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                    : 'border-slate-300 bg-white text-slate-700'
                }`}
              >
                {missionState.cylinderVerified ? '✓' : '○'} 1B 量筒平視已驗證
              </span>
            </div>

            <button
              type="button"
              data-testid="m01-mission-check-M01-T1"
              onClick={handleEvaluate}
              className="min-h-[44px] min-w-[44px] rounded-xl bg-teal-700 px-3.5 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
            >
              {isCurrentPassed ? '已通關（重驗）' : '驗證過關'}
            </button>
          </div>
        ) : null}

        {resolvedActiveId === 'M01-T2' ? (
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700">
              <span>樣本</span>
              <select
                data-testid="m01-t2-target-select"
                value={missionState.t2TargetUnknownId}
                onChange={(e) =>
                  onUpdateMissionState({
                    t2TargetUnknownId: e.target.value as 'unknown_a' | 'unknown_b',
                  })
                }
                className="min-h-[44px] min-w-[112px] rounded-lg border border-slate-300 bg-white px-2 text-xs font-bold text-slate-900"
              >
                <option value="unknown_a">未知金屬 A</option>
                <option value="unknown_b">未知金屬 B</option>
              </select>
            </label>

            <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700">
              <span>密度</span>
              <input
                type="text"
                inputMode="decimal"
                data-testid="m01-t2-density-input"
                placeholder="g/cm³"
                value={missionState.t2DensityInput}
                onChange={(e) => onUpdateMissionState({ t2DensityInput: e.target.value })}
                className="min-h-[44px] w-24 rounded-lg border border-slate-300 bg-white px-2 font-mono text-xs font-bold text-slate-900"
              />
            </label>

            <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700">
              <span>材質</span>
              <select
                data-testid="m01-t2-material-select"
                value={missionState.t2GuessedMaterialId}
                onChange={(e) =>
                  onUpdateMissionState({ t2GuessedMaterialId: e.target.value })
                }
                className="min-h-[44px] min-w-[120px] rounded-lg border border-slate-300 bg-white px-2 text-xs font-bold text-slate-900"
              >
                <option value="">選擇材質</option>
                {KNOWN_MATERIAL_CHOICES.map((id) => {
                  const mat = getM01MaterialById(id);
                  return (
                    <option key={id} value={id}>
                      {mat.name} ({mat.densityGCm3.toFixed(2)})
                    </option>
                  );
                })}
              </select>
            </label>

            <button
              type="button"
              data-testid="m01-mission-check-M01-T2"
              onClick={handleEvaluate}
              className="ml-auto min-h-[44px] min-w-[44px] rounded-xl bg-teal-700 px-3.5 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
            >
              送出判分
            </button>
          </div>
        ) : null}

        {resolvedActiveId === 'M01-T3' ? (
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700">
              <span>體積 (cm³)</span>
              <input
                type="text"
                inputMode="decimal"
                data-testid="m01-t3-volume-input"
                placeholder="例 25.0"
                value={missionState.t3VolumeInput}
                onChange={(e) => onUpdateMissionState({ t3VolumeInput: e.target.value })}
                className="min-h-[44px] w-24 rounded-lg border border-slate-300 bg-white px-2 font-mono text-xs font-bold text-slate-900"
              />
            </label>

            <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700">
              <span>密度 (g/cm³)</span>
              <input
                type="text"
                inputMode="decimal"
                data-testid="m01-t3-density-input"
                placeholder="例 0.60"
                value={missionState.t3DensityInput}
                onChange={(e) => onUpdateMissionState({ t3DensityInput: e.target.value })}
                className="min-h-[44px] w-24 rounded-lg border border-slate-300 bg-white px-2 font-mono text-xs font-bold text-slate-900"
              />
            </label>

            <button
              type="button"
              data-testid="m01-mission-check-M01-T3"
              onClick={handleEvaluate}
              className="ml-auto min-h-[44px] min-w-[44px] rounded-xl bg-teal-700 px-3.5 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
            >
              送出判分
            </button>
          </div>
        ) : null}

        {showHint ? (
          <ul
            data-testid="m01-mission-hints"
            className="mt-1.5 list-disc space-y-0.5 rounded-lg border border-amber-200 bg-amber-50 px-5 py-1 text-xs text-amber-950"
          >
            {activeSpec.hints.map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ul>
        ) : null}

        {currentResult ? (
          <div
            data-testid="m01-mission-feedback"
            className={`mt-1.5 flex items-center gap-2 rounded-xl border px-2.5 py-1.5 text-xs font-semibold ${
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
            <span>
              {currentResult.feedback}
              {!currentResult.passed && currentResult.hint ? `（${currentResult.hint}）` : ''}
            </span>
          </div>
        ) : null}
      </div>
    </div>
  );
}
