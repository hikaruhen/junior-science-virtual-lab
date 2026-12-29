/**
 * M08 電解質、酸鹼鹽、反應速率與化學平衡 — 3 題過關任務定義與純邏輯判分引擎（零 React / DOM 依賴）
 */
import type { MissionCheckResult, MissionDefinition } from '../../types/simulation';
import type { M08SubExperimentId } from './M08Module';
import {
  UNKNOWN_BEAKER_SPECS,
  type ElectrolyteCategory,
  type EquilibriumSystemId,
  type UnknownBeakerSpec,
} from './m08Engine';
import type { ThiosulfateTrialRecord } from './SubExpReactionRate';

export type M08MissionId = 'M08-T1' | 'M08-T2' | 'M08-T3';

export type M08RateTrendChoice =
  | 'higher_temp_faster'
  | 'higher_temp_slower'
  | 'no_effect';

export type M08EquilibriumShiftChoice = 'forward' | 'reverse' | 'balanced';

export interface M08MissionRuntimeState {
  /** 任務 1：已於電源接通下進行導電測試之未知液 ID */
  t1TestedUnknownIds: UnknownBeakerSpec['id'][];
  /** 任務 1：已沾取石蕊試紙檢驗之未知液 ID */
  t1LitmusTestedIds: UnknownBeakerSpec['id'][];
  /** 任務 1：學生對 5 杯未知液指派之分類 */
  t1UnknownAssignments: Partial<
    Record<UnknownBeakerSpec['id'], ElectrolyteCategory>
  >;

  /** 任務 2：硫代硫酸鈉＋鹽酸已採集的不同溫度實驗點 */
  t2Trials: ThiosulfateTrialRecord[];
  /** 任務 2：學生由 1/t 圖歸納的溫度與反應速率關係選項 */
  t2RateTrendChoice: M08RateTrendChoice | null;

  /** 任務 3：當前平衡體系回報 */
  t3SystemId: EquilibriumSystemId;
  t3AcidBaseShift: number;
  t3ColorNameZh: string;
  t3ShiftDirection: 'forward' | 'reverse' | 'balanced';
  /** 任務 3：學生判讀的平衡移動方向 */
  t3ShiftChoice: M08EquilibriumShiftChoice | null;
}

export function createInitialM08MissionState(): M08MissionRuntimeState {
  return {
    t1TestedUnknownIds: [],
    t1LitmusTestedIds: [],
    t1UnknownAssignments: {},

    t2Trials: [],
    t2RateTrendChoice: null,

    t3SystemId: 'chromate_dichromate',
    t3AcidBaseShift: 0,
    t3ColorNameZh: '橙黃過渡色',
    t3ShiftDirection: 'balanced',
    t3ShiftChoice: null,
  };
}

export interface M08MissionSpec extends MissionDefinition<M08MissionRuntimeState> {
  id: M08MissionId;
  recommendedSubExp: M08SubExperimentId;
  evaluate: (state: M08MissionRuntimeState) => MissionCheckResult;
}

export const M08_MISSIONS: readonly M08MissionSpec[] = [
  {
    id: 'M08-T1',
    moduleId: 'M08',
    order: 1,
    title: '5 杯未知液導電與酸鹼鑑別',
    prompt:
      '於「子實驗 1」切換「未知液盲測鑑別（5 杯）」，在電源接通下逐一測試導電性與沾取石蕊試紙，將未知液 A～E 正確分類為酸性／鹼性／中性電解質或非電解質。',
    targetSummary:
      '完成 5 杯未知液之導電與石蕊檢驗，並全數正確分類',
    recommendedSubExp: 'sub1_electrolyte',
    hints: [
      '在子實驗 1 點擊「未知液盲測鑑別（5 杯）」，確認「電源：已接通」。',
      '依序點選未知液 A～E 觀察燈泡是否發亮，每杯皆點擊「沾取石蕊試紙」判別紅／藍／不變色，再於上方按鈕完成分類。',
    ],
    evaluate: (state) => {
      const untestedCond = UNKNOWN_BEAKER_SPECS.filter(
        (u) => !state.t1TestedUnknownIds.includes(u.id),
      ).map((u) => u.label);

      const untestedLitmus = UNKNOWN_BEAKER_SPECS.filter(
        (u) => !state.t1LitmusTestedIds.includes(u.id),
      ).map((u) => u.label);

      const incorrectOrMissing = UNKNOWN_BEAKER_SPECS.filter(
        (u) => state.t1UnknownAssignments[u.id] !== u.expectedCategory,
      ).map((u) => u.label);

      const doneSteps =
        (5 - untestedCond.length) +
        (5 - untestedLitmus.length) +
        (5 - incorrectOrMissing.length);

      if (
        untestedCond.length > 0 ||
        untestedLitmus.length > 0 ||
        incorrectOrMissing.length > 0
      ) {
        const missing: string[] = [];
        if (untestedCond.length > 0) {
          missing.push(`尚待接通電源測試導電：${untestedCond.join('、')}`);
        }
        if (untestedLitmus.length > 0) {
          missing.push(`尚待沾取石蕊試紙：${untestedLitmus.join('、')}`);
        }
        if (incorrectOrMissing.length > 0) {
          missing.push(
            `分類尚未完成或有誤：${incorrectOrMissing.join('、')}`,
          );
        }
        return {
          passed: false,
          scoreRatio: doneSteps / 15,
          feedback: `尚待完成：${missing.join('；')}。`,
        };
      }

      return {
        passed: true,
        scoreRatio: 1,
        feedback:
          '過關！已透過導電燈泡與石蕊試紙成功鑑別 5 杯未知液：A 酸性電解質、B 鹼性電解質、C 中性電解質、D/E 非電解質！',
      };
    },
  },
  {
    id: 'M08-T2',
    moduleId: 'M08',
    order: 2,
    title: '硫代硫酸鈉 1/t 溫度速率曲線',
    prompt:
      '於「子實驗 2」的「硫代硫酸鈉遮蔽『＋』字 (1/t)」實驗中，至少挑選 3 個不同溫度，等十字完全遮蔽後自動採點，並由曲線歸納溫度對反應速率的影響。',
    targetSummary:
      '完成至少 3 組不同溫度採點，並正確歸納溫度越高反應速率越快',
    recommendedSubExp: 'sub2_reaction_rate',
    hints: [
      '前往子實驗 2 的「① 硫代硫酸鈉遮蔽『＋』字 (1/t)」，依序點選 20°C、40°C、60°C 等溫度，啟動碼錶計時（或按「推進至遮蔽完成」）。十字完全遮蔽時，系統會自動把 1/t 標在圖上。',
      '觀察右側「溫度 — 時間倒數 (1/t)」關係圖隨溫度上升而遞增，並在下方選出正確規律。',
    ],
    evaluate: (state) => {
      const distinctTemps = new Set(
        state.t2Trials
          .filter(tr => Number.isFinite(tr.temperatureC) && Number.isFinite(tr.timeS) &&
            tr.timeS > 0 && Math.abs(tr.timeS * tr.reciprocalRatePerS - 1) < 1e-8)
          .map(tr => tr.temperatureC),
      ).size;
      const hasEnoughTrials = distinctTemps >= 3;
      const hasCorrectChoice =
        state.t2RateTrendChoice === 'higher_temp_faster';
      const doneSteps = (hasEnoughTrials ? 1 : 0) + (hasCorrectChoice ? 1 : 0);

      if (!hasEnoughTrials || !hasCorrectChoice) {
        const missing: string[] = [];
        if (!hasEnoughTrials) {
          missing.push(
            `需採集至少 3 組不同溫度點（目前已採集 ${distinctTemps} 組）`,
          );
        }
        if (!hasCorrectChoice) {
          missing.push('請在下方選出溫度與反應速率 (1/t) 的正確關係');
        }
        return {
          passed: false,
          scoreRatio: doneSteps / 2,
          feedback: `尚待完成：${missing.join('；')}。`,
        };
      }

      return {
        passed: true,
        scoreRatio: 1,
        feedback:
          '過關！已完成多溫度遮蔽實驗與 1/t 繪圖，驗證溫度越高粒子動能越大、有效碰撞頻率越高，反應速率越快！',
      };
    },
  },
  {
    id: 'M08-T3',
    moduleId: 'M08',
    order: 3,
    title: '鉻酸鹽可逆平衡與移動方向',
    prompt:
      '於「子實驗 3」鉻酸鹽平衡體系（2 CrO₄²⁻(黃) + 2 H⁺ ⇌ Cr₂O₇²⁻(橘紅) + H₂O）進行加酸調控呈橘紅色，並選出平衡移動方向。',
    targetSummary:
      '使鉻酸鹽體系呈橘紅色（Cr₂O₇²⁻ 佔優）並正確選出「向右移動」',
    recommendedSubExp: 'sub3_equilibrium',
    hints: [
      '切換至子實驗 3「① 鉻酸鉀／二鉻酸鉀（酸鹼擾動）」，點擊「加入稀硫酸（加酸 H⁺）」增加 H⁺ 濃度。',
      '溶液變為「橘紅色」代表二鉻酸根 Cr₂O₇²⁻ 增加，平衡「向右移動」，最後在下方選出「向右移動」。',
    ],
    evaluate: (state) => {
      const isChromate = state.t3SystemId === 'chromate_dichromate';
      const isOrangeForward =
        isChromate &&
        state.t3AcidBaseShift > 0 &&
        state.t3ColorNameZh === '橘紅色' &&
        state.t3ShiftDirection === 'forward';
      const hasCorrectChoice = state.t3ShiftChoice === 'forward';
      const doneSteps =
        (isOrangeForward ? 1 : 0) + (hasCorrectChoice ? 1 : 0);

      if (!isOrangeForward || !hasCorrectChoice) {
        const missing: string[] = [];
        if (!isChromate) {
          missing.push('請先切換至「鉻酸鉀／二鉻酸鉀（酸鹼擾動）」系統');
        } else if (!isOrangeForward) {
          missing.push(
            `請加酸使溶液轉為「橘紅色」（目前：${state.t3ColorNameZh}）`,
          );
        }
        if (!hasCorrectChoice) {
          missing.push('請在下方選出溶液轉為橘紅色時的平衡移動方向');
        }
        return {
          passed: false,
          scoreRatio: doneSteps / 2,
          feedback: `尚待完成：${missing.join('；')}。`,
        };
      }

      return {
        passed: true,
        scoreRatio: 1,
        feedback:
          '過關！加入 H⁺ 促使 2 CrO₄²⁻ + 2 H⁺ ⇌ Cr₂O₇²⁻ + H₂O 平衡向右移動，溶液轉為橘紅色並於新平衡重新達成 r正 = r逆！',
      };
    },
  },
] as const;

export function evaluateM08Mission(
  missionId: M08MissionId,
  state: M08MissionRuntimeState,
): MissionCheckResult {
  const found = M08_MISSIONS.find((m) => m.id === missionId);
  if (!found) {
    throw new Error(`Unknown M08 mission id: ${missionId}`);
  }
  return found.evaluate(state);
}
