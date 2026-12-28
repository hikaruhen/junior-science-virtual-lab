import { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  HelpCircle,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type { MissionCheckResult } from '../../types/simulation';
import type { M02SubExperimentId } from './M02Module';
import {
  M02_MISSIONS,
  evaluateM02Mission,
  isValidKno3CoolingSnapshot,
  type M02MissionId,
  type M02MissionRuntimeState,
} from './m02Missions';

export interface M02MissionPanelProps {
  activeMissionId: string | null;
  completedMissionIds: readonly string[];
  missionState: M02MissionRuntimeState;
  resetCounter?: number;
  onSelectMission: (missionId: M02MissionId) => void;
  onUpdateMissionState: (patch: Partial<M02MissionRuntimeState>) => void;
  onMissionPassed: (missionId: M02MissionId) => void;
  onJumpToSubExperiment: (subExp: M02SubExperimentId) => void;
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
}: M02MissionPanelProps) {
  const resolvedActiveId: M02MissionId =
    activeMissionId === 'M02-T1' ||
    activeMissionId === 'M02-T2' ||
    activeMissionId === 'M02-T3' ||
    activeMissionId === 'M02-T4'
      ? activeMissionId
      : 'M02-T1';

  const activeSpec =
    M02_MISSIONS.find((m) => m.id === resolvedActiveId) ?? M02_MISSIONS[0];

  const [resultsByMission, setResultsByMission] = useState<
    Partial<Record<M02MissionId, MissionCheckResult>>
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
    const res = evaluateM02Mission(resolvedActiveId, missionState);
    setResultsByMission((prev) => ({ ...prev, [resolvedActiveId]: res }));
    if (res.passed) {
      onMissionPassed(resolvedActiveId);
    }
  };

  const t2SepObs = missionState.separationObservation;
  const t3Obs = missionState.solubilityObservation;
  const t4CoolingReady = isValidKno3CoolingSnapshot(
    missionState.t4CoolingVerifiedSnapshot,
  );

  const jumpLabel =
    activeSpec.recommendedSubExp === 'sub1_gas_collection'
      ? '前往子實驗 1'
      : activeSpec.recommendedSubExp === 'sub2_separation'
        ? '前往子實驗 2'
        : '前往子實驗 3';

  return (
    <div
      data-testid="mission-panel"
      className="rounded-2xl border border-teal-300 bg-white p-2.5 shadow-sm lg:max-h-[215px] lg:overflow-y-auto"
    >
      {/* 頂部：標題、通關進度與跳轉／提示按鈕 */}
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
          <Sparkles className="h-4 w-4 text-teal-700" aria-hidden="true" />
          <span>M02 過關任務挑戰</span>
          <span
            data-testid="m02-mission-progress-badge"
            className="rounded-full border border-teal-300 bg-teal-50 px-2 py-0.5 font-mono text-[11px] font-bold text-teal-900"
          >
            已通關 {completedMissionIds.filter((id) => id.startsWith('M02-')).length} / 4
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid={`m02-mission-jump-${activeSpec.id}`}
            onClick={() => onJumpToSubExperiment(activeSpec.recommendedSubExp)}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border border-sky-700 bg-sky-50 px-2.5 text-xs font-bold text-sky-950 hover:bg-sky-100"
          >
            <span>{jumpLabel}</span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            data-testid="m02-mission-hint-btn"
            aria-pressed={showHint}
            onClick={() => setShowHint((prev) => !prev)}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
          >
            <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>提示</span>
          </button>
        </div>
      </div>

      {/* 4 題切換按鈕 */}
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        {M02_MISSIONS.map((mission) => {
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

        {resolvedActiveId === 'M02-T1' ? (
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <span
              data-testid="m02-t1-o2-status"
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-bold ${
                missionState.o2Sealed && missionState.o2PurgedAndCollected && missionState.o2Reignited
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                  : 'border-slate-300 bg-white text-slate-700'
              }`}
            >
              {missionState.o2Sealed && missionState.o2PurgedAndCollected && missionState.o2Reignited
                ? '✓'
                : '○'}{' '}
              O₂ 液封復燃
            </span>

            <span
              data-testid="m02-t1-co2-status"
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-bold ${
                missionState.co2Cloudy
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                  : 'border-slate-300 bg-white text-slate-700'
              }`}
            >
              {missionState.co2Cloudy ? '✓' : '○'} CO₂ 石灰水混濁
            </span>

            <label className="inline-flex items-center gap-1 text-xs font-bold text-slate-700">
              <span>甲瓶(線香復燃)</span>
              <select
                data-testid="m02-t1-bottle-a-select"
                value={missionState.t1BottleAGuess}
                onChange={(e) =>
                  onUpdateMissionState({
                    t1BottleAGuess: e.target.value as '' | 'O2' | 'CO2',
                  })
                }
                className="min-h-[44px] min-w-[96px] rounded-lg border border-slate-300 bg-white px-2 text-xs font-bold text-slate-900"
              >
                <option value="">選擇氣體</option>
                <option value="O2">氧氣 (O₂)</option>
                <option value="CO2">二氧化碳 (CO₂)</option>
              </select>
            </label>

            <label className="inline-flex items-center gap-1 text-xs font-bold text-slate-700">
              <span>乙瓶(石灰水混濁)</span>
              <select
                data-testid="m02-t1-bottle-b-select"
                value={missionState.t1BottleBGuess}
                onChange={(e) =>
                  onUpdateMissionState({
                    t1BottleBGuess: e.target.value as '' | 'O2' | 'CO2',
                  })
                }
                className="min-h-[44px] min-w-[96px] rounded-lg border border-slate-300 bg-white px-2 text-xs font-bold text-slate-900"
              >
                <option value="">選擇氣體</option>
                <option value="O2">氧氣 (O₂)</option>
                <option value="CO2">二氧化碳 (CO₂)</option>
              </select>
            </label>

            <button
              type="button"
              data-testid="m02-mission-check-M02-T1"
              onClick={handleEvaluate}
              className="ml-auto min-h-[44px] min-w-[44px] rounded-xl bg-teal-700 px-3.5 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
            >
              {isCurrentPassed ? '已通關（重驗）' : '送出判分'}
            </button>
          </div>
        ) : null}

        {resolvedActiveId === 'M02-T2' ? (
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-bold ${
                  t2SepObs?.protocolCompliance.filterPaperFoldedAndTorn &&
                  t2SepObs?.protocolCompliance.filterPaperWetted
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                    : 'border-slate-300 bg-white text-slate-700'
                }`}
              >
                {t2SepObs?.protocolCompliance.filterPaperFoldedAndTorn &&
                t2SepObs?.protocolCompliance.filterPaperWetted
                  ? '✓'
                  : '○'}{' '}
                濾紙摺疊撕角潤濕
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-bold ${
                  t2SepObs?.protocolCompliance.stemTouchingWall &&
                  t2SepObs?.protocolCompliance.glassRodOnTripleLayer &&
                  t2SepObs?.protocolCompliance.filtrateClear
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                    : 'border-slate-300 bg-white text-slate-700'
                }`}
              >
                {t2SepObs?.protocolCompliance.stemTouchingWall &&
                t2SepObs?.protocolCompliance.glassRodOnTripleLayer &&
                t2SepObs?.protocolCompliance.filtrateClear
                  ? '✓'
                  : '○'}{' '}
                規範引流澄濾液
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-bold ${
                  t2SepObs?.stage === 'crystallized' &&
                  t2SepObs?.protocolCompliance.gauzeUsed &&
                  t2SepObs?.protocolCompliance.extinguishedWithCap
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                    : 'border-slate-300 bg-white text-slate-700'
                }`}
              >
                {t2SepObs?.stage === 'crystallized' &&
                t2SepObs?.protocolCompliance.gauzeUsed &&
                t2SepObs?.protocolCompliance.extinguishedWithCap
                  ? '✓'
                  : '○'}{' '}
                結晶並燈帽熄火
              </span>
            </div>

            <button
              type="button"
              data-testid="m02-mission-check-M02-T2"
              onClick={handleEvaluate}
              className="min-h-[44px] min-w-[44px] rounded-xl bg-teal-700 px-3.5 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
            >
              {isCurrentPassed ? '已通關（重驗）' : '驗證過關'}
            </button>
          </div>
        ) : null}

        {resolvedActiveId === 'M02-T3' ? (
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span
                data-testid="m02-t3-solute-status"
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-bold ${
                  t3Obs?.soluteId === 'NaCl'
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                    : 'border-slate-300 bg-white text-slate-700'
                }`}
              >
                溶質：{t3Obs ? (t3Obs.soluteId === 'NaCl' ? '食鹽 ✓' : '非食鹽') : '待測'}
              </span>
              <span
                data-testid="m02-t3-mass-status"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono font-bold text-slate-800"
              >
                溶液總質量：{t3Obs ? `${t3Obs.solutionMassG.toFixed(1)} g` : '—'}
              </span>
              <span
                data-testid="m02-t3-pct-status"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono font-bold text-slate-800"
              >
                濃度：{t3Obs ? `${t3Obs.actualConcentrationPct.toFixed(2)}%` : '—'}
              </span>
            </div>

            <button
              type="button"
              data-testid="m02-mission-check-M02-T3"
              onClick={handleEvaluate}
              className="min-h-[44px] min-w-[44px] rounded-xl bg-teal-700 px-3.5 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
            >
              {isCurrentPassed ? '已通關（重驗）' : '驗證過關'}
            </button>
          </div>
        ) : null}

        {resolvedActiveId === 'M02-T4' ? (
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <span
              data-testid="m02-t4-cooling-status"
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-bold ${
                t4CoolingReady
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                  : 'border-slate-300 bg-white text-slate-700'
              }`}
            >
              {t4CoolingReady ? '✓ 已完成 80°C→20°C 模擬' : '○ 尚未執行 80°C→20°C 模擬'}
            </span>

            <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700">
              <span>預測析出結晶 (g)</span>
              <input
                type="text"
                inputMode="decimal"
                data-testid="m02-t4-crystal-input"
                placeholder="例 137.4"
                value={missionState.t4PredictedCrystalInput}
                onChange={(e) =>
                  onUpdateMissionState({ t4PredictedCrystalInput: e.target.value })
                }
                className="min-h-[44px] w-24 rounded-lg border border-slate-300 bg-white px-2 font-mono text-xs font-bold text-slate-900"
              />
            </label>

            <button
              type="button"
              data-testid="m02-mission-check-M02-T4"
              onClick={handleEvaluate}
              className="ml-auto min-h-[44px] min-w-[44px] rounded-xl bg-teal-700 px-3.5 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
            >
              {isCurrentPassed ? '已通關（重驗）' : '送出判分'}
            </button>
          </div>
        ) : null}

        {showHint ? (
          <ul
            data-testid="m02-mission-hints"
            className="mt-1.5 list-disc space-y-0.5 rounded-lg border border-amber-200 bg-amber-50 px-5 py-1 text-xs text-amber-950"
          >
            {activeSpec.hints.map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ul>
        ) : null}

        {currentResult ? (
          <div
            data-testid="m02-mission-feedback"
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
