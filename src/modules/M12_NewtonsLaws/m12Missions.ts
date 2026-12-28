/**
 * M12 牛頓三大運動定律工作站 — 3 題過關任務定義與純邏輯判分引擎（零 React / DOM 依賴）
 */
import type { MissionCheckResult, MissionDefinition } from '../../types/simulation';
import type { M12SubExperimentId } from './M12Module';
import type { SubExpNewtonsFirstLawObservation } from './SubExpNewtonsFirstLaw';
import type { SubExpNewtonsSecondLawObservation } from './SubExpNewtonsSecondLaw';
import type { SubExpElevatorWeightObservation } from './SubExpElevatorWeight';
import type { SubExpNewtonsThirdLawObservation } from './SubExpNewtonsThirdLaw';

export type M12MissionId = 'M12-T1' | 'M12-T2' | 'M12-T3';

export interface M12MissionRuntimeState {
  firstLawObs: SubExpNewtonsFirstLawObservation | null;
  secondLawObs: SubExpNewtonsSecondLawObservation | null;
  elevatorObs: SubExpElevatorWeightObservation | null;
  thirdLawObs: SubExpNewtonsThirdLawObservation | null;
}

export function createInitialM12MissionState(): M12MissionRuntimeState {
  return {
    firstLawObs: null,
    secondLawObs: null,
    elevatorObs: null,
    thirdLawObs: null,
  };
}

export interface M12MissionSpec extends MissionDefinition<M12MissionRuntimeState> {
  id: M12MissionId;
  recommendedSubExp: M12SubExperimentId;
  evaluate: (state: M12MissionRuntimeState) => MissionCheckResult;
}

export const M12_MISSIONS: readonly M12MissionSpec[] = [
  {
    id: 'M12-T1',
    moduleId: 'M12',
    order: 1,
    title: '固定總質量驗證 a-F 正比',
    prompt:
      '於「子實驗 2」在「① 固定總質量 (M+m = 1.00 kg)」模式下移轉砝碼，採集至少 3 組不同拉力數據點，驗證加速度 a 與拉力 F 成過原點正比直線（R² ≥ 0.99）。',
    targetSummary: '固定系統總質量採集 ≥ 3 組不同拉力，驗證 a-F 過原點正比直線',
    recommendedSubExp: 'sub2_second_law',
    hints: [
      '先點擊「採集本組數據」記錄第 1 組（預設吊盤 1 枚砝碼 0.98 N）。',
      '點擊「移轉 1 枚至吊盤」改變拉力至 1.96 N、2.94 N 並各採集 1 次（系統總質量保持 1.00 kg 不變），累積 3 組即可驗證通過。',
    ],
    evaluate: (state) => {
      const obs = state.secondLawObs;
      if (!obs) {
        return {
          passed: false,
          scoreRatio: 0,
          feedback: '尚未偵測到子實驗 2 滑車實驗數據，請先前往子實驗 2 採集數據。',
        };
      }

      const countOk = obs.fixedTotalMassTrialCount >= 3;
      const originOk = obs.fixedTotalMassPassesOrigin;
      const doneSteps =
        Math.min(obs.fixedTotalMassTrialCount, 3) / 3 * 0.7 +
        (originOk ? 0.3 : 0);

      if (!countOk || !originOk) {
        const missing: string[] = [];
        if (!countOk) {
          missing.push(
            `目前「固定總質量」已採集 ${obs.fixedTotalMassTrialCount} / 3 組不同拉力數據`,
          );
        }
        if (!originOk) {
          missing.push('尚未形成 R² ≥ 0.99 之過原點正比直線（請採集 3 組以上不同拉力）');
        }
        return {
          passed: false,
          scoreRatio: doneSteps,
          feedback: `尚待完成：${missing.join('；')}。`,
        };
      }

      return {
        passed: true,
        scoreRatio: 1,
        feedback: `過關！於固定總質量 (M+m = 1.00 kg) 下完成 ${obs.fixedTotalMassTrialCount} 組拉力採集，驗證 a-F 通過原點直線關係（R² ≥ 0.99，a ∝ F）。`,
      };
    },
  },
  {
    id: 'M12-T2',
    moduleId: 'M12',
    order: 2,
    title: '電梯減重視重調校',
    prompt:
      '於「子實驗 3」設定 60 kg 乘客之電梯加速度 a，使體重計讀數精準達到 48.0 kgw（允許誤差 ±0.5 kgw）。',
    targetSummary: '60 kg 乘客在減重狀態下體重計視重達 48.0 ± 0.5 kgw',
    recommendedSubExp: 'sub3_elevator_apparent_weight',
    hints: [
      '目標視重 48.0 kgw 小於靜止實重 60 kgw（減重狀態），想一想電梯加速度 a 應為正值（向上加速）還是負值（向下加速）？',
      '利用 N - W = m·a（其中 N = 48.0 × 9.8 N、W = 60 × 9.8 N），求算所需的電梯加速度 a。',
      '由 N - W = ma 得 (48.0 - 60) × 9.8 = 60a，解出 a = -1.96 m/s²；將加速度調至約 -1.96 m/s² 即可過關。',
    ],
    evaluate: (state) => {
      const obs = state.elevatorObs;
      if (!obs) {
        return {
          passed: false,
          scoreRatio: 0,
          feedback: '尚未讀取到子實驗 3 電梯視重狀態，請先前往子實驗 3 進行調校。',
        };
      }

      const massOk = Math.abs(obs.massKg - 60) <= 0.1;
      const readingOk =
        obs.analysis.isValid &&
        Math.abs(obs.analysis.apparentMassKgw - 48.0) <= 0.5;
      const regimeOk = obs.analysis.regime === 'lighter';

      const doneSteps =
        (massOk ? 1 : 0) + (readingOk ? 1 : 0) + (regimeOk ? 1 : 0);

      if (!massOk || !readingOk || !regimeOk) {
        const missing: string[] = [];
        if (!massOk) {
          missing.push(`目前乘客質量為 ${obs.massKg} kg，請設為 60 kg`);
        }
        if (!regimeOk) {
          missing.push('請設定負加速度 (a < 0) 使電梯處於減重狀態 (N < W)');
        }
        if (!readingOk) {
          const curRead = obs.analysis.isValid
            ? `${obs.analysis.apparentMassKgw.toFixed(1)} kgw`
            : '—';
          missing.push(
            `目前體重計視重為 ${curRead}，目標須為 48.0 ± 0.5 kgw（提示：須處於減重狀態，使視重小於 60 kgw）`,
          );
        }
        return {
          passed: false,
          scoreRatio: doneSteps / 3,
          feedback: `尚待調整：${missing.join('；')}。`,
        };
      }

      return {
        passed: true,
        scoreRatio: 1,
        feedback: `過關！60 kg 乘客於電梯加速度 a = ${obs.elevatorAccelUpMps2.toFixed(2)} m/s²（減重狀態）時，體重計視重精準為 ${obs.analysis.apparentMassKgw.toFixed(1)} kgw（${obs.analysis.apparentWeightN.toFixed(1)} N）。`,
      };
    },
  },
  {
    id: 'M12-T3',
    moduleId: 'M12',
    order: 3,
    title: '冰面互推驗證作用力與加速度比',
    prompt:
      '於「子實驗 4」切換至「② 無摩擦冰面互推」，設定甲、乙質量比為 1:3（例如甲 30 kg、乙 90 kg）並點擊「執行互推」，驗證兩人受力比為 1:1 且加速度大小比為 3:1。',
    targetSummary: '冰面互推質量比 1:3 並執行互推，驗證受力比 1:1、加速度比 3:1',
    recommendedSubExp: 'sub4_third_law',
    hints: [
      '在子實驗 4 點擊「② 無摩擦冰面互推」，可選擇「1:3 (30:90)」快選或自行調整甲 30 kg、乙 90 kg。',
      '設定完成後務必點擊「執行互推」讓甲、乙實際推開滑行，再送出驗證。',
    ],
    evaluate: (state) => {
      const obs = state.thirdLawObs;
      if (!obs) {
        return {
          passed: false,
          scoreRatio: 0,
          feedback: '尚未讀取到子實驗 4 實驗數據，請先前往子實驗 4 冰面互推操作。',
        };
      }

      const validPush = obs.iceResult.isValid && obs.icePushForceN > 0;
      const ratioAtoB = obs.iceMassBKg / obs.iceMassAKg;
      const massRatioOk = validPush && Math.abs(ratioAtoB - 3) <= 0.02;
      const executedOk = obs.iceHasExecutedPush && obs.iceSimTimeS > 0;
      const physicsOk =
        validPush &&
        obs.iceResult.forceMagnitudeRatioAtoB === 1 &&
        obs.iceResult.accelMagnitudeRatioAtoB !== null &&
        Math.abs(obs.iceResult.accelMagnitudeRatioAtoB - 3) <= 0.02;

      const doneSteps =
        (massRatioOk ? 1 : 0) + (executedOk ? 1 : 0) + (physicsOk ? 1 : 0);

      if (!massRatioOk || !executedOk || !physicsOk) {
        const missing: string[] = [];
        if (!massRatioOk) {
          missing.push(
            `目前甲 ${obs.iceMassAKg} kg、乙 ${obs.iceMassBKg} kg，請將甲：乙質量比設為 1:3（如 30 kg vs 90 kg）`,
          );
        }
        if (!executedOk) {
          missing.push('請點擊「執行互推」實際啟動互推與滑行');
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
        feedback: `過關！甲 (${obs.iceMassAKg} kg) 與乙 (${obs.iceMassBKg} kg) 質量比 1:3，互推時兩人受力大小比恆為 1:1（${obs.icePushForceN} N），加速度大小比為 ${obs.iceResult.accelMagnitudeRatioAtoB?.toFixed(2)}:1（|aₐ|=${Math.abs(obs.iceResult.accelAMps2).toFixed(2)} m/s²、|aᵦ|=${Math.abs(obs.iceResult.accelBMps2).toFixed(2)} m/s²）。`,
      };
    },
  },
] as const;

export function evaluateM12Mission(
  missionId: M12MissionId,
  state: M12MissionRuntimeState,
): MissionCheckResult {
  const found = M12_MISSIONS.find((m) => m.id === missionId);
  if (!found) {
    throw new Error(`Unknown M12 mission id: ${missionId}`);
  }
  return found.evaluate(state);
}
