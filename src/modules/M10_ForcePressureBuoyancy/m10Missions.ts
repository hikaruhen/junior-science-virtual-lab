import type { MissionCheckResult } from '../../types/simulation';
import type { M10SubExperimentId } from './M10Module';
import type { SubExpBuoyancyObservation } from './SubExpBuoyancy';
import type { SubExpFrictionObservation } from './SubExpFriction';
import type { SubExpHookeEquilibriumObservation } from './SubExpHookeEquilibrium';
import type { SubExpPressureObservation } from './SubExpPressure';

export type M10MissionId = 'M10-T1' | 'M10-T2' | 'M10-T3';

export interface M10MissionSpec {
  id: M10MissionId;
  order: number;
  title: string;
  prompt: string;
  recommendedSubExp: M10SubExperimentId;
  hints: readonly string[];
}

export interface M10MissionRuntimeState {
  hookeObs: SubExpHookeEquilibriumObservation | null;
  frictionObs: SubExpFrictionObservation | null;
  pressureObs: SubExpPressureObservation | null;
  buoyancyObs: SubExpBuoyancyObservation | null;
  /** 任務 1：已以未知彈簧完成至少 2 筆砝碼回歸並量測未知掛物 */
  t1UnknownSpringKMeasured: number | null;
  t1TrueSpringK: number | null;
  t1TrueUnknownWeightGf: number | null;
  t1UnknownObjectLoaded: boolean;
  t1SpringKInput: string;
  t1UnknownWeightInput: string;
  /** 任務 2：已完成木板寬窄面面積無關驗證 */
  t2WoodAreaInvarianceLatched: boolean;
  /** 任務 3：已達成潛水艇懸浮平衡 */
  t3SubmarineSuspendedLatched: boolean;
}

export function createInitialM10MissionState(): M10MissionRuntimeState {
  return {
    hookeObs: null,
    frictionObs: null,
    pressureObs: null,
    buoyancyObs: null,
    t1UnknownSpringKMeasured: null,
    t1TrueSpringK: null,
    t1TrueUnknownWeightGf: null,
    t1UnknownObjectLoaded: false,
    t1SpringKInput: '',
    t1UnknownWeightInput: '',
    t2WoodAreaInvarianceLatched: false,
    t3SubmarineSuspendedLatched: false,
  };
}

export const M10_MISSIONS: readonly M10MissionSpec[] = [
  {
    id: 'M10-T1',
    order: 1,
    title: '測定未知彈簧 k 並反推掛物重',
    prompt:
      '前往「子實驗 1」，選任一「未知彈簧」掛砝碼記錄至少 2 筆彈性限度內數據以求得常數 k，再改掛「未知掛物」由伸長量反推重量並填入 k 與物重。',
    recommendedSubExp: 'sub1_hooke_equilibrium',
    hints: [
      '例如選「未知彈簧甲」（真實 k = 25 gw/cm），掛不同砝碼按「記錄數據」至少 2 次，右側即自動擬合 k 值。',
      '接著切至「未知掛物」（例如未知掛物甲重 75 gw、伸長 3.00 cm），由 F = k × Δx 算出 25 × 3.00 = 75 gw！',
    ],
  },
  {
    id: 'M10-T2',
    order: 2,
    title: '驗證木板摩擦力與接觸面積無關',
    prompt:
      '前往「子實驗 2：摩擦力探究實驗室」，選擇「木板」材質，在相同正向力（相同砝碼數）下分別以「寬面平放」與「窄面側放」記錄數據，驗證面積不影響最大靜摩擦力與動摩擦力。',
    recommendedSubExp: 'sub2_friction',
    hints: [
      '保持「木板」材質與砝碼數不變，先於「寬面平放 (60 cm²)」按「記錄數據」，再切至「窄面側放 (30 cm²)」按「記錄數據」。',
      '觀察兩次記錄之最大靜摩擦力 fs,max 與動摩擦力 fk 完全相同，即可點擊檢核過關！',
    ],
  },
  {
    id: 'M10-T3',
    order: 3,
    title: '潛水艇排水配重達成水中懸浮',
    prompt:
      '前往「子實驗 4 → ② 潛水艇排水配重懸浮平衡」，調整壓載水艙注水量或外界液體密度，使潛水艇達成「剛好懸浮在水中央（B = W）」的力平衡狀態。',
    recommendedSubExp: 'sub4_buoyancy',
    hints: [
      '潛水艇體積固定為 200 cm³，在純水（D = 1.0 g/cm³）中最大浮力 B = 200 gw。',
      '空船質量為 120 g，因此將壓載水艙注水調至 80 g（總重 W = 200 gw = B），潛水艇就會平穩懸浮在水中央！',
    ],
  },
] as const;

export function evaluateM10Mission(
  missionId: M10MissionId,
  state: M10MissionRuntimeState,
): MissionCheckResult {
  if (missionId === 'M10-T1') {
    const obs = state.hookeObs;
    const trueK =
      obs?.isUnknownSpring
        ? obs.trueSpringConstantGfPerCm
        : state.t1TrueSpringK;
    const fittedK =
      obs?.isUnknownSpring && obs.fittedSpringConstantGfPerCm !== null
        ? obs.fittedSpringConstantGfPerCm
        : state.t1UnknownSpringKMeasured;
    const trueWeight =
      obs?.loadSource === 'unknown_object'
        ? obs.trueUnknownWeightGf
        : state.t1TrueUnknownWeightGf;
    const loadedUnknown =
      state.t1UnknownObjectLoaded ||
      Boolean(obs?.isUnknownSpring && obs.loadSource === 'unknown_object');

    if (trueK === null || fittedK === null) {
      return {
        passed: false,
        feedback:
          '請先於子實驗 1 切換至「未知彈簧（甲／乙／丙）」，並在彈性限度內掛載不同砝碼至少記錄 2 筆數據以求出 k 值。',
      };
    }
    if (!loadedUnknown || trueWeight === null) {
      return {
        passed: false,
        feedback:
          '已求得未知彈簧常數 k！接著請在同一彈簧切換掛載「未知掛物」量測其伸長量。',
      };
    }

    const inputK = Number.parseFloat(state.t1SpringKInput.trim());
    const inputW = Number.parseFloat(state.t1UnknownWeightInput.trim());
    if (!Number.isFinite(inputK) || !Number.isFinite(inputW)) {
      return {
        passed: false,
        feedback: '請輸入你測得的彈性常數 k (gw/cm) 與反推的未知掛物重量 (gw)。',
      };
    }

    const kOk = Math.abs(inputK - trueK) <= Math.max(1.2, trueK * 0.06);
    const wOk = Math.abs(inputW - trueWeight) <= Math.max(5, trueWeight * 0.06);
    if (kOk && wOk) {
      return {
        passed: true,
        feedback: `過關！已精準測定未知彈簧 k = ${trueK} gw/cm，並由 F = kΔx 反推未知掛物重量為 ${trueWeight} gw。`,
      };
    }

    return {
      passed: false,
      feedback: !kOk
        ? `輸入的彈性常數 k=${inputK} 偏離實測值（回歸約 ${fittedK.toFixed(1)} gw/cm），請重新核對斜率。`
        : `彈性常數 k 正確，但掛物重量 ${inputW} gw 偏離 F = k×Δx 推算值，請再檢查伸長量讀數。`,
    };
  }

  if (missionId === 'M10-T2') {
    const verified =
      state.t2WoodAreaInvarianceLatched ||
      Boolean(state.frictionObs?.hasVerifiedWoodAreaInvariance);
    if (verified) {
      return {
        passed: true,
        feedback:
          '過關！已於木板相同正向力下分別記錄寬面 (60 cm²) 與窄面 (30 cm²) 數據，成功驗證接觸面積不影響最大靜摩擦力與動摩擦力。',
      };
    }
    return {
      passed: false,
      feedback:
        '請前往子實驗 2 選擇「木板」材質，維持砝碼數不變，分別以「寬面平放」與「窄面側放」各按一次「記錄數據」。',
    };
  }

  // M10-T3
  const suspended =
    state.t3SubmarineSuspendedLatched ||
    Boolean(state.buoyancyObs?.submarineIsNeutrallySuspended);
  if (suspended) {
    return {
      passed: true,
      feedback:
        '過關！潛水艇總重與所受最大浮力已達平衡（B = W，平均密度等於外界液體密度），成功懸浮在水中央！',
    };
  }
  return {
    passed: false,
    feedback:
      '請前往子實驗 4 切換「② 潛水艇排水配重懸浮平衡」，調整壓載水艙注水量使總重 W 等於最大浮力 B（純水中總重 200 gw → 注水 80 g）。',
  };
}
