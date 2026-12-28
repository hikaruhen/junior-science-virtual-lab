/**
 * M01 基礎測量與密度實驗室 — 3 題過關任務定義與純邏輯判分引擎（零 React / DOM 依賴）
 */
import type { MissionCheckResult, MissionDefinition } from '../../types/simulation';
import {
  getM01MaterialById,
  matchMaterialByDensity,
  type DisplacementMethod,
  type M01MaterialId,
} from './m01Engine';
import type { M01SubExperimentId } from './M01Module';

export type M01MissionId = 'M01-T1' | 'M01-T2' | 'M01-T3';

export interface M01DensityObservation {
  id: string;
  materialId: M01MaterialId;
  materialName: string;
  isUnknown: boolean;
  massG: number;
  volumeCm3: number;
  measuredDensityGCm3: number;
  method: DisplacementMethod;
  /** 是否為有效的完全沒入體積測量（浮體不可用直接排水法） */
  isValidFullImmersion: boolean;
}

export interface M01MissionRuntimeState {
  rulerVerified: boolean;
  cylinderVerified: boolean;
  zeroed: boolean;
  weighed: boolean;
  densityObservations: readonly M01DensityObservation[];
  /** 任務 2 學生作答欄位 */
  t2TargetUnknownId: 'unknown_a' | 'unknown_b';
  t2DensityInput: string;
  t2GuessedMaterialId: string;
  /** 任務 3 學生作答欄位 */
  t3VolumeInput: string;
  t3DensityInput: string;
}

export function createInitialM01MissionState(): M01MissionRuntimeState {
  return {
    rulerVerified: false,
    cylinderVerified: false,
    zeroed: false,
    weighed: false,
    densityObservations: [],
    t2TargetUnknownId: 'unknown_a',
    t2DensityInput: '',
    t2GuessedMaterialId: '',
    t3VolumeInput: '',
    t3DensityInput: '',
  };
}

export interface M01MissionSpec extends MissionDefinition<M01MissionRuntimeState> {
  id: M01MissionId;
  recommendedSubExp: M01SubExperimentId;
  evaluate: (state: M01MissionRuntimeState) => MissionCheckResult;
}

function parseFiniteNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^[+-]?\d+(\.\d+)?$/.test(trimmed)) {
    return null;
  }
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

export const M01_MISSIONS: readonly M01MissionSpec[] = [
  {
    id: 'M01-T1',
    moduleId: 'M01',
    order: 1,
    title: '刻度與凹液面估計值判讀',
    prompt:
      '前往「子實驗 1」，分別完成一次直尺刻度（含 1 位估計值）與量筒平視凹液面最低處的判讀驗證。',
    targetSummary: '直尺與量筒平視讀數雙雙通過檢核（估計位數正確）',
    recommendedSubExp: 'sub1_scale_reading',
    hints: [
      '直尺最小刻度為 0.1 cm 時須記至小數第 2 位；1 cm 時記至小數第 1 位。',
      '量筒必須先切回「平視」，對準凹液面中央最低處讀取。',
    ],
    evaluate: (state) => {
      if (state.rulerVerified && state.cylinderVerified) {
        return {
          passed: true,
          scoreRatio: 1,
          feedback:
            '過關！你已掌握最小刻度下一位估計值規則，並能避免量筒俯視／仰視造成的視差誤差。',
        };
      }
      const missing: string[] = [];
      if (!state.rulerVerified) missing.push('1A 直尺刻度判讀');
      if (!state.cylinderVerified) missing.push('1B 量筒平視凹液面判讀');
      return {
        passed: false,
        scoreRatio: (state.rulerVerified ? 0.5 : 0) + (state.cylinderVerified ? 0.5 : 0),
        feedback: `尚未完成：${missing.join('、')}。請切至「子實驗 1」輸入讀數並按下「檢驗讀數」。`,
        hint: state.rulerVerified
          ? '記得在「1B 量筒」切換為平視並提交正確估計位數的體積。'
          : '先在「1A 直尺」對齊物體右端點，輸入準確值＋1 位估計值。',
      };
    },
  },
  {
    id: 'M01-T2',
    moduleId: 'M01',
    order: 2,
    title: '未知金屬塊密度量測與材質鑑別',
    prompt:
      '前往「子實驗 3」，選定未知金屬 A 或 B，以天平與排水法量測並記錄 (V, M) 數據點，再輸入測得密度與正確材質名稱。',
    targetSummary: '完成未知金屬量測記錄，並算出正確密度與對應材質',
    recommendedSubExp: 'sub3_density',
    hints: [
      '先在子實驗 3 點選「未知金屬 A」或「未知金屬 B」，讀取質量 M 與排水體積 V，按下「記錄 (V, M) 至數據表」。',
      '利用公式 D = M / V 計算密度後，對照鐵 (7.9)、鋁 (2.7)、銅 (8.9) 選出真實材質。',
    ],
    evaluate: (state) => {
      const targetMat = getM01MaterialById(state.t2TargetUnknownId);
      const hasRecordedTarget = state.densityObservations.some(
        (obs) => obs.materialId === state.t2TargetUnknownId && obs.isValidFullImmersion,
      );

      if (!hasRecordedTarget) {
        return {
          passed: false,
          scoreRatio: 0,
          feedback: `尚未記錄「${targetMat.name}」的 (V, M) 實測數據！請先到「子實驗 3」選取 ${targetMat.name} 並點擊「記錄 (V, M) 至數據表」。`,
          hint: '完成量測記錄後，再回來填入算出的密度並選出對應材質。',
        };
      }

      const densityInput = parseFiniteNumber(state.t2DensityInput);
      if (densityInput === null || densityInput <= 0) {
        return {
          passed: false,
          scoreRatio: 0.35,
          feedback: '請輸入有效的正數密度值（單位 g/cm³，例如 2.70 或 8.90）。',
        };
      }

      const expectedDensity = targetMat.densityGCm3;
      const densityCorrect = Math.abs(densityInput - expectedDensity) <= 0.05;
      const expectedMaterial =
        targetMat.actualMaterialId ?? matchMaterialByDensity(expectedDensity)?.id ?? '';
      const materialCorrect = state.t2GuessedMaterialId === expectedMaterial;

      if (densityCorrect && materialCorrect) {
        const matchedName = getM01MaterialById(expectedMaterial as M01MaterialId).name;
        return {
          passed: true,
          scoreRatio: 1,
          feedback: `過關！你的答案 ${densityInput.toFixed(2)} g/cm³ 與參考密度 ${expectedDensity.toFixed(2)} g/cm³ 吻合，正確鑑別為「${matchedName}」。`,
        };
      }

      if (!densityCorrect) {
        return {
          passed: false,
          scoreRatio: 0.5,
          feedback: `密度計算尚有落差（你的輸入：${densityInput.toFixed(2)} g/cm³，需在參考值 ±0.05 g/cm³ 內）：請依子實驗 3 記錄的質量與體積重算 D = M ÷ V。`,
          hint: `參考關係：D = 質量 (g) ÷ 體積 (cm³)。`,
        };
      }

      return {
        passed: false,
        scoreRatio: 0.75,
        feedback: `密度計算正確（${densityInput.toFixed(2)} g/cm³），但材質鑑別有誤，請對照密度表再選一次。`,
        hint: '鐵 7.90、鋁 2.70、銅 8.90 g/cm³。',
      };
    },
  },
  {
    id: 'M01-T3',
    moduleId: 'M01',
    order: 3,
    title: '漂浮木塊體積與密度測定',
    prompt:
      '前往「子實驗 3」，選取「木塊」並啟用「壓入細針法」或「重錘法」測得完全沒入的真實體積與密度，記錄數據後填入結果。',
    targetSummary: '以壓入細針法或重錘法測得木塊真實體積與密度 (約 0.60 g/cm³)',
    recommendedSubExp: 'sub3_density',
    hints: [
      '木塊密度小於水會漂浮！若直接投入水中，僅能測到部分浸入體積，無法得出真實體積。',
      '請在子實驗 3 將排水方式切換為「壓入細針法」或「重錘法」，記錄 (V, M) 數據後填入體積與密度。',
    ],
    evaluate: (state) => {
      const woodObs = state.densityObservations.filter((obs) => obs.materialId === 'wood');
      if (woodObs.length === 0) {
        return {
          passed: false,
          scoreRatio: 0,
          feedback: '尚未記錄「木塊」的排水法數據！請前往「子實驗 3」選取木塊並進行排水法量測。',
        };
      }

      const validWoodObs = woodObs.filter(
        (obs) =>
          obs.isValidFullImmersion &&
          (obs.method === 'needle' || obs.method === 'sinker'),
      );

      if (validWoodObs.length === 0) {
        return {
          passed: false,
          scoreRatio: 0.25,
          feedback:
            '偵測到你僅使用「直接投入」測量木塊！木塊會浮在水面造成體積低估誤差，請切換為「壓入細針法」或「重錘法」再記錄一次。',
          hint: '按下「壓入細針法」或「重錘法」讓木塊完全沒入水中，再按「記錄 (V, M) 至數據表」。',
        };
      }

      const latestValid = validWoodObs[validWoodObs.length - 1];
      const volInput = parseFiniteNumber(state.t3VolumeInput);
      const densityInput = parseFiniteNumber(state.t3DensityInput);

      if (volInput === null || densityInput === null) {
        return {
          passed: false,
          scoreRatio: 0.5,
          feedback: '已完成木塊完全沒入量測，請將測得的木塊體積 (cm³) 與密度 (g/cm³) 填入作答欄。',
        };
      }

      const computedRefDensity =
        latestValid.volumeCm3 > 0 ? latestValid.massG / latestValid.volumeCm3 : 0.6;
      const volOk = Math.abs(volInput - latestValid.volumeCm3) <= 0.5;
      const densityOk = Math.abs(densityInput - computedRefDensity) <= 0.02;

      if (volOk && densityOk) {
        return {
          passed: true,
          scoreRatio: 1,
          feedback: `過關！你利用${latestValid.method === 'needle' ? '壓入細針法' : '重錘法'}提交體積 ${volInput.toFixed(1)} cm³、密度 ${densityInput.toFixed(2)} g/cm³（參考值 ${latestValid.volumeCm3.toFixed(1)} cm³、${computedRefDensity.toFixed(2)} g/cm³ < 水 1.00，故漂浮）。`,
        };
      }

      return {
        passed: false,
        scoreRatio: 0.65,
        feedback: `計算誤差超出容許範圍（你的輸入：體積 ${volInput.toFixed(1)} cm³、密度 ${densityInput.toFixed(2)} g/cm³；由記錄數據推算參考值：體積 ${latestValid.volumeCm3.toFixed(1)} cm³、密度 ${computedRefDensity.toFixed(2)} g/cm³，容差 ±0.02 g/cm³）。`,
      };
    },
  },
] as const;

export function getM01MissionById(id: M01MissionId): M01MissionSpec {
  const found = M01_MISSIONS.find((m) => m.id === id);
  if (!found) {
    throw new Error(`Unknown M01 mission id: ${id}`);
  }
  return found;
}

export function evaluateM01Mission(
  id: M01MissionId,
  state: M01MissionRuntimeState,
): MissionCheckResult {
  return getM01MissionById(id).evaluate(state);
}
