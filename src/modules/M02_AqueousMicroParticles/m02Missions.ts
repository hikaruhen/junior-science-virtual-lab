/**
 * M02 物質的世界、水溶液與微觀粒子 — 4 題過關任務定義與純邏輯判分引擎（零 React / DOM 依賴）
 */
import type { MissionCheckResult, MissionDefinition } from '../../types/simulation';
import type { M02SubExperimentId } from './M02Module';
import { computeCoolingCrystallization } from './m02Engine';
import type { SubExpSeparationObservation } from './SubExpSeparation';
import type {
  CoolingComparisonSnapshot,
  SubExpSolubilityObservation,
} from './SubExpSolubilityLab';

export type M02MissionId = 'M02-T1' | 'M02-T2' | 'M02-T3' | 'M02-T4';

export interface M02MissionRuntimeState {
  /** 任務 1：子實驗 1 製氣組裝（含液封）與檢驗狀態 */
  o2Sealed: boolean;
  o2PurgedAndCollected: boolean;
  o2Reignited: boolean;
  co2Cloudy: boolean;
  t1BottleAGuess: '' | 'O2' | 'CO2';
  t1BottleBGuess: '' | 'O2' | 'CO2';

  /** 任務 2：子實驗 2 食鹽＋細砂規範過濾與蒸發結晶 */
  separationObservation: SubExpSeparationObservation | null;

  /** 任務 3：子實驗 3 即時水溶液配製觀察 */
  solubilityObservation: SubExpSolubilityObservation | null;

  /** 任務 4：80°C 飽和硝酸鉀降溫至 20°C 結晶預測與實測 */
  t4PredictedCrystalInput: string;
  t4CoolingVerifiedSnapshot: CoolingComparisonSnapshot | null;
}

export function createInitialM02MissionState(): M02MissionRuntimeState {
  return {
    o2Sealed: false,
    o2PurgedAndCollected: false,
    o2Reignited: false,
    co2Cloudy: false,
    t1BottleAGuess: '',
    t1BottleBGuess: '',
    separationObservation: null,
    solubilityObservation: null,
    t4PredictedCrystalInput: '',
    t4CoolingVerifiedSnapshot: null,
  };
}

export interface M02MissionSpec extends MissionDefinition<M02MissionRuntimeState> {
  id: M02MissionId;
  recommendedSubExp: M02SubExperimentId;
  evaluate: (state: M02MissionRuntimeState) => MissionCheckResult;
}

function parseFiniteNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^[+-]?\d+(\.\d+)?$/.test(trimmed)) {
    return null;
  }
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

export function isValidKno3CoolingSnapshot(
  snap: CoolingComparisonSnapshot | null | undefined,
): snap is CoolingComparisonSnapshot {
  if (!snap) return false;
  if (snap.soluteId !== 'KNO3') return false;
  if (Math.abs(snap.initialTempC - 80) > 1e-6) return false;
  if (Math.abs(snap.finalTempC - 20) > 1e-6) return false;
  if (snap.waterMassG <= 0 || !snap.isSoluteMassConserved) return false;
  const expectedAt80 = (169.0 * snap.waterMassG) / 100;
  return Math.abs(snap.addedSoluteG - expectedAt80) <= Math.max(0.8, expectedAt80 * 0.01);
}

export const M02_MISSIONS: readonly M02MissionSpec[] = [
  {
    id: 'M02-T1',
    moduleId: 'M02',
    order: 1,
    title: '製氧液封組裝與氣體鑑別',
    prompt:
      '前往「子實驗 1」，組裝雙氧水製氧裝置（確保薊頭漏斗浸入液面下形成液封），完成排空氣集氣與餘燼線香復燃檢驗、二氧化碳石灰水變混濁檢驗，並鑑別甲、乙未知氣體。',
    targetSummary: '完成液封組裝、O₂ 復燃與 CO₂ 石灰水混濁檢驗並正確鑑別甲乙氣體',
    recommendedSubExp: 'sub1_gas_collection',
    hints: [
      '拖曳藥匙、橡皮塞組裝後，務必將薊頭漏斗往下拖曳至液面下形成液封，再先排淨 15 mL 空氣後拖曳導管進集氣瓶。',
      '集滿 ≥ 20 mL 後，拖曳「餘燼線香」與「澄清石灰水」檢驗，甲瓶復燃為 O₂、乙瓶變混濁為 CO₂。',
    ],
    evaluate: (state) => {
      const missingSteps: string[] = [];
      if (!state.o2Sealed) {
        missingSteps.push('製氧裝置液封組裝');
      }
      if (!state.o2PurgedAndCollected || !state.o2Reignited) {
        missingSteps.push('雙氧水製氧排水集氣與線香復燃檢驗');
      }
      if (!state.co2Cloudy) {
        missingSteps.push('二氧化碳澄清石灰水混濁檢驗');
      }

      if (missingSteps.length > 0) {
        const doneCount =
          (state.o2Sealed ? 1 : 0) +
          (state.o2PurgedAndCollected && state.o2Reignited ? 1 : 0) +
          (state.co2Cloudy ? 1 : 0);
        return {
          passed: false,
          scoreRatio: doneCount * 0.25,
          feedback: `尚未完成實驗操作：${missingSteps.join('、')}。請切至「子實驗 1」完成實測。`,
          hint: '記得確認薊頭漏斗浸入液面下，並先排淨初期空氣再伸入集氣瓶收集。',
        };
      }

      if (!state.t1BottleAGuess || !state.t1BottleBGuess) {
        return {
          passed: false,
          scoreRatio: 0.75,
          feedback: '實驗檢驗已完成！請在下方選單選出「甲瓶」與「乙瓶」分別為何種氣體。',
        };
      }

      if (state.t1BottleAGuess === 'O2' && state.t1BottleBGuess === 'CO2') {
        return {
          passed: true,
          scoreRatio: 1,
          feedback:
            '過關！已正確完成液封組裝與氣體檢驗：氧氣助燃使線香復燃（甲瓶 = O₂），二氧化碳使澄清石灰水變混濁（乙瓶 = CO₂）。',
        };
      }

      return {
        passed: false,
        scoreRatio: 0.8,
        feedback: '未知氣體鑑別有誤：請比對線香復燃與石灰水變混濁的實驗結果再選一次。',
        hint: '甲瓶使線香劇烈復燃為氧氣 (O₂)；乙瓶使石灰水變混濁為二氧化碳 (CO₂)。',
      };
    },
  },
  {
    id: 'M02-T2',
    moduleId: 'M02',
    order: 2,
    title: '規範過濾與蒸發結晶分離',
    prompt:
      '前往「子實驗 2」，完整操作：加水攪拌溶解 → 濾紙兩次對摺、撕角、撐開放入漏斗並滴水潤濕 → 漏斗斜口靠杯壁、玻棒靠三層濾紙緩慢引流得澄清濾液 → 鋪陶瓷纖維網加熱結晶並以燈帽蓋熄酒精燈。',
    targetSummary: '零違規完成濾紙摺疊撕角潤濕、玻棒引流得澄清濾液，並規範加熱結晶與燈帽熄火',
    recommendedSubExp: 'sub2_separation',
    hints: [
      '濾紙須對摺兩次成 1/4 扇形並撕去外層一角，放入漏斗後用純水滴管潤濕貼合。',
      '過濾時漏斗頸斜口緊靠接液燒杯內壁、玻棒斜靠「三層濾紙側」且緩慢傾倒；加熱時須鋪陶瓷纖維網，蒸乾後拖曳燈帽蓋熄。',
    ],
    evaluate: (state) => {
      const obs = state.separationObservation;
      if (!obs) {
        return {
          passed: false,
          scoreRatio: 0,
          feedback: '尚未偵測到過濾分離操作紀錄！請前往「子實驗 2」從溶解與濾紙摺疊開始操作。',
        };
      }

      const c = obs.protocolCompliance;
      const missing: string[] = [];
      if (!c.filterPaperFoldedAndTorn) missing.push('濾紙兩次對摺、撕去外層角並放入漏斗');
      if (!c.filterPaperWetted) missing.push('滴水潤濕濾紙使其貼合內壁');
      if (!c.stemTouchingWall) missing.push('漏斗頸斜口緊靠燒杯內壁（無飛濺）');
      if (!c.glassRodOnTripleLayer) missing.push('玻璃棒靠三層濾紙側引流');
      if (!c.filtrateClear) missing.push('完成過濾且濾液澄清無混濁');
      if (!c.gauzeUsed) missing.push('使用陶瓷纖維網均勻加熱');
      if (obs.stage !== 'crystallized') missing.push('蒸發水分至食鹽結晶析出');
      if (!c.extinguishedWithCap) missing.push('使用燈帽安全蓋熄酒精燈');

      if (missing.length === 0 && obs.isMassConserved) {
        return {
          passed: true,
          scoreRatio: 1,
          feedback: `過關！全程符合標準過濾與加熱規範，成功回收食鹽晶體 ${obs.recoveredSaltG.toFixed(1)} g 與細砂 ${obs.recoveredSandG.toFixed(1)} g，總質量完全守恆。`,
        };
      }

      const passedCount = 8 - missing.length;
      return {
        passed: false,
        scoreRatio: Math.max(0, passedCount / 8),
        feedback: `尚有 ${missing.length} 項操作規範待完成：${missing.slice(0, 3).join('、')}${missing.length > 3 ? '…' : ''}。`,
        hint: '請依子實驗 2 上方 1→2→3→4 步驟檢查並修正未完成的規範項目。',
      };
    },
  },
  {
    id: 'M02-T3',
    moduleId: 'M02',
    order: 3,
    title: '20% 定濃度食鹽水配製',
    prompt:
      '前往「子實驗 3」，選取「食鹽 (NaCl)」配製一杯重量百分濃度精準為 20%、溶液總質量 150 g 的食鹽水溶液。',
    targetSummary: '使用食鹽配製溶液總質量 150.0 g、重量百分濃度 20.00% 且完全溶解之水溶液',
    recommendedSubExp: 'sub3_solubility',
    hints: [
      '重量百分濃度 P% ＝ 溶質質量 ÷ 溶液總質量 × 100%。20% × 150 g ＝ 30 g 食鹽。',
      '水的質量 ＝ 溶液總質量 150 g − 食鹽 30 g ＝ 120 g 水（可拖曳藥匙／量筒，或於右上微調抽屜精準對數）。',
    ],
    evaluate: (state) => {
      const obs = state.solubilityObservation;
      if (!obs) {
        return {
          passed: false,
          scoreRatio: 0,
          feedback: '尚未偵測到配製數據！請前往「子實驗 3」調整溶質與水的克數。',
        };
      }

      if (obs.soluteId !== 'NaCl') {
        return {
          passed: false,
          scoreRatio: 0.2,
          feedback: '目前溶質並非食鹽！請在子實驗 3 切換溶質為「食鹽 (NaCl)」。',
        };
      }

      if (obs.temperatureC < 0 || obs.temperatureC > 100) {
        return {
          passed: false,
          scoreRatio: 0.25,
          feedback: '請將水溫維持在 0–100°C 液態水範圍內完成配製。',
        };
      }

      if (obs.precipitateG > 1e-6) {
        return {
          passed: false,
          scoreRatio: 0.4,
          feedback: `目前杯底尚有 ${obs.precipitateG.toFixed(1)} g 未溶解沉澱！請確認為 30 g 食鹽搭配 120 g 水。`,
        };
      }

      const totalOk = Math.abs(obs.solutionMassG - 150) <= 0.5;
      const pctOk = Math.abs(obs.actualConcentrationPct - 20) <= 0.15;
      const massPartsOk =
        Math.abs(obs.addedSoluteG - 30) <= 0.3 && Math.abs(obs.waterMassG - 120) <= 0.3;

      if (totalOk && pctOk && massPartsOk) {
        return {
          passed: true,
          scoreRatio: 1,
          feedback: `過關！已精準配製 ${obs.addedSoluteG.toFixed(1)} g 食鹽 ＋ ${obs.waterMassG.toFixed(1)} g 水，溶液總重 ${obs.solutionMassG.toFixed(1)} g、日常重量百分濃度 ${obs.actualConcentrationPct.toFixed(2)}%。`,
        };
      }

      return {
        passed: false,
        scoreRatio: 0.5,
        feedback: `目前配製為總重 ${obs.solutionMassG.toFixed(1)} g、濃度 ${obs.actualConcentrationPct.toFixed(2)}%（目標：總重 150.0 g、濃度 20.00%，即 30 g 食鹽 ＋ 120 g 水）。`,
        hint: '請在子實驗 3 將溶質調為 30 g、純水調為 120 g。',
      };
    },
  },
  {
    id: 'M02-T4',
    moduleId: 'M02',
    order: 4,
    title: '硝酸鉀降溫結晶預測與驗證',
    prompt:
      '前往「子實驗 3」，配製 80°C 飽和硝酸鉀溶液（例：100 g 水＋169.0 g 硝酸鉀）並執行 80°C → 20°C 降溫對照，再填入預測析出結晶克數。',
    targetSummary: '完成 80°C 飽和硝酸鉀降溫至 20°C 模擬驗證，並準確算出析出結晶克數 (137.4 g)',
    recommendedSubExp: 'sub3_solubility',
    hints: [
      '在子實驗 3 選「硝酸鉀 (KNO₃)」，開啟右上「教師示範／微調」抽屜將水設為 100 g、80°C 配至飽和 (169.0 g)，再按「執行 80°C → 20°C 降溫結晶對照」。',
      '80°C 溶解度 169.0 g/100g水，20°C 溶解度 31.6 g/100g水；降溫析出量 ＝ 169.0 − 31.6 ＝ 137.4 g。',
    ],
    evaluate: (state) => {
      const snap = state.t4CoolingVerifiedSnapshot;
      if (!isValidKno3CoolingSnapshot(snap)) {
        return {
          passed: false,
          scoreRatio: 0.2,
          feedback:
            '尚未完成「80°C 飽和硝酸鉀降溫至 20°C」對照驗證！請至子實驗 3 選硝酸鉀、設 80°C 恰好飽和後執行「80°C → 20°C」降溫結晶對照。',
          hint: '標準 100 g 水於 80°C 可溶 169.0 g KNO₃，設定初溫 80°C、目標 20°C 並點擊「執行降溫結晶對照」。',
        };
      }

      const predicted = parseFiniteNumber(state.t4PredictedCrystalInput);
      if (predicted === null || predicted < 0) {
        return {
          passed: false,
          scoreRatio: 0.55,
          feedback: '已完成降溫對照！請於作答欄填入預測析出結晶克數 (g) 再送出判分。',
        };
      }

      const engineCheck = computeCoolingCrystallization({
        soluteId: 'KNO3',
        initialTempC: 80,
        finalTempC: 20,
        addedSoluteG: snap.addedSoluteG,
        waterMassG: snap.waterMassG,
      });
      const expectedCrystalG = engineCheck.newlyCrystallizedG;

      if (Math.abs(predicted - expectedCrystalG) <= 0.5) {
        return {
          passed: true,
          scoreRatio: 1,
          feedback: `過關！${snap.waterMassG.toFixed(0)} g 水在 80°C 可溶 ${engineCheck.initialState.dissolvedG.toFixed(1)} g 硝酸鉀，降溫至 20°C 時僅能溶 ${engineCheck.finalState.dissolvedG.toFixed(1)} g，故析出 ${expectedCrystalG.toFixed(1)} g 結晶（滿足溶質質量守恆）。`,
        };
      }

      return {
        passed: false,
        scoreRatio: 0.7,
        feedback: `預測克數尚有落差：在 ${snap.waterMassG.toFixed(0)} g 水中，80°C 飽和溶量減去 20°C 飽和溶量即為析出結晶克數（約 ${expectedCrystalG.toFixed(1)} g）。`,
      };
    },
  },
] as const;

export function getM02MissionById(id: M02MissionId): M02MissionSpec {
  const found = M02_MISSIONS.find((m) => m.id === id);
  if (!found) {
    throw new Error(`Unknown M02 mission id: ${id}`);
  }
  return found;
}

export function evaluateM02Mission(
  id: M02MissionId,
  state: M02MissionRuntimeState,
): MissionCheckResult {
  return getM02MissionById(id).evaluate(state);
}
