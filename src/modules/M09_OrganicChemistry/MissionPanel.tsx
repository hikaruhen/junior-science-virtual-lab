import { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  HelpCircle,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type { MissionCheckResult } from '../../types/simulation';
import type { M09SubExperimentId } from './M09Module';
import {
  M09_MISSIONS,
  evaluateM09Mission,
  type M09MissionId,
  type M09MissionRuntimeState,
  type M09PolymerDistinctionChoice,
} from './m09Missions';

export interface M09MissionPanelProps {
  activeMissionId: string | null;
  completedMissionIds: readonly string[];
  missionState: M09MissionRuntimeState;
  resetCounter?: number;
  onSelectMission: (missionId: M09MissionId) => void;
  onUpdateMissionState: (patch: Partial<M09MissionRuntimeState>) => void;
  onMissionPassed: (missionId: M09MissionId) => void;
  onJumpToSubExperiment: (subExp: M09SubExperimentId) => void;
}

function getSubExpLabel(subExp: M09SubExperimentId): string {
  switch (subExp) {
    case 'sub1_dry_distillation':
      return '子實驗 1';
    case 'sub2_ester_polymers':
      return '子實驗 2';
    case 'sub3_soap_detergent':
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

const POLYMER_CHOICE_OPTIONS: readonly {
  id: M09PolymerDistinctionChoice;
  label: string;
}[] = [
  { id: 'chain_thermoplastic', label: '鏈狀熱塑性' },
  { id: 'network_thermosetting', label: '網狀熱固性' },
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
}: M09MissionPanelProps) {
  const resolvedActiveId: M09MissionId =
    activeMissionId === 'M09-T1' ||
    activeMissionId === 'M09-T2' ||
    activeMissionId === 'M09-T3'
      ? activeMissionId
      : 'M09-T1';

  const activeSpec =
    M09_MISSIONS.find((m) => m.id === resolvedActiveId) ?? M09_MISSIONS[0];

  const [resultsByMission, setResultsByMission] = useState<
    Partial<Record<M09MissionId, MissionCheckResult>>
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
    const res = evaluateM09Mission(resolvedActiveId, missionState);
    setResultsByMission((prev) => ({ ...prev, [resolvedActiveId]: res }));
    if (res.passed) {
      onMissionPassed(resolvedActiveId);
    }
  };

  return (
    <div
      data-testid="mission-panel"
      className="rounded-2xl border border-teal-300 bg-white px-2 py-1.5 shadow-sm lg:max-h-[215px] lg:overflow-y-auto"
    >
      {/* 頂部：標題、通關進度與跳轉／提示按鈕 */}
      <div className="mb-1 flex flex-wrap items-center justify-between gap-1">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
          <Sparkles className="h-4 w-4 text-teal-700" aria-hidden="true" />
          <span>M09 過關任務挑戰</span>
          <span
            data-testid="m09-mission-progress-badge"
            className="rounded-full border border-teal-300 bg-teal-50 px-2 py-0.5 font-mono text-[11px] font-bold text-teal-900"
          >
            已通關 {completedMissionIds.filter((id) => id.startsWith('M09-')).length} / 3
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid={`m09-mission-jump-${activeSpec.id}`}
            onClick={() => onJumpToSubExperiment(activeSpec.recommendedSubExp)}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border border-sky-700 bg-sky-50 px-2.5 text-xs font-bold text-sky-950 hover:bg-sky-100"
          >
            <span>前往{getSubExpLabel(activeSpec.recommendedSubExp)}</span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            data-testid="m09-mission-hint-btn"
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
        {M09_MISSIONS.map((mission) => {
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

        {resolvedActiveId === 'M09-T1' ? (
          <div className="mt-1 flex flex-wrap items-center gap-1">
            <StatusChip
              done={missionState.t1LitmusVerifiedOnOrganic}
              label="石蕊試紙變紅實測"
            />
            <StatusChip
              done={missionState.t1CorrectUnknownIds.includes('unknown_a')}
              label="粉末 A 鑑別"
            />
            <StatusChip
              done={missionState.t1CorrectUnknownIds.includes('unknown_b')}
              label="粉末 B 鑑別"
            />
            <StatusChip
              done={missionState.t1CorrectUnknownIds.includes('unknown_c')}
              label="粉末 C 鑑別"
            />
            <button
              type="button"
              data-testid="m09-mission-check-M09-T1"
              onClick={handleEvaluate}
              className="ml-auto min-h-[44px] min-w-[44px] rounded-xl bg-teal-700 px-3.5 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
            >
              {isCurrentPassed ? '已通關（重驗）' : '送出驗證'}
            </button>
          </div>
        ) : null}

        {resolvedActiveId === 'M09-T2' ? (
          <div className="mt-1 flex flex-wrap items-center gap-1">
            <StatusChip
              done={missionState.t2BananaEsterSynthesized}
              label="合成乙酸戊酯（香蕉香）"
            />
            <StatusChip
              done={missionState.t2ChainPolymerHeated}
              label="加熱鏈狀熱塑性"
            />
            <StatusChip
              done={missionState.t2NetworkPolymerHeated}
              label="加熱網狀熱固性"
            />
            <span className="text-[11px] font-bold text-slate-800">
              受熱軟化可重塑：
            </span>
            {POLYMER_CHOICE_OPTIONS.map((opt) => {
              const selected = missionState.t2PolymerSofteningChoice === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`m09-t2-choice-${opt.id}`}
                  aria-pressed={selected}
                  onClick={() =>
                    onUpdateMissionState({ t2PolymerSofteningChoice: opt.id })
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
              data-testid="m09-mission-check-M09-T2"
              onClick={handleEvaluate}
              className="ml-auto min-h-[44px] min-w-[44px] rounded-xl bg-teal-700 px-3.5 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
            >
              {isCurrentPassed ? '已通關（重驗）' : '送出驗證'}
            </button>
          </div>
        ) : null}

        {resolvedActiveId === 'M09-T3' ? (
          <div className="mt-1 flex flex-wrap items-center gap-1">
            <StatusChip
              done={missionState.t3SaponificationDone}
              label="加熱皂化完成"
            />
            <StatusChip
              done={missionState.t3SaltingOutDone}
              label="飽和食鹽水鹽析上浮"
            />
            <StatusChip
              done={missionState.t3MicelleCleanDone}
              label={`微胞去污 ≥ 90%（最高 ${missionState.t3BestCleanPct}%）`}
            />
            <button
              type="button"
              data-testid="m09-mission-check-M09-T3"
              onClick={handleEvaluate}
              className="ml-auto min-h-[44px] min-w-[44px] rounded-xl bg-teal-700 px-3.5 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
            >
              {isCurrentPassed ? '已通關（重驗）' : '送出驗證'}
            </button>
          </div>
        ) : null}

        {showHint ? (
          <ul
            data-testid="m09-mission-hints"
            className="mt-1.5 list-disc space-y-0.5 rounded-lg border border-amber-200 bg-amber-50 px-5 py-1 text-xs text-amber-950"
          >
            {activeSpec.hints.map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ul>
        ) : null}

        {currentResult ? (
          <div
            data-testid="m09-mission-feedback"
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
