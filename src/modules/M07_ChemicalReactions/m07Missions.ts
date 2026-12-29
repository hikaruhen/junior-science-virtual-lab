/**
 * M07 化學反應、質量守恆與氧化還原 — 3 題過關任務定義與純邏輯判分引擎（零 React / DOM 依賴）
 */
import { equations } from './m07Engine';
import { sortByOxygenActivity } from '../../engines/chemistryEngine';
import type { MissionCheckResult, MissionDefinition } from '../../types/simulation';
import type { M07SubExperimentId } from './M07Module';
import type { ActivityQuizElement, CombustionSampleId, RedoxDemoId } from './SubExpRedoxActivity';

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
  return burned.includes('Mg') && burned.includes('Zn') && burned.includes('Cu');
}

export function isM07T3RedoxObserved(observed: readonly RedoxDemoId[]): boolean {
  return observed.includes('mg_co2') && observed.includes('c_cuo');
}

export const M07_MISSIONS: readonly M07MissionSpec[] = [
  {
    id: 'M07-T1',
    moduleId: 'M07',
    order: 1,
    title: '氣體去哪了？',
    prompt: '選密閉容器，記錄小蘇打粉與稀鹽酸反應前、後的質量。',
    targetSummary: '選密閉容器，記錄小蘇打粉與稀鹽酸反應前、後的質量。',
    recommendedSubExp: 'sub1_mass',
    hints: [
      '選「小蘇打粉＋稀鹽酸」，點密閉裝置，在 0% 時按「記錄數據」。',
      '按上方播放，等到 100% 再記錄一次。想想看，氣球裡的氣體還在秤上嗎？',
    ],
    evaluate: (state) => {
      const hasBefore = state.t1BeforeClosedGasMassG !== null;
      const hasAfter = state.t1AfterClosedGasMassG !== null;

      if (!hasBefore && !hasAfter) {
        return {
          passed: false,
          scoreRatio: 0,
          feedback: '請先選取「小蘇打粉＋稀鹽酸」與「密閉容器」，於 0% 及 100% 各按一次「記錄數據」。',
        };
      }
      if (!hasBefore) {
        return {
          passed: false,
          scoreRatio: 0.5,
          feedback: '缺少反應前讀數。重設會保留已通關的任務，請從 0% 開始，重新記錄反應前、後的質量。',
        };
      }
      if (!hasAfter) {
        return {
          passed: false,
          scoreRatio: 0.5,
          feedback: '已記錄反應前質量！請播放至進度 100% 完成後，再按一次「記錄數據」記錄反應後質量。',
        };
      }

      const diff = Math.abs(state.t1BeforeClosedGasMassG! - state.t1AfterClosedGasMassG!);
      if (!Number.isFinite(diff) || diff >= 0.001) {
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
    title: '讓兩邊的原子一樣多',
    prompt: '選兩個反應，調整係數，讓每種原子的數量左右相等。係數要用最簡整數比。',
    targetSummary: '選兩個反應，調整係數，讓每種原子的數量左右相等。係數要用最簡整數比。',
    recommendedSubExp: 'sub2_balance',
    hints: [
      '先找左右數量不同的元素，再改整組粒子前面的係數。',
      '如果所有係數還能一起除以同一個整數，就再約分。',
    ],
    evaluate: (state) => {
      const count = equations.filter((eq) => state.t2BalancedEquationNames.includes(eq.name)).length;
      if (count < 2) {
        return {
          passed: false,
          scoreRatio: count / 2,
          feedback: `已完成 ${count} / 2 題${count === 1 ? `（${state.t2BalancedEquationNames[0]}）` : ''}，請用最簡整數比平衡兩個不同反應。`,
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
    title: '誰比較容易得氧？',
    prompt: '加熱鎂、鋅、銅，再觀察鎂與二氧化碳、碳與氧化銅的反應，最後排出對氧活性。',
    targetSummary: '加熱鎂、鋅、銅，再觀察鎂與二氧化碳、碳與氧化銅的反應，最後排出對氧活性。',
    recommendedSubExp: 'sub3_redox',
    hints: [
      '在「加熱觀察」分別加熱鎂、鋅和銅。到「氧的轉移」觀察兩組反應，找出誰得到氧。',
      '能從另一種氧化物取走氧的元素，對氧活性較大。在「活性排序」由大到小點選元素。',
    ],
    evaluate: (state) => {
      const burnedOk = isM07T3MetalsBurned(state.t3BurnedSamples);
      const redoxOk = isM07T3RedoxObserved(state.t3RedoxDemosObserved);
      const orderOk = isM07T3OrderCorrect(state.t3ActivityOrder);
      const doneCount = [burnedOk, redoxOk, orderOk].filter(Boolean).length;

      if (doneCount < 3) {
        const missing: string[] = [];
        if (!burnedOk) {
          const left = (['Mg', 'Zn', 'Cu'] as const).filter((s) => !state.t3BurnedSamples.includes(s));
          missing.push(`加熱觀察  ${left.join('、')}`);
        }
        if (!redoxOk) {
          missing.push('到「氧的轉移」觀察「Mg＋CO₂」與「C＋CuO」兩組氧化還原演示');
        }
        if (!orderOk) {
          missing.push('依對氧活性由大到小排列四種元素');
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
        feedback: '過關！本模型中，四種元素的對氧活性由大到小為：Mg ＞ C ＞ Zn ＞ Cu。',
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
