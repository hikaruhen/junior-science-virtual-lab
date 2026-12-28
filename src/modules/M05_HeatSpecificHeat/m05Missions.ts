/**
 * M05 熱學、比熱與熱傳播實驗室 — 3 題過關任務定義與純邏輯判分引擎（零 React / DOM 依賴）
 */
import type { MissionCheckResult, MissionDefinition } from '../../types/simulation';
import type { M05SubExperimentId } from './M05Module';
import type { SubExpHeatTransferObservation } from './SubExpHeatTransfer';
import type { SubExpPhaseChangeObservation } from './SubExpPhaseChange';
import type { SubExpSpecificHeatObservation } from './SubExpSpecificHeat';
import type { SubExpThermalEquilibriumObservation } from './SubExpThermalEquilibrium';

export type M05MissionId = 'M05-T1' | 'M05-T2' | 'M05-T3';

export type M05LatentReasonChoice =
  | 'latent_break_bonds'
  | 'heat_stopped'
  | 'specific_heat_zero';

export type M05TransferClassifyChoice = 'conduction' | 'convection' | 'radiation';

export interface M05MissionRuntimeState {
  specificHeatObs: SubExpSpecificHeatObservation | null;
  t1SpecificHeatInput: string;
  thermalEqObs: SubExpThermalEquilibriumObservation | null;
  phaseChangeObs: SubExpPhaseChangeObservation | null;
  heatTransferObs: SubExpHeatTransferObservation | null;
  t3LatentReason: M05LatentReasonChoice | null;
  t3ScenarioConduction: M05TransferClassifyChoice | null;
  t3ScenarioConvection: M05TransferClassifyChoice | null;
  t3ScenarioRadiation: M05TransferClassifyChoice | null;
}

export function createInitialM05MissionState(): M05MissionRuntimeState {
  return {
    specificHeatObs: null,
    t1SpecificHeatInput: '',
    thermalEqObs: null,
    phaseChangeObs: null,
    heatTransferObs: null,
    t3LatentReason: null,
    t3ScenarioConduction: null,
    t3ScenarioConvection: null,
    t3ScenarioRadiation: null,
  };
}

export interface M05MissionSpec extends MissionDefinition<M05MissionRuntimeState> {
  id: M05MissionId;
  recommendedSubExp: M05SubExperimentId;
  evaluate: (state: M05MissionRuntimeState) => MissionCheckResult;
}

function parseFiniteNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^[+-]?\d+(\.\d+)?$/.test(trimmed)) {
    return null;
  }
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

export const M05_MISSIONS: readonly M05MissionSpec[] = [
  {
    id: 'M05-T1',
    moduleId: 'M05',
    order: 1,
    title: '推算未知液體 X 比熱',
    prompt:
      '前往「子實驗 1」，將甲、乙兩杯設為「純水」與「未知液體 X」並點火加熱，觀察同屏 T-t 升溫斜率比，推算未知液體 X 的比熱（cal/(g·°C)）。',
    targetSummary: '比較純水與未知液體 X 之等熱源斜率比，推算出未知液體 X 比熱為 0.50 cal/(g·°C)',
    recommendedSubExp: 'sub1_specific_heat',
    hints: [
      '等熱源加熱時 m₁·s₁·(ΔT₁/t) = m₂·s₂·(ΔT₂/t)，同質量下斜率與比熱成反比。',
      '點擊「水 vs 未知 X」預設後，直接點擊舞台上的「點火加熱」或上方控制列「播放／單步」，觀察未知液體 X 的斜率為純水的 2 倍，故比熱為 0.50 cal/(g·°C)。',
    ],
    evaluate: (state) => {
      const obs = state.specificHeatObs;
      if (!obs) {
        return {
          passed: false,
          scoreRatio: 0,
          feedback: '尚未取得子實驗 1 數據，請先切換至「子實驗 1」進行雙杯加熱比較。',
        };
      }

      const hasWaterAndUnknown =
        (obs.cupASubstanceId === 'water' && obs.cupBSubstanceId === 'unknown_x') ||
        (obs.cupASubstanceId === 'unknown_x' && obs.cupBSubstanceId === 'water');

      if (!hasWaterAndUnknown) {
        return {
          passed: false,
          scoreRatio: 0.2,
          feedback: '請在子實驗 1 將兩杯物質分別設為「純水」與「未知液體 X」（可直接點擊「水 vs 未知 X」預設）。',
        };
      }

      if (obs.powerCalPerSec <= 0 || obs.elapsedTimeSec < 1.5 || obs.absorbedHeatCal < 20) {
        return {
          passed: false,
          scoreRatio: 0.45,
          feedback: '已選取純水與未知液體 X！請點燃熱源持續加熱至少約 2 秒，觀察雙杯實際升溫斜率後再提交。',
        };
      }

      const typedVal = parseFiniteNumber(state.t1SpecificHeatInput);
      if (typedVal === null) {
        return {
          passed: false,
          scoreRatio: 0.7,
          feedback: '已完成加熱觀測！請依據雙杯斜率比，於下方輸入框填寫推算出的未知液體 X 比熱數值後送出。',
        };
      }

      if (Math.abs(typedVal - 0.5) <= 0.03) {
        return {
          passed: true,
          scoreRatio: 1,
          feedback:
            '過關！在相同熱源與質量下，未知液體 X 升溫斜率為純水的 2 倍，成功推算出比熱 s = 0.50 cal/(g·°C)。',
        };
      }

      return {
        passed: false,
        scoreRatio: 0.7,
        feedback: `本次提交的比熱 ${typedVal} cal/(g·°C) 與實測斜率比不符，請重新計算後再送出。`,
      };
    },
  },
  {
    id: 'M05-T2',
    moduleId: 'M05',
    order: 2,
    title: '調配 45.0°C 絕熱平衡',
    prompt:
      '前往「子實驗 2」，蓋上「絕熱杯蓋」，調整冷熱純水質量與初溫比例，並將熱水倒入冷水杯混合，使平衡末溫精準達到 45.0°C（±0.5°C）。',
    targetSummary: '於絕熱理想杯調配冷熱純水比例並實際倒入混合，平衡末溫落於 44.5°C–45.5°C',
    recommendedSubExp: 'sub2_thermal_equilibrium',
    hints: [
      '絕熱冷熱水混合遵守 m熱·(T熱 - 45) = m冷·(45 - T冷)。',
      '例如維持熱水 100 g（80°C），把冷水調成 140 g（20°C）（80×100 + 20×140 = 10800，除以 240 g 恰好為 45.00°C），再將熱水拖入量熱杯傾倒混合即可過關。',
    ],
    evaluate: (state) => {
      const obs = state.thermalEqObs;
      if (!obs) {
        return {
          passed: false,
          scoreRatio: 0,
          feedback: '尚未前往「子實驗 2」！請切換至冷熱混合量熱器實驗台。',
        };
      }

      if (obs.cupMode !== 'adiabatic') {
        return {
          passed: false,
          scoreRatio: 0.2,
          feedback: '目前杯蓋為掀開狀態（散熱杯），請先點擊蓋上「絕熱杯蓋」進行絕熱比例調配。',
        };
      }

      if (obs.body1SubstanceId !== 'water' || obs.body2SubstanceId !== 'water') {
        return {
          passed: false,
          scoreRatio: 0.3,
          feedback: '請將兩樣本皆選為「純水」進行冷水與熱水混合。',
        };
      }

      if (Math.abs(obs.body1InitialTempC - obs.body2InitialTempC) < 5) {
        return {
          passed: false,
          scoreRatio: 0.4,
          feedback: '請設定一高溫熱水與一低溫冷水（兩者初溫差須至少 5°C）進行混合調配。',
        };
      }

      const diffFromTarget = Math.abs(obs.adiabaticEquilibriumTempC - 45.0);
      if (diffFromTarget > 0.5) {
        return {
          passed: false,
          scoreRatio: 0.55,
          feedback: `目前絕熱平衡末溫為 ${obs.adiabaticEquilibriumTempC.toFixed(2)}°C，尚未達目標 45.0°C（±0.5°C）。請調整冷水或熱水質量／初溫比例。`,
        };
      }

      if (obs.elapsedTimeSec <= 0) {
        return {
          passed: false,
          scoreRatio: 0.75,
          feedback: '冷熱水配比正確！請將熱水杯拖進量熱杯（或點擊「倒入熱水混合」）並等待兩者達成熱平衡。',
        };
      }

      const tempDiff = Math.abs(obs.body1CurrentTempC - obs.body2CurrentTempC);
      const measuredDiffFromTarget = Math.abs(obs.body2CurrentTempC - 45.0);
      if (tempDiff > 0.5 || measuredDiffFromTarget > 0.5) {
        return {
          passed: false,
          scoreRatio: 0.85,
          feedback: `配比正確，但尚未達成實測熱平衡（目前高溫 ${obs.body1CurrentTempC.toFixed(1)}°C、冷水 ${obs.body2CurrentTempC.toFixed(1)}°C，溫差 ${tempDiff.toFixed(1)}°C）。請繼續混合至兩者溫差 ≤ 0.5°C 且實測末溫達 45.0±0.5°C！`,
        };
      }

      return {
        passed: true,
        scoreRatio: 1,
        feedback: `過關！在絕熱理想杯中將 ${obs.body1MassG} g (${obs.body1InitialTempC}°C) 與 ${obs.body2MassG} g (${obs.body2InitialTempC}°C) 純水混合至熱平衡，實測末溫 ${obs.body2CurrentTempC.toFixed(2)}°C 精準落於 45.0±0.5°C。`,
      };
    },
  },
  {
    id: 'M05-T3',
    moduleId: 'M05',
    order: 3,
    title: '潛熱實測與熱傳播辨識',
    prompt:
      '於「子實驗 3」實測觀察 0°C 與 100°C 潛熱平台，並於「子實驗 4」親手實作熱傳播實驗（任測 1 項以上），再回答微觀原因與 3 項生活情境分類。',
    targetSummary: '實測 0°C/100°C 相變平台與子實驗 4 熱傳播互動，並答對微觀原因與三方式分類',
    recommendedSubExp: 'sub3_phase_change',
    hints: [
      '在子實驗 3 點擊「0°C 熔化」與「100°C 汽化」（或拖曳相變曲線游標）觀察冰塊融化與沸騰；再到子實驗 4 體驗金屬棒賽跑、對流滴墨水或紅外線輻射燈。',
      '吸熱不升溫是因為熱量轉為破壞分子間束縛與拉開距離，平均動能暫不增加；情境分別為：熱湯金屬湯匙→傳導、冷氣上方／電暖器下方→對流、太陽光穿過太空→輻射。',
    ],
    evaluate: (state) => {
      const phaseObs = state.phaseChangeObs;
      if (!phaseObs || !phaseObs.visitedMeltingPlateau || !phaseObs.visitedBoilingPlateau) {
        const missing: string[] = [];
        if (!phaseObs?.visitedMeltingPlateau) missing.push('0°C 固液共存');
        if (!phaseObs?.visitedBoilingPlateau) missing.push('100°C 液氣共存');
        return {
          passed: false,
          scoreRatio: phaseObs?.visitedMeltingPlateau || phaseObs?.visitedBoilingPlateau ? 0.2 : 0,
          feedback: `請先前往「子實驗 3」操作加熱或拖曳相變曲線，實際觀察「${missing.join('」與「')}」平台！`,
        };
      }

      const transferObs = state.heatTransferObs;
      const transferPracticed =
        transferObs !== null &&
        (transferObs.conductionWaxDroppedCount > 0 ||
          transferObs.convectionDyeDropsCount > 0 ||
          transferObs.radiationLampTested);

      if (!transferPracticed) {
        return {
          passed: false,
          scoreRatio: 0.4,
          feedback:
            '已完成三態潛熱觀察！請再前往「子實驗 4」親手實作任一熱傳播實驗（點火讓蠟珠掉落、滴入對流墨水、或開啟紅外線燈）。',
        };
      }

      if (state.t3LatentReason !== 'latent_break_bonds') {
        return {
          passed: false,
          scoreRatio: 0.6,
          feedback:
            state.t3LatentReason === null
              ? '已完成實測觀察！請選擇 0°C 與 100°C 吸熱不升溫的正確微觀原因。'
              : '微觀原因尚不正確：相變期間熱源仍持續供熱，熱量主要用來改變分子排列與克服束縛，而非增加平均動能。',
        };
      }

      const cOk = state.t3ScenarioConduction === 'conduction';
      const vOk = state.t3ScenarioConvection === 'convection';
      const rOk = state.t3ScenarioRadiation === 'radiation';
      if (!cOk || !vOk || !rOk) {
        return {
          passed: false,
          scoreRatio: 0.8,
          feedback: '微觀原因正確！請再核對下方 3 項生活情境的傳導／對流／輻射分類。',
        };
      }

      return {
        passed: true,
        scoreRatio: 1,
        feedback:
          '過關！已親手實測水的三態潛熱平台與熱傳播現象，並正確分辨傳導、對流與輻射。',
      };
    },
  },
] as const;

export function evaluateM05Mission(
  missionId: M05MissionId,
  state: M05MissionRuntimeState,
): MissionCheckResult {
  const found = M05_MISSIONS.find((m) => m.id === missionId);
  if (!found) {
    throw new Error(`Unknown M05 mission id: ${missionId}`);
  }
  return found.evaluate(state);
}
