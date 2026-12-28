import { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  HelpCircle,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type { MissionCheckResult } from '../../types/simulation';
import type { M05SubExperimentId } from './M05Module';
import {
  M05_MISSIONS,
  evaluateM05Mission,
  type M05LatentReasonChoice,
  type M05MissionId,
  type M05MissionRuntimeState,
  type M05TransferClassifyChoice,
} from './m05Missions';

export interface M05MissionPanelProps {
  activeMissionId: string | null;
  completedMissionIds: readonly string[];
  missionState: M05MissionRuntimeState;
  resetCounter?: number;
  onSelectMission: (missionId: M05MissionId) => void;
  onUpdateMissionState: (patch: Partial<M05MissionRuntimeState>) => void;
  onMissionPassed: (missionId: M05MissionId) => void;
  onJumpToSubExperiment: (subExp: M05SubExperimentId) => void;
}

function getSubExpLabel(subExp: M05SubExperimentId): string {
  switch (subExp) {
    case 'sub1_specific_heat':
      return '子實驗 1';
    case 'sub2_thermal_equilibrium':
      return '子實驗 2';
    case 'sub3_phase_change':
      return '子實驗 3';
    case 'sub4_heat_transfer':
      return '子實驗 4';
  }
}

const LATENT_REASON_OPTIONS: readonly {
  id: M05LatentReasonChoice;
  label: string;
}[] = [
  {
    id: 'latent_break_bonds',
    label: '熱量用於破壞分子束縛、改變排列距離，平均動能暫不增加',
  },
  {
    id: 'heat_stopped',
    label: '相變期間熱源自動停止供熱，沒有熱量進入水樣本',
  },
  {
    id: 'specific_heat_zero',
    label: '水在 0°C 與 100°C 時比熱變為無窮小',
  },
] as const;

const TRANSFER_CLASSIFY_OPTIONS: readonly {
  id: M05TransferClassifyChoice;
  label: string;
}[] = [
  { id: 'conduction', label: '傳導' },
  { id: 'convection', label: '對流' },
  { id: 'radiation', label: '輻射' },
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
}: M05MissionPanelProps) {
  const resolvedActiveId: M05MissionId =
    activeMissionId === 'M05-T1' ||
    activeMissionId === 'M05-T2' ||
    activeMissionId === 'M05-T3'
      ? activeMissionId
      : 'M05-T1';

  const activeSpec =
    M05_MISSIONS.find((m) => m.id === resolvedActiveId) ?? M05_MISSIONS[0];

  const [resultsByMission, setResultsByMission] = useState<
    Partial<Record<M05MissionId, MissionCheckResult>>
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
    const res = evaluateM05Mission(resolvedActiveId, missionState);
    setResultsByMission((prev) => ({ ...prev, [resolvedActiveId]: res }));
    if (res.passed) {
      onMissionPassed(resolvedActiveId);
    }
  };

  const t1Obs = missionState.specificHeatObs;
  const t1PairReady =
    t1Obs !== null &&
    ((t1Obs.cupASubstanceId === 'water' && t1Obs.cupBSubstanceId === 'unknown_x') ||
      (t1Obs.cupASubstanceId === 'unknown_x' && t1Obs.cupBSubstanceId === 'water')) &&
    t1Obs.powerCalPerSec > 0 &&
    t1Obs.elapsedTimeSec > 0;

  const t2Obs = missionState.thermalEqObs;
  const t2TargetReady =
    t2Obs !== null &&
    t2Obs.cupMode === 'adiabatic' &&
    t2Obs.body1SubstanceId === 'water' &&
    t2Obs.body2SubstanceId === 'water' &&
    Math.abs(t2Obs.body1InitialTempC - t2Obs.body2InitialTempC) >= 5 &&
    Math.abs(t2Obs.body1CurrentTempC - t2Obs.body2CurrentTempC) <= 0.5 &&
    Math.abs(t2Obs.body2CurrentTempC - 45.0) <= 0.5 &&
    t2Obs.elapsedTimeSec > 0;

  const t3PhaseObs = missionState.phaseChangeObs;
  const t3TransferObs = missionState.heatTransferObs;
  const t3TransferReady =
    t3TransferObs !== null &&
    (t3TransferObs.conductionWaxDroppedCount > 0 ||
      t3TransferObs.convectionDyeDropsCount > 0 ||
      t3TransferObs.radiationLampTested);

  return (
    <div
      data-testid="mission-panel"
      className="rounded-2xl border border-teal-300 bg-white p-2 shadow-sm lg:max-h-[215px] lg:overflow-y-auto"
    >
      {/* 頂部：標題、通關進度與跳轉／提示按鈕 */}
      <div className="mb-1 flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
          <Sparkles className="h-4 w-4 text-teal-700" aria-hidden="true" />
          <span>M05 過關任務挑戰</span>
          <span
            data-testid="m05-mission-progress-badge"
            className="rounded-full border border-teal-300 bg-teal-50 px-2 py-0.5 font-mono text-[11px] font-bold text-teal-900"
          >
            已通關 {completedMissionIds.filter((id) => id.startsWith('M05-')).length} / 3
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid={`m05-mission-jump-${activeSpec.id}`}
            onClick={() => onJumpToSubExperiment(activeSpec.recommendedSubExp)}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border border-sky-700 bg-sky-50 px-2.5 text-xs font-bold text-sky-950 hover:bg-sky-100"
          >
            <span>前往{getSubExpLabel(activeSpec.recommendedSubExp)}</span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            data-testid="m05-mission-hint-btn"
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
        {M05_MISSIONS.map((mission) => {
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
              <span>任務 {mission.order}</span>
              {isPassed ? (
                <CheckCircle2
                  className={`h-3.5 w-3.5 shrink-0 ${isSelected ? 'text-emerald-200' : 'text-emerald-700'}`}
                  aria-label="已通關"
                />
              ) : null}
            </button>
          );
        })}
      </div>

      {/* 當前選定任務操作與即時判分區 */}
      <div className="mt-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5">
        <div className="mb-1 text-xs font-bold text-slate-900">
          任務 {activeSpec.order}：{activeSpec.title}
        </div>
        <p className="text-xs leading-snug font-medium text-slate-800">
          {activeSpec.prompt}
        </p>

        {resolvedActiveId === 'M05-T1' ? (
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <span
              data-testid="m05-t1-slope-status"
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-xs font-bold ${
                t1PairReady
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                  : 'border-slate-300 bg-white text-slate-700'
              }`}
            >
              {t1PairReady && t1Obs
                ? `✓ 已加熱對照 · 甲斜率 ${t1Obs.cupASlopeCPerSec.toFixed(3)} / 乙斜率 ${t1Obs.cupBSlopeCPerSec.toFixed(3)}`
                : '○ 請於子實驗 1 選純水與未知液體 X 並加熱'}
            </span>

            <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700">
              <span>未知液體 X 比熱</span>
              <input
                type="text"
                inputMode="decimal"
                data-testid="m05-t1-specific-heat-input"
                placeholder="輸入比熱數值"
                value={missionState.t1SpecificHeatInput}
                onChange={(e) =>
                  onUpdateMissionState({ t1SpecificHeatInput: e.target.value })
                }
                className="min-h-[44px] w-24 rounded-lg border border-slate-300 bg-white px-2 font-mono text-xs font-bold text-slate-900"
              />
            </label>

            <button
              type="button"
              data-testid="m05-mission-check-M05-T1"
              onClick={handleEvaluate}
              className="ml-auto min-h-[44px] min-w-[44px] rounded-xl bg-teal-700 px-3.5 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
            >
              {isCurrentPassed ? '已通關（重驗）' : '送出驗證'}
            </button>
          </div>
        ) : null}

        {resolvedActiveId === 'M05-T2' ? (
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <span
              data-testid="m05-t2-eq-status"
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-xs font-bold ${
                t2TargetReady
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                  : 'border-slate-300 bg-white text-slate-700'
              }`}
            >
              {t2Obs
                ? `${t2Obs.cupMode === 'adiabatic' ? '絕熱杯' : '散熱杯'} · 實測 ${t2Obs.body1CurrentTempC.toFixed(1)}°C / ${t2Obs.body2CurrentTempC.toFixed(1)}°C · t=${t2Obs.elapsedTimeSec.toFixed(1)}s`
                : '請切至子實驗 2 調配冷熱水'}
            </span>

            <button
              type="button"
              data-testid="m05-mission-check-M05-T2"
              onClick={handleEvaluate}
              className="ml-auto min-h-[44px] min-w-[44px] rounded-xl bg-teal-700 px-3.5 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
            >
              {isCurrentPassed ? '已通關（重驗）' : '驗證過關'}
            </button>
          </div>
        ) : null}

        {resolvedActiveId === 'M05-T3' ? (
          <div className="mt-1.5 space-y-2">
            <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold">
              <span
                data-testid="m05-t3-melt-status"
                className={`rounded-lg border px-2 py-1 ${
                  t3PhaseObs?.visitedMeltingPlateau
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                    : 'border-slate-300 bg-white text-slate-700'
                }`}
              >
                {t3PhaseObs?.visitedMeltingPlateau
                  ? '✓ 已觀察 0°C 固液共存'
                  : '○ 待觀察 0°C 固液共存'}
              </span>
              <span
                data-testid="m05-t3-boil-status"
                className={`rounded-lg border px-2 py-1 ${
                  t3PhaseObs?.visitedBoilingPlateau
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                    : 'border-slate-300 bg-white text-slate-700'
                }`}
              >
                {t3PhaseObs?.visitedBoilingPlateau
                  ? '✓ 已觀察 100°C 液氣共存'
                  : '○ 待觀察 100°C 液氣共存'}
              </span>
              <span
                data-testid="m05-t3-transfer-status"
                className={`rounded-lg border px-2 py-1 ${
                  t3TransferReady
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                    : 'border-slate-300 bg-white text-slate-700'
                }`}
              >
                {t3TransferReady
                  ? '✓ 已實作子實驗 4 熱傳播'
                  : '○ 待實作子實驗 4 熱傳播'}
              </span>
              <button
                type="button"
                data-testid="m05-mission-jump-sub4"
                onClick={() => onJumpToSubExperiment('sub4_heat_transfer')}
                className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border border-amber-600 bg-amber-50 px-2 text-xs font-bold text-amber-950 hover:bg-amber-100"
              >
                <span>前往子實驗 4</span>
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            {/* 微觀原因選擇 */}
            <div className="space-y-1">
              <div className="text-[11px] font-bold text-slate-700">
                1. 為何 0°C 與 100°C 相變平台持續吸熱但溫度不升高？
              </div>
              <div className="grid grid-cols-1 gap-1 sm:grid-cols-3">
                {LATENT_REASON_OPTIONS.map((opt) => {
                  const picked = missionState.t3LatentReason === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`m05-t3-reason-${opt.id}`}
                      aria-pressed={picked}
                      onClick={() =>
                        onUpdateMissionState({ t3LatentReason: opt.id })
                      }
                      className={`min-h-[44px] min-w-[44px] rounded-lg border px-2 py-1 text-left text-[11px] font-bold ${
                        picked
                          ? 'border-teal-700 bg-teal-700 text-white'
                          : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 熱傳播三情境分類 */}
            <div className="space-y-1">
              <div className="text-[11px] font-bold text-slate-700">
                2. 將下列生活情境分類為「傳導」「對流」「輻射」：
              </div>
              <div className="grid grid-cols-1 gap-1.5">
                {(
                  [
                    {
                      key: 't3ScenarioConduction' as const,
                      label: '情境 A：熱湯裡的金屬湯匙柄端很快變燙',
                      val: missionState.t3ScenarioConduction,
                      testPrefix: 'm05-t3-s1',
                    },
                    {
                      key: 't3ScenarioConvection' as const,
                      label: '情境 B：冷氣機裝在房間上方、電暖器放地面旁',
                      val: missionState.t3ScenarioConvection,
                      testPrefix: 'm05-t3-s2',
                    },
                    {
                      key: 't3ScenarioRadiation' as const,
                      label: '情境 C：太陽光穿過太空真空將熱傳抵地球',
                      val: missionState.t3ScenarioRadiation,
                      testPrefix: 'm05-t3-s3',
                    },
                  ] as const
                ).map((item) => (
                  <div
                    key={item.key}
                    className="flex flex-wrap items-center justify-between gap-1.5 rounded-lg border border-slate-200 bg-white px-2 py-1"
                  >
                    <span className="text-[11px] font-semibold text-slate-800">
                      {item.label}
                    </span>
                    <div className="flex items-center gap-1">
                      {TRANSFER_CLASSIFY_OPTIONS.map((choice) => {
                        const selected = item.val === choice.id;
                        return (
                          <button
                            key={choice.id}
                            type="button"
                            data-testid={`${item.testPrefix}-${choice.id}`}
                            aria-pressed={selected}
                            onClick={() =>
                              onUpdateMissionState({ [item.key]: choice.id })
                            }
                            className={`min-h-[44px] min-w-[44px] rounded-lg border px-2.5 text-xs font-bold ${
                              selected
                                ? 'border-teal-700 bg-teal-700 text-white'
                                : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                            }`}
                          >
                            {choice.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                data-testid="m05-mission-check-M05-T3"
                onClick={handleEvaluate}
                className="min-h-[44px] min-w-[44px] rounded-xl bg-teal-700 px-3.5 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
              >
                {isCurrentPassed ? '已通關（重驗）' : '送出驗證'}
              </button>
            </div>
          </div>
        ) : null}

        {showHint ? (
          <ul
            data-testid="m05-mission-hints"
            className="mt-1.5 list-disc space-y-0.5 rounded-lg border border-amber-200 bg-amber-50 px-5 py-1 text-xs text-amber-950"
          >
            {activeSpec.hints.map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ul>
        ) : null}

        {currentResult ? (
          <div
            data-testid="m05-mission-feedback"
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
