/**
 * M11 直線運動與運動學圖表實驗室 — 3 題過關任務定義與純邏輯判分引擎（零 React / DOM 依賴）
 */
import type { MissionCheckResult, MissionDefinition } from '../../types/simulation';
import type { M11SubExperimentId } from './M11Module';
import type { SubExpPositionObservation } from './SubExpPositionDisplacement';
import type { SubExpTickerTapeObservation } from './SubExpTickerTape';
import type { SubExpKinematicsPlotsObservation } from './SubExpKinematicsPlots';
import type { SubExpFreeFallObservation } from './SubExpFreeFall';

export type M11MissionId = 'M11-T1' | 'M11-T2' | 'M11-T3';

export interface M11MissionRuntimeState {
  positionObs: SubExpPositionObservation | null;
  tickerObs: SubExpTickerTapeObservation | null;
  t2AccelerationInput: string;
  plotsObs: SubExpKinematicsPlotsObservation | null;
  freeFallObs: SubExpFreeFallObservation | null;
}

export function createInitialM11MissionState(): M11MissionRuntimeState {
  return {
    positionObs: null,
    tickerObs: null,
    t2AccelerationInput: '',
    plotsObs: null,
    freeFallObs: null,
  };
}

export interface M11MissionSpec extends MissionDefinition<M11MissionRuntimeState> {
  id: M11MissionId;
  recommendedSubExp: M11SubExperimentId;
  evaluate: (state: M11MissionRuntimeState) => MissionCheckResult;
}

export const M11_MISSIONS: readonly M11MissionSpec[] = [
  {
    id: 'M11-T1',
    moduleId: 'M11',
    order: 1,
    title: '折返位移與路徑長挑戰',
    prompt:
      '於「子實驗 1」規劃一段折返移動（分段指令或手動拖曳皆可），使小車完成移動後的「總路徑長為 16 m，但淨位移為 -4 m」（例如先向東 6 m、再向西 10 m）。',
    targetSummary: '完成折返移動並達成總路徑長 16.0 m、淨位移 -4.0 m',
    recommendedSubExp: 'sub1_position_displacement',
    hints: [
      '可在子實驗 1 直接切換預設「向東 6 m 再向西 10 m」，或手動設定第 1 段 +6 m、第 2 段 -10 m。',
      '設定完成後務必按下「模擬折返」或「跳至終點」跑完全程，讓累計路徑長達 16.0 m、淨位移達 -4.0 m 後再送出驗證。',
    ],
    evaluate: (state) => {
      const obs = state.positionObs;
      if (!obs) {
        return {
          passed: false,
          scoreRatio: 0,
          feedback: '尚未偵測到子實驗 1 軌跡數據，請先前往子實驗 1 進行折返運動。',
        };
      }

      const pathOk = Math.abs(obs.pathLengthM - 16) <= 0.15;
      const dispOk = Math.abs(obs.netDisplacementM - -4) <= 0.15;
      const turnOk = obs.hasTurnedBack;
      const scoreRatio =
        ((turnOk ? 1 : 0) + (pathOk ? 1 : 0) + (dispOk ? 1 : 0)) / 3;

      if (!turnOk || !pathOk || !dispOk) {
        const missing: string[] = [];
        if (!turnOk) {
          missing.push('需包含至少一次方向折返（如先向東再向西）');
        }
        if (!pathOk) {
          missing.push(
            `目前總路徑長為 ${obs.pathLengthM.toFixed(1)} m，目標須為 16.0 m`,
          );
        }
        if (!dispOk) {
          missing.push(
            `目前淨位移為 ${obs.netDisplacementM.toFixed(1)} m，目標須為 -4.0 m`,
          );
        }
        return {
          passed: false,
          scoreRatio,
          feedback: `尚待調整：${missing.join('；')}。若已選好分段，請按「模擬折返」或「跳至終點」。`,
        };
      }

      return {
        passed: true,
        scoreRatio: 1,
        feedback: `過關！小車完成折返移動（路徑長 ${obs.pathLengthM.toFixed(2)} m、淨位移 ${obs.netDisplacementM.toFixed(2)} m），清楚呈現路徑長持續累加而位移可抵銷為負值。`,
      };
    },
  },
  {
    id: 'M11-T2',
    moduleId: 'M11',
    order: 2,
    title: '打點紙帶反推加速度',
    prompt:
      '於「子實驗 2」選用等加速度紙帶（如標準 60 Hz 每 5 點，時距 T = 1/12 s），以虛擬直尺量測至少 3 段或剪段並排直方圖分析 Δ(Δx)，再利用 Δx = aT² 算出並填入正確加速度 a (m/s²)。',
    targetSummary: '完成等加速紙帶量測或剪段直方圖分析，並正確算出加速度 a',
    recommendedSubExp: 'sub2_ticker_tape',
    hints: [
      '在標準 60 Hz 每 5 點預設紙帶下，相鄰兩段長度差 Δ(Δx) = 1.00 cm = 0.01 m，時距 T = 5/60 = 1/12 s。',
      '代入 a = Δ(Δx) / T² = 0.01 ÷ (1/12)² = 1.44 m/s²；請先點「量測≥3段」或「剪段並排成直方圖」，再將算出的數值填入下方欄位。',
    ],
    evaluate: (state) => {
      const obs = state.tickerObs;
      if (!obs) {
        return {
          passed: false,
          scoreRatio: 0,
          feedback: '尚未讀取到子實驗 2 紙帶數據，請先前往子實驗 2 進行打點紙帶分析。',
        };
      }

      const validAccelTape =
        obs.isValidTape &&
        obs.theoreticalAccelerationMps2 !== null &&
        Math.abs(obs.theoreticalAccelerationMps2) > 0.1;
      const analyzedTape =
        obs.measuredStripCount >= 3 || obs.isCutHistogramVisible;

      const parsedInput = Number(state.t2AccelerationInput.trim());
      const inputValid =
        state.t2AccelerationInput.trim() !== '' && Number.isFinite(parsedInput);
      const targetA = obs.theoreticalAccelerationMps2;
      const accelMatched =
        validAccelTape &&
        targetA !== null &&
        inputValid &&
        Math.abs(parsedInput - targetA) <= 0.15;

      const doneSteps =
        (validAccelTape ? 1 : 0) +
        (analyzedTape ? 1 : 0) +
        (accelMatched ? 1 : 0);

      if (!validAccelTape || !analyzedTape || !accelMatched) {
        const missing: string[] = [];
        if (!validAccelTape) {
          missing.push('請選用有效之等加速度運動紙帶（a ≠ 0）');
        }
        if (!analyzedTape) {
          missing.push(
            `請以直尺量測至少 3 段紙帶（目前 ${obs.measuredStripCount} 段）或點擊「剪段並排成直方圖」`,
          );
        }
        if (!inputValid) {
          missing.push('請在下方欄位輸入由 Δx = aT² 推算的加速度 a (m/s²)');
        } else if (validAccelTape && targetA !== null && !accelMatched) {
          missing.push(
            `輸入值 ${parsedInput.toFixed(2)} m/s² 與紙帶真實加速度誤差過大，請重新檢查時距 T = ${obs.dotsPerInterval}/${obs.frequencyHz} s 與段差 Δ(Δx)`,
          );
        }
        return {
          passed: false,
          scoreRatio: doneSteps / 3,
          feedback: `尚待完成：${missing.join('；')}。`,
        };
      }

      return {
        passed: true,
        scoreRatio: 1,
        feedback: `過關！已透過 ${obs.frequencyHz} Hz 每 ${obs.dotsPerInterval} 點紙帶（T = ${obs.intervalDurationS.toFixed(4)} s）正確推導出加速度 a = ${parsedInput.toFixed(2)} m/s²。`,
      };
    },
  },
  {
    id: 'M11-T3',
    moduleId: 'M11',
    order: 3,
    title: '三圖連動折返時刻校準',
    prompt:
      '於「子實驗 3」調整初速 v₀ > 0 與負加速度 a < 0，使小車在 t = 4.0 s 時剛好折返（瞬時速度 v(4) = 0，即 -v₀ / a = 4.0），並開啟「顯示切線斜率」或「顯示圖下面積」檢視。',
    targetSummary: '達成 v₀ > 0、a < 0 且折返時刻 t = 4.0 s，並開啟切線斜率或面積視覺化',
    recommendedSubExp: 'sub3_kinematics_plots',
    hints: [
      '使 v(4.0) = v₀ + 4a = 0，可調整為 v₀ = +8.0 m/s、a = -2.0 m/s²（或 +12.0 m/s 與 -3.0 m/s²、+4.0 m/s 與 -1.0 m/s²）。',
      '調整好滑桿後，別忘了在三圖上方點擊開啟「顯示切線斜率」或「顯示圖下面積」。',
    ],
    evaluate: (state) => {
      const obs = state.plotsObs;
      if (!obs) {
        return {
          passed: false,
          scoreRatio: 0,
          feedback: '尚未偵測到子實驗 3 三圖參數，請先前往子實驗 3 進行調整。',
        };
      }

      const signOk = obs.initialVelocityMps > 0 && obs.accelerationMps2 < 0;
      const turnAtFour =
        signOk &&
        obs.turnBackTimeS !== null &&
        Math.abs(obs.turnBackTimeS - 4.0) <= 0.05;
      const visualOk = obs.showTangentSlopes || obs.showIntegralAreas;

      const doneSteps =
        (signOk ? 1 : 0) + (turnAtFour ? 1 : 0) + (visualOk ? 1 : 0);

      if (!signOk || !turnAtFour || !visualOk) {
        const missing: string[] = [];
        if (!signOk) {
          missing.push('請設定正向初速 v₀ > 0 與負向加速度 a < 0');
        } else if (!turnAtFour) {
          const curTurn =
            obs.turnBackTimeS !== null ? `${obs.turnBackTimeS.toFixed(2)} s` : '—';
          missing.push(
            `目前折返時刻為 ${curTurn}，請調整使 -v₀ / a = 4.0 s（如 v₀ = +8.0 m/s、a = -2.0 m/s²）`,
          );
        }
        if (!visualOk) {
          missing.push('請開啟「顯示切線斜率」或「顯示圖下面積」檢視運動學關係');
        }
        return {
          passed: false,
          scoreRatio: doneSteps / 3,
          feedback: `尚待完成：${missing.join('；')}。`,
        };
      }

      return {
        passed: true,
        scoreRatio: 1,
        feedback: `過關！設定 v₀ = +${obs.initialVelocityMps.toFixed(1)} m/s、a = ${obs.accelerationMps2.toFixed(1)} m/s²，小車準確於 t = 4.00 s 達 v = 0 折返點，並同步檢視運動學圖表特徵。`,
      };
    },
  },
] as const;

export function evaluateM11Mission(
  missionId: M11MissionId,
  state: M11MissionRuntimeState,
): MissionCheckResult {
  const found = M11_MISSIONS.find((m) => m.id === missionId);
  if (!found) {
    throw new Error(`Unknown M11 mission id: ${missionId}`);
  }
  return found.evaluate(state);
}
