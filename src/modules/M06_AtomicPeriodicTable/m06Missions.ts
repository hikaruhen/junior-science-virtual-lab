/**
 * M06 物質基本結構、原子與週期表 — 3 題過關任務定義與純邏輯判分引擎（零 React / DOM 依賴）
 */
import type { MissionCheckResult, MissionDefinition } from '../../types/simulation';
import type { M06SubExperimentId } from './M06Module';
import type { AlkaliMetalSymbol, M06ElementSampleId } from './m06Engine';
import type { SubExpAtomBuilderObservation } from './SubExpAtomBuilder';
import type { SubExpElementClassificationObservation } from './SubExpElementClassification';
import type { SubExpPeriodicMoleculesObservation } from './SubExpPeriodicMolecules';

export type M06MissionId = 'M06-T1' | 'M06-T2' | 'M06-T3';

export interface M06MissionRuntimeState {
  elementObs: SubExpElementClassificationObservation | null;
  t1ConductivityTestedIds: M06ElementSampleId[];
  t1HammerTestedIds: M06ElementSampleId[];
  t1CorrectClassificationIds: M06ElementSampleId[];
  t1GraphiteExceptionIdentified: boolean;

  atomObs: SubExpAtomBuilderObservation | null;
  t2Mg2PlusBuilt: boolean;
  t2ClMinusBuilt: boolean;
  t2IsotopeSnapshotPaired: boolean;

  periodicObs: SubExpPeriodicMoleculesObservation | null;
  t3TestedAlkaliMetals: AlkaliMetalSymbol[];
  t3UnknownElementAssignedGroup: number | null;
  t3H2OAssembled: boolean;
}

export function createInitialM06MissionState(): M06MissionRuntimeState {
  return {
    elementObs: null,
    t1ConductivityTestedIds: [],
    t1HammerTestedIds: [],
    t1CorrectClassificationIds: [],
    t1GraphiteExceptionIdentified: false,

    atomObs: null,
    t2Mg2PlusBuilt: false,
    t2ClMinusBuilt: false,
    t2IsotopeSnapshotPaired: false,

    periodicObs: null,
    t3TestedAlkaliMetals: [],
    t3UnknownElementAssignedGroup: null,
    t3H2OAssembled: false,
  };
}

export interface M06MissionSpec extends MissionDefinition<M06MissionRuntimeState> {
  id: M06MissionId;
  recommendedSubExp: M06SubExperimentId;
  evaluate: (state: M06MissionRuntimeState) => MissionCheckResult;
}

export const REQUIRED_T1_SAMPLES: ReadonlyArray<{ id: M06ElementSampleId; label: string }> = [
  { id: 'copper', label: '銅片' },
  { id: 'sulfur', label: '硫粉' },
  { id: 'graphite', label: '石墨碳棒' },
] as const;

export const M06_MISSIONS: readonly M06MissionSpec[] = [
  {
    id: 'M06-T1',
    moduleId: 'M06',
    order: 1,
    title: '辨認材料',
    prompt: '能導電的都是金屬嗎？替銅片、硫和石墨各做一次導電與敲擊測試，再分別分類。',
    targetSummary: '完成三種樣本的導電、敲擊與分類。',
    recommendedSubExp: 'sub1_element_classification',
    hints: [
      '看燈泡有沒有亮，再看樣本被敲扁還是碎裂。',
      '比較銅和石墨。哪一項測試能分辨它們？',
    ],
    evaluate: (state) => {
      const missingTests: string[] = [];
      const missingClassifications: string[] = [];

      for (const sample of REQUIRED_T1_SAMPLES) {
        const condOk = state.t1ConductivityTestedIds.includes(sample.id);
        const hammerOk = state.t1HammerTestedIds.includes(sample.id);
        if (!condOk || !hammerOk) {
          missingTests.push(sample.label);
        }
        if (!state.t1CorrectClassificationIds.includes(sample.id)) {
          missingClassifications.push(sample.label);
        }
      }

      if (missingTests.length > 0) {
        return {
          passed: false,
          scoreRatio: (3 - missingTests.length) / 6,
          feedback: `請再測試${missingTests.join('、')}，確認導電和敲擊兩項都做過了。`,
        };
      }

      if (missingClassifications.length > 0 || !state.t1GraphiteExceptionIdentified) {
        return {
          passed: false,
          scoreRatio: 0.65,
          feedback: `再看看${missingClassifications.join('、') || '石墨'}的分類。導電和敲擊的結果都要考慮。`,
        };
      }

      return {
        passed: true,
        scoreRatio: 1,
        feedback: '過關！石墨能導電，卻和銅不同，受敲擊會碎裂。單看導電性無法判斷是否為金屬。',
      };
    },
  },
  {
    id: 'M06-T2',
    moduleId: 'M06',
    order: 2,
    title: '改造原子',
    prompt: '做出鎂-24 的 Mg²⁺ 或氯的 Cl⁻（至少 17 個中子）。再用快照 A、B 找出一對同位素。',
    targetSummary: '建構指定離子，並釘選一對同位素。',
    recommendedSubExp: 'sub2_atom_builder',
    hints: [
      '淨電荷＝質子數－電子數。鎂-24 有 12 個質子和 12 個中子，試著改變電子數。',
      '先存一張快照，保持質子數不變，只調整中子數後再存另一張。',
    ],
    evaluate: (state) => {
      const ionOk = state.t2Mg2PlusBuilt || state.t2ClMinusBuilt;
      const isoOk = state.t2IsotopeSnapshotPaired;

      if (!ionOk && !isoOk) {
        return {
          passed: false,
          scoreRatio: 0,
          feedback: '先做出指定的離子，再釘選同一元素的兩種同位素。',
        };
      }

      if (!ionOk) {
        return {
          passed: false,
          scoreRatio: 0.5,
          feedback: '同位素配對成功！再試試鎂-24 或氯-35，改變電子數來做出指定離子。',
        };
      }

      if (!isoOk) {
        return {
          passed: false,
          scoreRatio: 0.5,
          feedback: '離子完成了！釘選快照 A，改變中子數，再釘選快照 B。',
        };
      }

      return {
        passed: true,
        scoreRatio: 1,
        feedback: '過關！改變電子數會改變電荷，改變中子數則會改變質量數。',
      };
    },
  },
  {
    id: 'M06-T3',
    moduleId: 'M06',
    order: 3,
    title: '找出同族',
    prompt: '比較兩種鹼金屬遇水的反應，依線索判斷未知元素 M 屬於哪一族。最後組出一個水分子。',
    targetSummary: '比較兩種金屬、判斷族別，再組出水分子。',
    recommendedSubExp: 'sub3_periodic_molecules',
    hints: [
      '觀察鋰、鈉或鉀的最外層電子數，在週期表中找出它們所在的直行。',
      '水的化學式是 H₂O。右下角的 2 代表哪一種原子的數量？',
    ],
    evaluate: (state) => {
      const alkaliOk = state.t3TestedAlkaliMetals.length >= 2;
      const groupOk = state.t3UnknownElementAssignedGroup === 1;
      const h2oOk = state.t3H2OAssembled;

      const doneCount = [alkaliOk, groupOk, h2oOk].filter(Boolean).length;
      if (doneCount < 3) {
        const missing: string[] = [];
        if (!alkaliOk) missing.push('比較兩種鹼金屬的反應');
        if (!groupOk) missing.push('判斷 M 的族別');
        if (!h2oOk) missing.push('組出水分子');
        return {
          passed: false,
          scoreRatio: doneCount / 3,
          feedback: `還差${missing.join('、')}。`,
        };
      }

      return {
        passed: true,
        scoreRatio: 1,
        feedback: '過關！鋰、鈉、鉀都在第 1 族，遇水反應由鋰到鉀愈來愈劇烈。水分子則由兩個氫原子和一個氧原子組成。',
      };
    },
  },
] as const;

export function evaluateM06Mission(
  missionId: M06MissionId,
  state: M06MissionRuntimeState,
): MissionCheckResult {
  const found = M06_MISSIONS.find((m) => m.id === missionId);
  if (!found) {
    throw new Error(`Unknown M06 mission id: ${missionId}`);
  }
  return found.evaluate(state);
}
