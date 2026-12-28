import { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  HelpCircle,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type { MissionCheckResult } from '../../types/simulation';
import type { M08SubExperimentId } from './M08Module';
import { UNKNOWN_BEAKER_SPECS } from './m08Engine';
import {
  M08_MISSIONS,
  evaluateM08Mission,
  type M08EquilibriumShiftChoice,
  type M08MissionId,
  type M08MissionRuntimeState,
  type M08RateTrendChoice,
} from './m08Missions';

export interface M08MissionPanelProps {
  activeMissionId: string | null;
  completedMissionIds: readonly string[];
  missionState: M08MissionRuntimeState;
  resetCounter?: number;
  onSelectMission: (missionId: M08MissionId) => void;
  onUpdateMissionState: (patch: Partial<M08MissionRuntimeState>) => void;
  onMissionPassed: (missionId: M08MissionId) => void;
  onJumpToSubExperiment: (subExp: M08SubExperimentId) => void;
}

function getSubExpLabel(subExp: M08SubExperimentId): string {
  switch (subExp) {
    case 'sub1_electrolyte':
      return '子實驗 1';
    case 'sub2_reaction_rate':
      return '子實驗 2';
    case 'sub3_equilibrium':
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

const RATE_TREND_OPTIONS: readonly {
  id: M08RateTrendChoice;
  label: string;
}[] = [
  { id: 'higher_temp_faster', label: '溫度越高，速率越快' },
  { id: 'higher_temp_slower', label: '溫度越高，速率越慢' },
  { id: 'no_effect', label: '溫度無影響' },
] as const;

const EQUILIBRIUM_SHIFT_OPTIONS: readonly {
  id: M08EquilibriumShiftChoice;
  label: string;
}[] = [
  { id: 'forward', label: '向右移動' },
  { id: 'reverse', label: '向左移動' },
  { id: 'balanced', label: '不移動' },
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
}: M08MissionPanelProps) {
  const resolvedActiveId: M08MissionId =
    activeMissionId === 'M08-T1' ||
    activeMissionId === 'M08-T2' ||
    activeMissionId === 'M08-T3'
      ? activeMissionId
      : 'M08-T1';

  const activeSpec =
    M08_MISSIONS.find((m) => m.id === resolvedActiveId) ?? M08_MISSIONS[0];

  const [resultsByMission, setResultsByMission] = useState<
    Partial<Record<M08MissionId, MissionCheckResult>>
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
    const res = evaluateM08Mission(resolvedActiveId, missionState);
    setResultsByMission((prev) => ({ ...prev, [resolvedActiveId]: res }));
    if (res.passed) {
      onMissionPassed(resolvedActiveId);
    }
  };

  const t1CorrectCount = UNKNOWN_BEAKER_SPECS.filter(
    (u) => missionState.t1UnknownAssignments[u.id] === u.expectedCategory,
  ).length;
  const t2DistinctTempCount = new Set(
    missionState.t2Trials.map((tr) => Math.round(tr.temperatureC)),
  ).size;
  const t3OrangeReady =
    missionState.t3SystemId === 'chromate_dichromate' &&
    missionState.t3AcidBaseShift > 0 &&
    missionState.t3ColorNameZh === '橘紅色' &&
    missionState.t3ShiftDirection === 'forward';

  return (
    <div
      data-testid="mission-panel"
      className="rounded-2xl border border-teal-300 bg-white px-2 py-1.5 shadow-sm lg:max-h-[215px] lg:overflow-y-auto"
    >
      {/* 頂部：標題、通關進度與跳轉／提示按鈕 */}
      <div className="mb-1 flex flex-wrap items-center justify-between gap-1">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
          <Sparkles className="h-4 w-4 text-teal-700" aria-hidden="true" />
          <span>M08 過關任務挑戰</span>
          <span
            data-testid="m08-mission-progress-badge"
            className="rounded-full border border-teal-300 bg-teal-50 px-2 py-0.5 font-mono text-[11px] font-bold text-teal-900"
          >
            已通關 {completedMissionIds.filter((id) => id.startsWith('M08-')).length} / 3
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid={`m08-mission-jump-${activeSpec.id}`}
            onClick={() => onJumpToSubExperiment(activeSpec.recommendedSubExp)}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border border-sky-700 bg-sky-50 px-2.5 text-xs font-bold text-sky-950 hover:bg-sky-100"
          >
            <span>前往{getSubExpLabel(activeSpec.recommendedSubExp)}</span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            data-testid="m08-mission-hint-btn"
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
        {M08_MISSIONS.map((mission) => {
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

        {resolvedActiveId === 'M08-T1' ? (
          <div className="mt-1 flex flex-wrap items-center gap-1">
            <StatusChip
              done={missionState.t1TestedUnknownIds.length >= 5}
              label={`導電測試 ${missionState.t1TestedUnknownIds.length}/5`}
            />
            <StatusChip
              done={missionState.t1LitmusTestedIds.length >= 5}
              label={`石蕊試紙 ${missionState.t1LitmusTestedIds.length}/5`}
            />
            <StatusChip
              done={t1CorrectCount >= 5}
              label={`分類正確 ${t1CorrectCount}/5`}
            />
            <button
              type="button"
              data-testid="m08-mission-check-M08-T1"
              onClick={handleEvaluate}
              className="ml-auto min-h-[44px] min-w-[44px] rounded-xl bg-teal-700 px-3.5 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
            >
              {isCurrentPassed ? '已通關（重驗）' : '送出驗證'}
            </button>
          </div>
        ) : null}

        {resolvedActiveId === 'M08-T2' ? (
          <div className="mt-1 flex flex-wrap items-center gap-1">
            <StatusChip
              done={t2DistinctTempCount >= 3}
              label={`不同溫度採點 ${t2DistinctTempCount}/3`}
            />
            <span className="text-[11px] font-bold text-slate-800">
              1/t 圖結論：
            </span>
            {RATE_TREND_OPTIONS.map((opt) => {
              const selected = missionState.t2RateTrendChoice === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`m08-t2-choice-${opt.id}`}
                  aria-pressed={selected}
                  onClick={() =>
                    onUpdateMissionState({ t2RateTrendChoice: opt.id })
                  }
                  className={`min-h-[44px] min-w-[44px] rounded-lg border px-2.5 text-xs font-bold ${
                    selected
                      ? 'border-indigo-700 bg-indigo-700 text-white'
                      : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
            <button
              type="button"
              data-testid="m08-mission-check-M08-T2"
              onClick={handleEvaluate}
              className="ml-auto min-h-[44px] min-w-[44px] rounded-xl bg-teal-700 px-3.5 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
            >
              {isCurrentPassed ? '已通關（重驗）' : '送出驗證'}
            </button>
          </div>
        ) : null}

        {resolvedActiveId === 'M08-T3' ? (
          <div className="mt-1 flex flex-wrap items-center gap-1">
            <StatusChip
              done={t3OrangeReady}
              label={`鉻酸鹽呈橘紅色（目前：${missionState.t3ColorNameZh}）`}
            />
            <span className="text-[11px] font-bold text-slate-800">
              平衡移動方向：
            </span>
            {EQUILIBRIUM_SHIFT_OPTIONS.map((opt) => {
              const selected = missionState.t3ShiftChoice === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`m08-t3-choice-${opt.id}`}
                  aria-pressed={selected}
                  onClick={() =>
                    onUpdateMissionState({ t3ShiftChoice: opt.id })
                  }
                  className={`min-h-[44px] min-w-[44px] rounded-lg border px-2.5 text-xs font-bold ${
                    selected
                      ? 'border-indigo-700 bg-indigo-700 text-white'
                      : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
            <button
              type="button"
              data-testid="m08-mission-check-M08-T3"
              onClick={handleEvaluate}
              className="ml-auto min-h-[44px] min-w-[44px] rounded-xl bg-teal-700 px-3.5 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
            >
              {isCurrentPassed ? '已通關（重驗）' : '送出驗證'}
            </button>
          </div>
        ) : null}

        {showHint ? (
          <ul
            data-testid="m08-mission-hints"
            className="mt-1.5 list-disc space-y-0.5 rounded-lg border border-amber-200 bg-amber-50 px-5 py-1 text-xs text-amber-950"
          >
            {activeSpec.hints.map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ul>
        ) : null}

        {currentResult ? (
          <div
            data-testid="m08-mission-feedback"
            className={`mt-1 flex items-center gap-2 rounded-lg border px-2.5 py-1 text-xs font-semibold ${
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
