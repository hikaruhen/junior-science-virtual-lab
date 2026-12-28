/**
 * M09 有機化學、聚合物與生活清潔劑 — 3 題過關任務定義與純邏輯判分引擎（零 React / DOM 依賴）
 */
import type { MissionCheckResult, MissionDefinition } from '../../types/simulation';
import type { M09SubExperimentId } from './M09Module';
import type { DryDistillationSampleId } from './m09Engine';

export type M09MissionId = 'M09-T1' | 'M09-T2' | 'M09-T3';
export type M09UnknownPowderId = Extract<
  DryDistillationSampleId,
  'unknown_a' | 'unknown_b' | 'unknown_c'
>;
export type M09PolymerDistinctionChoice =
  | 'chain_thermoplastic'
  | 'network_thermosetting';

export interface M09MissionRuntimeState {
  /** 任務 1：已於鋁箔乾餾有機樣本時以石蕊試紙測得酸性液體變紅 */
  t1LitmusVerifiedOnOrganic: boolean;
  /** 任務 1：已於鋁箔乾餾後正確鑑別之未知粉末 ID */
  t1CorrectUnknownIds: M09UnknownPowderId[];

  /** 任務 2：已用戊醇＋乙酸＋濃硫酸隔水加熱合成乙酸戊酯（香蕉香） */
  t2BananaEsterSynthesized: boolean;
  /** 任務 2：已加熱觀察鏈狀熱塑性聚合物受熱軟化 */
  t2ChainPolymerHeated: boolean;
  /** 任務 2：已加熱觀察網狀熱固性聚合物不軟化熔融 */
  t2NetworkPolymerHeated: boolean;
  /** 任務 2：區分「受熱軟化可重塑」之聚合物結構類型 */
  t2PolymerSofteningChoice: M09PolymerDistinctionChoice | null;

  /** 任務 3：已完成油脂＋NaOH＋酒精加熱皂化 */
  t3SaponificationDone: boolean;
  /** 任務 3：已加入足量飽和食鹽水完成肥皂鹽析上浮 */
  t3SaltingOutDone: boolean;
  /** 任務 3：已調高清潔劑濃度使微胞去污率達 90% 以上 */
  t3MicelleCleanDone: boolean;
  t3BestCleanPct: number;
}

export function createInitialM09MissionState(): M09MissionRuntimeState {
  return {
    t1LitmusVerifiedOnOrganic: false,
    t1CorrectUnknownIds: [],

    t2BananaEsterSynthesized: false,
    t2ChainPolymerHeated: false,
    t2NetworkPolymerHeated: false,
    t2PolymerSofteningChoice: null,

    t3SaponificationDone: false,
    t3SaltingOutDone: false,
    t3MicelleCleanDone: false,
    t3BestCleanPct: 0,
  };
}

export interface M09MissionSpec extends MissionDefinition<M09MissionRuntimeState> {
  id: M09MissionId;
  recommendedSubExp: M09SubExperimentId;
  evaluate: (state: M09MissionRuntimeState) => MissionCheckResult;
}

const REQUIRED_UNKNOWNS: ReadonlyArray<{ id: M09UnknownPowderId; label: string }> = [
  { id: 'unknown_a', label: '未知白色粉末 A' },
  { id: 'unknown_b', label: '未知白色粉末 B' },
  { id: 'unknown_c', label: '未知白色粉末 C' },
] as const;

export const M09_MISSIONS: readonly M09MissionSpec[] = [
  {
    id: 'M09-T1',
    moduleId: 'M09',
    order: 1,
    title: '乾餾產物檢測與未知粉末鑑別',
    prompt:
      '於「子實驗 1」以鋁箔包覆加熱至 240°C 以上，以石蕊試紙檢驗酸性液體變紅並觀察黑色炭渣，完成 3 種未知白色粉末（A、B、C）有機／無機判別。',
    targetSummary:
      '完成鋁箔乾餾石蕊檢驗，並正確鑑別未知粉末 A（有機）、B（無機）、C（有機）',
    recommendedSubExp: 'sub1_dry_distillation',
    hints: [
      '選取未知白色粉末 A、B、C，確認為「鋁箔包覆乾餾」並升溫至 320°C（至少 240°C）。',
      '產生白煙與黑炭渣的樣本點「石蕊試紙測液體」（藍試紙變紅）判定為有機物；外觀不變無炭渣者判定為無機物。',
    ],
    evaluate: (state) => {
      const missingUnknowns = REQUIRED_UNKNOWNS.filter(
        (item) => !state.t1CorrectUnknownIds.includes(item.id),
      ).map((item) => item.label);

      const doneSteps =
        (state.t1LitmusVerifiedOnOrganic ? 1 : 0) +
        (3 - missingUnknowns.length);

      if (!state.t1LitmusVerifiedOnOrganic || missingUnknowns.length > 0) {
        const missing: string[] = [];
        if (!state.t1LitmusVerifiedOnOrganic) {
          missing.push('對鋁箔乾餾後產生的液態產物點擊「石蕊試紙測液體」驗證變紅');
        }
        if (missingUnknowns.length > 0) {
          missing.push(`於鋁箔乾餾 ≥ 240°C 下完成正確分類：${missingUnknowns.join('、')}`);
        }
        return {
          passed: false,
          scoreRatio: doneSteps / 4,
          feedback: `尚待完成：${missing.join('；')}。`,
        };
      }

      return {
        passed: true,
        scoreRatio: 1,
        feedback:
          '過關！已透過鋁箔隔絕空氣乾餾產生黑色炭渣與酸性液體（藍試紙變紅），精準辨別含碳有機粉末 A、C 與無機粉末 B。',
      };
    },
  },
  {
    id: 'M09-T2',
    moduleId: 'M09',
    order: 2,
    title: '香蕉油酯化合成與聚合物比較',
    prompt:
      '於「子實驗 2」挑選「戊醇」與「乙酸（醋酸）」加入濃硫酸水浴（60–80°C）合成香蕉香味酯類，並加熱比較鏈狀熱塑性與網狀熱固性聚合物，選對可軟化重塑的結構。',
    targetSummary:
      '合成乙酸戊酯（香蕉香）、實測鏈狀與網狀聚合物受熱差異，並正確區分可受熱軟化重塑之結構',
    recommendedSubExp: 'sub2_ester_polymers',
    hints: [
      '在子實驗 2「酯化反應合成」選取戊醇＋乙酸，按下濃硫酸催化劑並將水浴調至 70°C 即可生成乙酸戊酯（香蕉香）。',
      '切換至「聚合物結構與受熱」，先選 PE 或 PS 加熱至 150°C 觀察分子鏈滑動軟化，再選電木或尿素甲醛加熱至 150°C 以上觀察不熔融，最後在下方選出「鏈狀熱塑性」。',
    ],
    evaluate: (state) => {
      const doneCount = [
        state.t2BananaEsterSynthesized,
        state.t2ChainPolymerHeated,
        state.t2NetworkPolymerHeated,
        state.t2PolymerSofteningChoice === 'chain_thermoplastic',
      ].filter(Boolean).length;

      if (doneCount < 4) {
        const missing: string[] = [];
        if (!state.t2BananaEsterSynthesized) {
          missing.push('合成香蕉香味「乙酸戊酯」（戊醇＋乙酸＋濃硫酸＋水浴 ≥ 60°C）');
        }
        if (!state.t2ChainPolymerHeated) {
          missing.push('於聚合物面板加熱鏈狀熱塑性塑膠（PE／PS）至軟化');
        }
        if (!state.t2NetworkPolymerHeated) {
          missing.push('於聚合物面板加熱網狀熱固性塑膠（電木／尿素甲醛）觀察不熔融');
        }
        if (state.t2PolymerSofteningChoice !== 'chain_thermoplastic') {
          missing.push('在下方選出「受熱可軟化流動重塑」的聚合物結構');
        }
        return {
          passed: false,
          scoreRatio: doneCount / 4,
          feedback: `尚待完成：${missing.join('；')}。`,
        };
      }

      return {
        passed: true,
        scoreRatio: 1,
        feedback:
          '過關！已成功合成乙酸戊酯（香蕉油），並由分子構造驗證鏈狀熱塑性受熱滑動軟化可重塑、網狀熱固性交聯不熔融。',
      };
    },
  },
  {
    id: 'M09-T3',
    moduleId: 'M09',
    order: 3,
    title: '肥皂皂化鹽析與微胞去污',
    prompt:
      '於「子實驗 3」加入 NaOH 與酒精助溶、加熱攪拌完成皂化，倒入 ≥ 30 mL 飽和食鹽水達成鹽析上浮，再調高清潔劑濃度使布面油污去除率達 90% 以上。',
    targetSummary:
      '完成皂化反應與飽和食鹽水鹽析分離，並將微胞乳化油污去除率提升至 90% 以上',
    recommendedSubExp: 'sub3_soap_detergent',
    hints: [
      '區塊 A：點擊「加入氫氧化鈉」與「加入酒精」，將水浴升至 75°C、攪拌 ≥ 5 分鐘完成皂化，再倒入 40 mL 飽和食鹽水達成鹽析。',
      '區塊 B：將清潔劑分子濃度滑桿調高至 60% 以上（如 70%），保持搓洗攪動強度 ≥ 0.7，油污去除率即可達 90% 以上。',
    ],
    evaluate: (state) => {
      const doneCount = [
        state.t3SaponificationDone,
        state.t3SaltingOutDone,
        state.t3MicelleCleanDone,
      ].filter(Boolean).length;

      if (doneCount < 3) {
        const missing: string[] = [];
        if (!state.t3SaponificationDone) {
          missing.push('完成皂化（NaOH＋酒精＋溫度 ≥ 55°C＋攪拌 ≥ 5 分）');
        }
        if (!state.t3SaltingOutDone) {
          missing.push('倒入 ≥ 30 mL 飽和食鹽水使肥皂鹽析上浮');
        }
        if (!state.t3MicelleCleanDone) {
          missing.push(
            `調高清潔劑濃度使去污率達 90% 以上（目前最高 ${state.t3BestCleanPct}%）`,
          );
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
        feedback: `過關！已完成皂化與飽和食鹽水鹽析分離，並透過親油端抓油／親水端朝水的微胞乳化達成 ${state.t3BestCleanPct}% 去污率！`,
      };
    },
  },
] as const;

export function evaluateM09Mission(
  missionId: M09MissionId,
  state: M09MissionRuntimeState,
): MissionCheckResult {
  const found = M09_MISSIONS.find((m) => m.id === missionId);
  if (!found) {
    throw new Error(`Unknown M09 mission id: ${missionId}`);
  }
  return found.evaluate(state);
}
