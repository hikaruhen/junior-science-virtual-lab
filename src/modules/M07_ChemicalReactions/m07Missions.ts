/**
 * M07 化學反應、質量守恆與氧化還原 — 3 題過關任務定義與純邏輯判分引擎（零 React / DOM 依賴）
 */
import { sortByOxygenActivity } from '../../engines/chemistryEngine';
import type { MissionCheckResult, MissionDefinition } from '../../types/simulation';
import type { M07SubExperimentId } from './M07Module';
import type {
  ActivityQuizElement,
  CombustionSampleId,
  RedoxDemoId,
} from './SubExpRedoxActivity';

export type M07MissionId = 'M07-T1' | 'M07-T2' | 'M07-T3';

export interface M07MissionRuntimeState {
  t1BeforeClosedGasMassG: number | null;
  t1AfterClosedGasMassG: number | null;
  t2BalancedEquationNames: string[];
  t3BurnedSamples: CombustionSampleId[];
  t3LitmusTestedSamples: CombustionSampleId[];
  t3RedoxDemosObserved: RedoxDemoId[];
  t3ActivityOrder: ActivityQuizElement[];
}

export function createInitialM07MissionState(): M07MissionRuntimeState {
  return {
    t1BeforeClosedGasMassG: null,
    t1AfterClosedGasMassG: null,
    t2BalancedEquationNames: [],
    t3BurnedSamples: [],
    t3LitmusTestedSamples: [],
    t3RedoxDemosObserved: [],
    t3ActivityOrder: [],
  };
}

export interface M07MissionSpec extends MissionDefinition<M07MissionRuntimeState> {
  id: M07MissionId;
  recommendedSubExp: M07SubExperimentId;
  evaluate: (state: M07MissionRuntimeState) => MissionCheckResult;
}

const EXPECTED_T3_ORDER = sortByOxygenActivity(['Mg', 'C', 'Zn', 'Cu']).sorted;

export function isM07T3OrderCorrect(order: readonly ActivityQuizElement[]): boolean {
  return (
    order.length === 4 &&
    EXPECTED_T3_ORDER.length === 4 &&
    order.every((sym, idx) => sym === EXPECTED_T3_ORDER[idx])
  );
}

export function isM07T3MetalsBurned(burned: readonly CombustionSampleId[]): boolean {
  return (
    burned.includes('Mg') &&
    burned.includes('Zn') &&
    burned.includes('Cu')
  );
}

export function isM07T3RedoxObserved(observed: readonly RedoxDemoId[]): boolean {
  return observed.includes('mg_co2') && observed.includes('c_cuo');
}

export const M07_MISSIONS: readonly M07MissionSpec[] = [
  {
    id: 'M07-T1',
    moduleId: 'M07',
    order: 1,
    title: '密閉產氣與質量守恆驗證',
    prompt:
      '於「子實驗 1」選擇「小蘇打粉＋稀鹽酸」並以「密閉容器」分別在反應前（0%）與反應完成（100%）按「記錄數據」，驗證產生氣體仍符合質量守恆。',
    targetSummary:
      '於密閉容器完成小蘇打粉＋稀鹽酸反應前後質量記錄，且前後總質量維持相等（100.00 g）',
    recommendedSubExp: 'sub1_mass',
    hints: [
      '在子實驗 1 確認上方選取「小蘇打粉＋稀鹽酸」與「密閉容器」，於 0% 時先點擊「記錄數據」。',
      '接著點擊上方控制列「播放」或「單步」等待反應進度達 100%，再點擊一次「記錄數據」後按「送出驗證」。',
    ],
    evaluate: (state) => {
      const hasBefore = state.t1BeforeClosedGasMassG !== null;
      const hasAfter = state.t1AfterClosedGasMassG !== null;

      if (!hasBefore && !hasAfter) {
        return {
          passed: false,
          scoreRatio: 0,
          feedback:
            '請先在子實驗 1 選取「小蘇打粉＋稀鹽酸」與「密閉容器」，於 0% 及 100% 各按一次「記錄數據」。',
        };
      }
      if (!hasBefore) {
        return {
          passed: false,
          scoreRatio: 0.5,
          feedback:
            '已記錄反應後質量！請重設或退回 0% 記錄「密閉容器・反應前（0%）」的總質量數據。',
        };
      }
      if (!hasAfter) {
        return {
          passed: false,
          scoreRatio: 0.5,
          feedback:
            '已記錄反應前質量！請播放至進度 100% 完成後，再按一次「記錄數據」記錄反應後質量。',
        };
      }

      const diff = Math.abs(
        state.t1BeforeClosedGasMassG! - state.t1AfterClosedGasMassG!,
      );
      if (diff >= 0.001) {
        return {
          passed: false,
          scoreRatio: 0.5,
          feedback: `前後質量讀數相差 ${diff.toFixed(2)} g，請確認全程使用「密閉容器」收集二氧化碳氣體。`,
        };
      }

      return {
        passed: true,
        scoreRatio: 1,
        feedback: `過關！密閉容器留住了生成的 CO₂ 氣體，反應前後總質量皆為 ${state.t1AfterClosedGasMassG!.toFixed(2)} g，驗證質量守恆。`,
      };
    },
  },
  {
    id: 'M07-T2',
    moduleId: 'M07',
    order: 2,
    title: '化學反應式最簡係數平衡',
    prompt:
      '於「子實驗 2」獨立調整反應物與生成物係數，完成至少 2 道典型化學反應式（如 2H₂+O₂→2H₂O、CH₄+2O₂→CO₂+2H₂O 等）達最簡整數比平衡。',
    targetSummary:
      '於子實驗 2 完成至少 2 道化學反應式之最簡整數比係數平衡',
    recommendedSubExp: 'sub2_balance',
    hints: [
      '例如「生成水」：將係數調為 2 H₂ + 1 O₂ → 2 H₂O；「甲烷燃燒」：1 CH₄ + 2 O₂ → 1 CO₂ + 2 H₂O。',
      '確認反應式分頁按鈕旁出現「✓」標記，且完成至少 2 道後即可按「送出驗證」。',
    ],
    evaluate: (state) => {
      const count = state.t2BalancedEquationNames.length;
      if (count < 2) {
        return {
          passed: false,
          scoreRatio: count / 2,
          feedback: `目前已最簡平衡 ${count} / 2 道反應式${count === 1 ? `（${state.t2BalancedEquationNames[0]}）` : ''}，請於子實驗 2 至少完成 2 道最簡整數比平衡。`,
        };
      }
      return {
        passed: true,
        scoreRatio: 1,
        feedback: `過關！已完成 ${count} 道反應式最簡整數比平衡（${state.t2BalancedEquationNames.join('、')}），左右原子種類與總數相等。`,
      };
    },
  },
  {
    id: 'M07-T3',
    moduleId: 'M07',
    order: 3,
    title: '燃燒活性與氧化還原排序',
    prompt:
      '於「子實驗 3」加熱比較 Mg、Zn、Cu 的燃燒現象，執行「鎂帶伸入 CO₂」與「碳還原 CuO」氧化還原演示，並排出 Mg、C、Zn、Cu 對氧活性順序（大→小）。',
    targetSummary:
      '實測 Mg、Zn、Cu 燃燒與 Mg+CO₂、C+CuO 氧化還原，並正確排序 Mg > C > Zn > Cu',
    recommendedSubExp: 'sub3_redox',
    hints: [
      '在子實驗 3 區塊 A 依序選取「鎂帶」「鋅粉」「銅片」並各點擊「點燃酒精燈加熱」。',
      '在區塊 B 點擊「鎂帶伸入二氧化碳集氣瓶」與「碳粉高溫還原氧化銅」並各按「執行氧化還原演示」，再依序點選 Mg、C、Zn、Cu 完成排序。',
    ],
    evaluate: (state) => {
      const burnedOk = isM07T3MetalsBurned(state.t3BurnedSamples);
      const redoxOk = isM07T3RedoxObserved(state.t3RedoxDemosObserved);
      const orderOk = isM07T3OrderCorrect(state.t3ActivityOrder);
      const doneCount = [burnedOk, redoxOk, orderOk].filter(Boolean).length;

      if (doneCount < 3) {
        const missing: string[] = [];
        if (!burnedOk) {
          const left = (['Mg', 'Zn', 'Cu'] as const).filter(
            (s) => !state.t3BurnedSamples.includes(s),
          );
          missing.push(`於區塊 A 加熱燃燒 ${left.join('、')}`);
        }
        if (!redoxOk) {
          missing.push('於區塊 B 執行「Mg＋CO₂」與「C＋CuO」兩組氧化還原演示');
        }
        if (!orderOk) {
          missing.push('依對氧活性「大 → 小」排出 Mg、C、Zn、Cu 順序');
        }
        return {
          passed: false,
          scoreRatio: doneCount / 3,
          feedback: `尚待完成：${missing.join('；')}。`,
        };
      }

      return {
        passed: true,
        scoreRatio: 1,
        feedback:
          '過關！已透過燃燒劇烈度與 CO₂/CuO 還原實驗證實對氧活性序：Mg ＞ C ＞ Zn ＞ Cu。',
      };
    },
  },
] as const;

export function evaluateM07Mission(
  missionId: M07MissionId,
  state: M07MissionRuntimeState,
): MissionCheckResult {
  const found = M07_MISSIONS.find((m) => m.id === missionId);
  if (!found) {
    throw new Error(`Unknown M07 mission id: ${missionId}`);
  }
  return found.evaluate(state);
}
