import { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  HelpCircle,
  Lock,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { compareWaveSounds } from '../../engines/waveEngine';
import type { MissionCheckResult } from '../../types/simulation';
import type { M03SubExperimentId } from './M03Module';
import {
  M03_MISSIONS,
  evaluateM03Mission,
  type M03MissionId,
  type M03MissionRuntimeState,
} from './m03Missions';

export interface M03MissionPanelProps {
  activeMissionId: string | null;
  completedMissionIds: readonly string[];
  missionState: M03MissionRuntimeState;
  resetCounter?: number;
  onSelectMission: (missionId: M03MissionId) => void;
  onUpdateMissionState: (patch: Partial<M03MissionRuntimeState>) => void;
  onMissionPassed: (missionId: M03MissionId) => void;
  onJumpToSubExperiment: (subExp: M03SubExperimentId) => void;
}

function getSubExpLabel(subExp: M03SubExperimentId): string {
  switch (subExp) {
    case 'sub1_transverse_longitudinal':
      return '子實驗 1';
    case 'sub2_oscilloscope_audio':
      return '子實驗 2';
    case 'sub3_echo_ranging':
      return '子實驗 3';
    case 'sub4_air_column':
      return '子實驗 4';
    case 'sub5_string_wave':
      return '子實驗 5';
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
}: M03MissionPanelProps) {
  const resolvedActiveId: M03MissionId =
    activeMissionId === 'M03-T1' ||
    activeMissionId === 'M03-T2' ||
    activeMissionId === 'M03-T3'
      ? activeMissionId
      : 'M03-T1';

  const activeSpec =
    M03_MISSIONS.find((m) => m.id === resolvedActiveId) ?? M03_MISSIONS[0];

  const [resultsByMission, setResultsByMission] = useState<
    Partial<Record<M03MissionId, MissionCheckResult>>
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
    const res = evaluateM03Mission(resolvedActiveId, missionState);
    setResultsByMission((prev) => ({ ...prev, [resolvedActiveId]: res }));
    if (res.passed) {
      onMissionPassed(resolvedActiveId);
    }
  };

  const oscObs = missionState.oscObservation;
  const t1Baseline = missionState.t1Baseline ?? {
    frequencyHz: 440,
    amplitudeNormalized: 0.5,
    waveform: 'sine' as const,
  };
  const t1Comparison = oscObs
    ? compareWaveSounds(t1Baseline, {
        frequencyHz: oscObs.frequencyHz,
        amplitudeNormalized: oscObs.amplitudeNormalized,
        waveform: oscObs.waveform,
      })
    : null;

  const waveObs = missionState.waveObservation;
  const t2Base = missionState.t2Baseline;
  const echoObs = missionState.echoObservation;

  return (
    <div
      data-testid="mission-panel"
      className="rounded-2xl border border-teal-300 bg-white p-2.5 shadow-sm lg:max-h-[215px] lg:overflow-y-auto"
    >
      {/* 頂部：標題、通關進度與跳轉／提示按鈕 */}
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
          <Sparkles className="h-4 w-4 text-teal-700" aria-hidden="true" />
          <span>M03 過關任務挑戰</span>
          <span
            data-testid="m03-mission-progress-badge"
            className="rounded-full border border-teal-300 bg-teal-50 px-2 py-0.5 font-mono text-[11px] font-bold text-teal-900"
          >
            已通關 {completedMissionIds.filter((id) => id.startsWith('M03-')).length} / 3
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid={`m03-mission-jump-${activeSpec.id}`}
            onClick={() => onJumpToSubExperiment(activeSpec.recommendedSubExp)}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border border-sky-700 bg-sky-50 px-2.5 text-xs font-bold text-sky-950 hover:bg-sky-100"
          >
            <span>前往{getSubExpLabel(activeSpec.recommendedSubExp)}</span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            data-testid="m03-mission-hint-btn"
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
        {M03_MISSIONS.map((mission) => {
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

        {resolvedActiveId === 'M03-T1' ? (
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <span
              data-testid="m03-t1-baseline-status"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-xs font-bold text-slate-800"
            >
              基準：{t1Baseline.frequencyHz} Hz · {Math.round(t1Baseline.amplitudeNormalized * 100)}%
            </span>

            <span
              data-testid="m03-t1-current-status"
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-xs font-bold ${
                t1Comparison &&
                t1Comparison.pitchRelation === 'same' &&
                t1Comparison.loudnessRelation === 'louder' &&
                t1Comparison.timbreRelation === 'same'
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                  : 'border-slate-300 bg-white text-slate-700'
              }`}
            >
              目前：
              {oscObs
                ? `${oscObs.frequencyHz} Hz · ${Math.round(oscObs.amplitudeNormalized * 100)}% (${t1Comparison?.summaryZh ?? '待對照'})`
                : '請切至子實驗 2'}
            </span>

            {oscObs ? (
              <button
                type="button"
                data-testid="m03-t1-lock-baseline"
                onClick={() =>
                  onUpdateMissionState({
                    t1Baseline: {
                      frequencyHz: oscObs.frequencyHz,
                      amplitudeNormalized: oscObs.amplitudeNormalized,
                      waveform: oscObs.waveform,
                    },
                  })
                }
                className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
              >
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                <span>重設基準</span>
              </button>
            ) : null}

            <button
              type="button"
              data-testid="m03-mission-check-M03-T1"
              onClick={handleEvaluate}
              className="ml-auto min-h-[44px] min-w-[44px] rounded-xl bg-teal-700 px-3.5 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
            >
              {isCurrentPassed ? '已通關（重驗）' : '驗證過關'}
            </button>
          </div>
        ) : null}

        {resolvedActiveId === 'M03-T2' ? (
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <span
              data-testid="m03-t2-baseline-status"
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-xs font-bold ${
                t2Base
                  ? 'border-sky-300 bg-sky-50 text-sky-950'
                  : 'border-slate-300 bg-white text-slate-700'
              }`}
            >
              {t2Base
                ? `基準：F=${t2Base.tensionN.toFixed(1)}N · f=${t2Base.frequencyHz.toFixed(1)}Hz · λ=${t2Base.wavelengthM.toFixed(3)}m`
                : '基準：尚未鎖定'}
            </span>

            <span
              data-testid="m03-t2-current-status"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-xs font-bold text-slate-800"
            >
              {waveObs
                ? `目前：f=${waveObs.frequencyHz.toFixed(1)}Hz · λ=${waveObs.wavelengthM.toFixed(3)}m`
                : '請切至子實驗 1'}
            </span>

            <button
              type="button"
              data-testid="m03-t2-lock-baseline"
              disabled={!waveObs}
              onClick={() => {
                if (!waveObs) return;
                onUpdateMissionState({
                  t2Baseline: {
                    tensionN: waveObs.tensionN,
                    frequencyHz: waveObs.frequencyHz,
                    speedMps: waveObs.speedMps,
                    wavelengthM: waveObs.wavelengthM,
                  },
                });
              }}
              className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border border-amber-500 bg-amber-50 px-2.5 text-xs font-bold text-amber-950 hover:bg-amber-100 disabled:opacity-50"
            >
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>鎖定目前為基準</span>
            </button>

            <button
              type="button"
              data-testid="m03-mission-check-M03-T2"
              onClick={handleEvaluate}
              className="ml-auto min-h-[44px] min-w-[44px] rounded-xl bg-teal-700 px-3.5 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
            >
              {isCurrentPassed ? '已通關（重驗）' : '驗證過關'}
            </button>
          </div>
        ) : null}

        {resolvedActiveId === 'M03-T3' ? (
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <span
              data-testid="m03-t3-echo-status"
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-xs font-bold ${
                echoObs &&
                echoObs.pulseCompletedCount > 0 &&
                echoObs.lastMeasuredRoundTripS !== null
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                  : 'border-slate-300 bg-white text-slate-700'
              }`}
            >
              {echoObs && echoObs.lastMeasuredRoundTripS !== null
                ? `實測：${echoObs.lastMeasuredTempC}°C · t=${echoObs.lastMeasuredRoundTripS.toFixed(4)} s`
                : '○ 尚未發射脈衝實測'}
            </span>

            <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700">
              <span>推算距離 (m)</span>
              <input
                type="text"
                inputMode="decimal"
                data-testid="m03-t3-distance-input"
                placeholder="例 173"
                value={missionState.t3DistanceInput}
                onChange={(e) =>
                  onUpdateMissionState({ t3DistanceInput: e.target.value })
                }
                className="min-h-[44px] w-24 rounded-lg border border-slate-300 bg-white px-2 font-mono text-xs font-bold text-slate-900"
              />
            </label>

            <button
              type="button"
              data-testid="m03-mission-check-M03-T3"
              onClick={handleEvaluate}
              className="ml-auto min-h-[44px] min-w-[44px] rounded-xl bg-teal-700 px-3.5 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
            >
              {isCurrentPassed ? '已通關（重驗）' : '送出判分'}
            </button>
          </div>
        ) : null}

        {showHint ? (
          <ul
            data-testid="m03-mission-hints"
            className="mt-1.5 list-disc space-y-0.5 rounded-lg border border-amber-200 bg-amber-50 px-5 py-1 text-xs text-amber-950"
          >
            {activeSpec.hints.map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ul>
        ) : null}

        {currentResult ? (
          <div
            data-testid="m03-mission-feedback"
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
