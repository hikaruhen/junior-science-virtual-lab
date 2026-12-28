/**
 * M03 波動與示波器工作站 — 3 題過關任務定義與純邏輯判分引擎（零 React / DOM 依賴）
 */
import {
  compareWaveSounds,
  computeAirSoundSpeed,
  computeEchoRanging,
} from '../../engines/waveEngine';
import type { MissionCheckResult, MissionDefinition } from '../../types/simulation';
import type { M03SubExperimentId } from './M03Module';
import type { SubExpEchoRangingObservation } from './SubExpEchoRanging';
import type {
  OscilloscopeWaveformOption,
  SubExpOscilloscopeObservation,
} from './SubExpOscilloscopeAudio';
import type { SubExpTransverseLongitudinalObservation } from './SubExpTransverseLongitudinal';

export type M03MissionId = 'M03-T1' | 'M03-T2' | 'M03-T3';

export interface M03OscilloscopeBaseline {
  frequencyHz: number;
  amplitudeNormalized: number;
  waveform: OscilloscopeWaveformOption;
}

export interface M03WaveBaseline {
  tensionN: number;
  frequencyHz: number;
  speedMps: number;
  wavelengthM: number;
}

export interface M03MissionRuntimeState {
  oscObservation: SubExpOscilloscopeObservation | null;
  t1Baseline: M03OscilloscopeBaseline | null;

  waveObservation: SubExpTransverseLongitudinalObservation | null;
  t2Baseline: M03WaveBaseline | null;

  echoObservation: SubExpEchoRangingObservation | null;
  t3DistanceInput: string;
}

export function createInitialM03MissionState(): M03MissionRuntimeState {
  return {
    oscObservation: null,
    t1Baseline: null,
    waveObservation: null,
    t2Baseline: null,
    echoObservation: null,
    t3DistanceInput: '',
  };
}

export interface M03MissionSpec extends MissionDefinition<M03MissionRuntimeState> {
  id: M03MissionId;
  recommendedSubExp: M03SubExperimentId;
  evaluate: (state: M03MissionRuntimeState) => MissionCheckResult;
}

function parseFiniteNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^[+-]?\d+(\.\d+)?$/.test(trimmed)) {
    return null;
  }
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

export const M03_TARGET_ECHO_TEMP_C = 25;
export const M03_TARGET_ECHO_ROUNDTRIP_S = 1.0;

export const M03_MISSIONS: readonly M03MissionSpec[] = [
  {
    id: 'M03-T1',
    moduleId: 'M03',
    order: 1,
    title: '示波器響度與音調調整',
    prompt:
      '前往「子實驗 2」，保持基準音調（頻率）與波形音色不變，提高相對振幅使「響度變大但音調不變」（振幅至少比基準多 10%）。',
    targetSummary: '比較基準波形與新波形：音調相同、音色相同且響度明顯變大',
    recommendedSubExp: 'sub2_oscilloscope_audio',
    hints: [
      '振幅決定響度大小（波峰高度），頻率決定音調高低（波的疏密），波形輪廓決定音色。',
      '保持預設 440 Hz 與正弦波不變，將「響度（相對振幅 A）」滑桿從 50% 調高至 70%–100% 即可。',
    ],
    evaluate: (state) => {
      const obs = state.oscObservation;
      if (!obs) {
        return {
          passed: false,
          scoreRatio: 0,
          feedback: '尚未取得示波器觀察數據！請先前往「子實驗 2」開啟示波器工作站。',
        };
      }

      const baseline: M03OscilloscopeBaseline = state.t1Baseline ?? {
        frequencyHz: 440,
        amplitudeNormalized: 0.5,
        waveform: 'sine',
      };

      const comparison = compareWaveSounds(baseline, {
        frequencyHz: obs.frequencyHz,
        amplitudeNormalized: obs.amplitudeNormalized,
        waveform: obs.waveform,
      });

      if (comparison.pitchRelation !== 'same') {
        return {
          passed: false,
          scoreRatio: 0.3,
          feedback: `頻率已改變（基準 ${baseline.frequencyHz} Hz → 目前 ${obs.frequencyHz} Hz），音調未能保持不變。`,
          hint: `請將頻率調回 ${baseline.frequencyHz} Hz，僅調高振幅滑桿。`,
        };
      }

      if (comparison.timbreRelation !== 'same') {
        return {
          passed: false,
          scoreRatio: 0.45,
          feedback: '目前波形種類與基準不同（音色已改變）。請切回基準相同波形只比較響度變化。',
        };
      }

      const ampGain = obs.amplitudeNormalized - baseline.amplitudeNormalized;
      if (comparison.loudnessRelation !== 'louder' || ampGain < 0.095) {
        return {
          passed: false,
          scoreRatio: 0.5,
          feedback: `目前振幅為 ${Math.round(obs.amplitudeNormalized * 100)}%（基準 ${Math.round(baseline.amplitudeNormalized * 100)}%），響度尚未明顯變大。`,
          hint: '請將相對振幅至少提高 10%（例如由 50% 調至 80%）。',
        };
      }

      return {
        passed: true,
        scoreRatio: 1,
        feedback: `過關！頻率維持 ${obs.frequencyHz} Hz（音調不變、週期 T = ${obs.periodMs.toFixed(2)} ms），振幅由 ${Math.round(baseline.amplitudeNormalized * 100)}% 提高至 ${Math.round(obs.amplitudeNormalized * 100)}%（${comparison.summaryZh}）。`,
      };
    },
  },
  {
    id: 'M03-T2',
    moduleId: 'M03',
    order: 2,
    title: '固定波速與波長減半',
    prompt:
      '前往「子實驗 1」，先設定基準頻率（建議 1.0 Hz）並鎖定基準，再維持繩張力（波速 v）不變，調整振動頻率使波長恰好縮短為原本的一半。',
    targetSummary: '鎖定基準狀態後，保持波速不變且將波長精準縮短為基準的 1/2',
    recommendedSubExp: 'sub1_transverse_longitudinal',
    hints: [
      '同介質張力不變時波速 v = √(F/μ) 為定值；由 v = fλ 可知，欲使波長減半，頻率須增為 2 倍。',
      '先在子實驗 1 將頻率調至 1.0 Hz（此時張力 3.2 N、v = 4.00 m/s、λ = 4.000 m）並點擊「鎖定目前為基準」，再將頻率調至 2.0 Hz（λ = 2.000 m）。',
    ],
    evaluate: (state) => {
      const obs = state.waveObservation;
      if (!obs) {
        return {
          passed: false,
          scoreRatio: 0,
          feedback: '尚未取得子實驗 1 數據！請先前往「子實驗 1」調整波形參數。',
        };
      }

      const base = state.t2Baseline;
      if (!base) {
        return {
          passed: false,
          scoreRatio: 0.15,
          feedback:
            '尚未鎖定基準狀態！請先在子實驗 1 將振動頻率設在 0.5–1.5 Hz（例如 1.0 Hz），再點擊「鎖定目前為基準」。',
        };
      }

      if (base.frequencyHz > 1.5001) {
        return {
          passed: false,
          scoreRatio: 0.25,
          feedback: `目前鎖定的基準頻率 ${base.frequencyHz.toFixed(1)} Hz 加倍後將超過 3.0 Hz 上限！請先調至 0.5–1.5 Hz 再重新鎖定基準。`,
        };
      }

      if (
        Math.abs(obs.tensionN - base.tensionN) > 0.05 ||
        Math.abs(obs.speedMps - base.speedMps) > 0.05
      ) {
        return {
          passed: false,
          scoreRatio: 0.4,
          feedback: `繩張力已由 ${base.tensionN.toFixed(1)} N 變為 ${obs.tensionN.toFixed(1)} N，波速未能維持不變（基準 ${base.speedMps.toFixed(2)} m/s → 目前 ${obs.speedMps.toFixed(2)} m/s）。`,
          hint: `請將繩張力調回 ${base.tensionN.toFixed(1)} N，僅調整振動頻率 f。`,
        };
      }

      const targetWavelength = base.wavelengthM / 2;
      const targetFreq = base.frequencyHz * 2;
      const wavelengthOk =
        Math.abs(obs.wavelengthM - targetWavelength) <=
        Math.max(0.02, base.wavelengthM * 0.02);
      const freqOk = Math.abs(obs.frequencyHz - targetFreq) <= 0.08;

      if (wavelengthOk && freqOk) {
        return {
          passed: true,
          scoreRatio: 1,
          feedback: `過關！維持張力 ${obs.tensionN.toFixed(1)} N（波速固定 ${obs.speedMps.toFixed(2)} m/s），頻率由 ${base.frequencyHz.toFixed(1)} Hz 加倍至 ${obs.frequencyHz.toFixed(1)} Hz，波長由 ${base.wavelengthM.toFixed(3)} m 精準減半為 ${obs.wavelengthM.toFixed(3)} m。`,
        };
      }

      return {
        passed: false,
        scoreRatio: 0.6,
        feedback: `目前頻率 ${obs.frequencyHz.toFixed(1)} Hz、波長 ${obs.wavelengthM.toFixed(3)} m（基準波長 ${base.wavelengthM.toFixed(3)} m，目標減半為 ${targetWavelength.toFixed(3)} m）。`,
        hint: `將頻率調整為基準的 2 倍（${targetFreq.toFixed(1)} Hz）即可讓波長減半。`,
      };
    },
  },
  {
    id: 'M03-T3',
    moduleId: 'M03',
    order: 3,
    title: '氣溫音速與回聲測距',
    prompt:
      '前往「子實驗 3」，切換「峽谷反射（空氣）」並將氣溫設為 25°C，調整障礙物距離並點擊「發射聲波脈衝」使往返時間約為 1.000 s，再填入推算出的障礙物距離 (m)。',
    targetSummary: '於 25°C 完成往返 1.000 s 之回聲脈衝實測並準確算出障礙物距離 (173 m)',
    recommendedSubExp: 'sub3_echo_ranging',
    hints: [
      '空氣音速公式 v = 331 + 0.6T；在 T = 25°C 時，v = 331 + 0.6 × 25 = 346 m/s。',
      '聲波往返總路程為 2d = v × t，故單程距離 d = v × t ÷ 2 = 346 × 1.000 ÷ 2 = 173 m。',
    ],
    evaluate: (state) => {
      const obs = state.echoObservation;
      if (
        !obs ||
        obs.pulseCompletedCount === 0 ||
        obs.lastMeasuredRoundTripS === null ||
        obs.lastMeasuredTempC === null
      ) {
        return {
          passed: false,
          scoreRatio: 0.15,
          feedback:
            '尚未完成回聲脈衝實測！請前往「子實驗 3」，設定峽谷反射 25°C 與距離後點擊「發射聲波脈衝」並等候回聲返抵。',
        };
      }

      if (obs.lastMeasuredMedium !== 'air') {
        return {
          passed: false,
          scoreRatio: 0.25,
          feedback: '上次脈衝實測不是空氣介質！請切換回「峽谷反射（空氣）」重新發射脈衝。',
        };
      }

      if (Math.abs(obs.lastMeasuredTempC - M03_TARGET_ECHO_TEMP_C) > 0.5) {
        return {
          passed: false,
          scoreRatio: 0.35,
          feedback: `上次實測氣溫為 ${obs.lastMeasuredTempC} °C，請將氣溫滑桿調至 ${M03_TARGET_ECHO_TEMP_C} °C 後再發射一次脈衝。`,
        };
      }

      if (
        Math.abs(obs.lastMeasuredRoundTripS - M03_TARGET_ECHO_ROUNDTRIP_S) > 0.015
      ) {
        return {
          passed: false,
          scoreRatio: 0.5,
          feedback: `上次實測往返時間為 ${obs.lastMeasuredRoundTripS.toFixed(4)} s（目標約 1.0000 s）。請微調障礙物距離至 173 m 後重新發射脈衝。`,
        };
      }

      const enteredDistance = parseFiniteNumber(state.t3DistanceInput);
      if (enteredDistance === null || enteredDistance <= 0) {
        return {
          passed: false,
          scoreRatio: 0.65,
          feedback: '脈衝往返時間已吻合 1.000 s！請於下方欄位填入計算出的障礙物距離 (m)。',
        };
      }

      const speedState = computeAirSoundSpeed(M03_TARGET_ECHO_TEMP_C);
      const speedVal = speedState.kind === 'value' ? speedState.value : 346;
      const engineResult = computeEchoRanging({
        medium: 'air',
        tempC: M03_TARGET_ECHO_TEMP_C,
        roundTripTimeS: M03_TARGET_ECHO_ROUNDTRIP_S,
      });
      const expectedDistM = engineResult.distanceM ?? 173;

      if (Math.abs(enteredDistance - expectedDistM) <= 1.5) {
        return {
          passed: true,
          scoreRatio: 1,
          feedback: `過關！25°C 時音速 v = ${speedVal.toFixed(1)} m/s，聲波往返 t = 1.000 s 對應單程距離 d = v × t ÷ 2 = ${expectedDistM.toFixed(0)} m。`,
        };
      }

      return {
        passed: false,
        scoreRatio: 0.75,
        feedback: `填入距離 ${enteredDistance} m 有落差：請利用 d = v × t ÷ 2 計算（記得往返時間需除以 2）。`,
      };
    },
  },
] as const;

export function getM03MissionById(id: M03MissionId): M03MissionSpec {
  const found = M03_MISSIONS.find((m) => m.id === id);
  if (!found) {
    throw new Error(`Unknown M03 mission id: ${id}`);
  }
  return found;
}

export function evaluateM03Mission(
  id: M03MissionId,
  state: M03MissionRuntimeState,
): MissionCheckResult {
  return getM03MissionById(id).evaluate(state);
}
