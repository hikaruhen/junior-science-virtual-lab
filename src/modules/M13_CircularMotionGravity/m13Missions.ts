import type { MissionCheckResult } from '../../types/simulation';
import type { M13SubExperimentId } from './M13Module';
import type { SubExpCircularMotionObservation } from './SubExpCircularMotion';
import type { SubExpGravityKeplerObservation } from './SubExpGravityKepler';
import type { SubExpRubberStopperObservation } from './SubExpRubberStopper';

export type M13MissionId = 'M13-T1' | 'M13-T2' | 'M13-T3';

export interface M13MissionSpec {
  id: M13MissionId;
  order: number;
  title: string;
  prompt: string;
  recommendedSubExp: M13SubExperimentId;
  hints: readonly string[];
}

export interface M13MissionRuntimeState {
  circularObs: SubExpCircularMotionObservation | null;
  rubberObs: SubExpRubberStopperObservation | null;
  gravityObs: SubExpGravityKeplerObservation | null;
  /** 任務 1：已於子實驗 1 成功剪斷細繩並沿切線命中圓外靶心 */
  t1TargetHitLatched: boolean;
}

export function createInitialM13MissionState(): M13MissionRuntimeState {
  return {
    circularObs: null,
    rubberObs: null,
    gravityObs: null,
    t1TargetHitLatched: false,
  };
}

export const M13_MISSIONS: readonly M13MissionSpec[] = [
  {
    id: 'M13-T1',
    order: 1,
    title: '剪斷細繩切線精準擊靶',
    prompt:
      '前往「子實驗 1：等速率圓周運動與剪斷細繩」，調整旋轉角度並在合適切線點按下「剪斷細繩」，使飛出的小球精準沿切線擊中圓外靶心。',
    recommendedSubExp: 'sub1_circular_cut',
    hints: [
      '可開啟「切線導引線」觀察小球當下切線方向是否對準靶心，或利用角度微調對準後再點擊「剪斷細繩」。',
      '細繩剪斷後向心力瞬間歸零，小球依慣性沿切線等速度直線飛出，絕非沿半徑往外飛。',
    ],
  },
  {
    id: 'M13-T2',
    order: 2,
    title: '4 倍砝碼穩定頻率變為 2 倍',
    prompt:
      '前往「子實驗 2：手搖橡皮塞向心力實驗」，保持迴轉半徑與橡皮塞質量不變，分別在基準砝碼（如 1 個）與 4 倍砝碼（如 4 個）達成紙夾停穩平衡並按「記錄數據」，驗證新穩定頻率為原頻率的 2 倍。',
    recommendedSubExp: 'sub2_rubber_stopper',
    hints: [
      '先選「1 個砝碼」，調整轉動頻率至等於「平衡目標頻率」使紙夾停穩，按下「記錄數據」。',
      '再改選「4 個砝碼」（向心力增為 4 倍），將頻率調為原本的 2 倍使紙夾再度停穩並按「記錄數據」，即可驗證 f ∝ √M！',
    ],
  },
  {
    id: 'M13-T3',
    order: 3,
    title: '穩定橢圓軌道與克卜勒面積掃描',
    prompt:
      '前往「子實驗 3：萬有引力與克卜勒行星軌道」，調整衛星發射切線初速進入「不墜毀也不逃逸」的穩定橢圓軌道，並開啟「克卜勒等時面積掃描」驗證等時間掃過等面積。',
    recommendedSubExp: 'sub3_gravity_kepler',
    hints: [
      '當切線初速介於第一宇宙速度 v₁ (=1.00) 與第二宇宙速度 v₂ (≈1.41) 之間（例如 1.20 v₁），衛星會形成穩定橢圓軌道。',
      '開啟「開啟克卜勒等時面積掃描」按鈕，比對近日點與遠日點兩個等時扇形面積誤差小於 2% 即過關！',
    ],
  },
] as const;

export function findFourToOneRubberTrialPair(
  obs: SubExpRubberStopperObservation | null,
): { lowFreqHz: number; highFreqHz: number; freqRatio: number } | null {
  if (!obs) return null;
  const balanced = obs.recordedBalancedTrials.filter((t) => t.isBalanced);
  for (let i = 0; i < balanced.length; i++) {
    for (let j = i + 1; j < balanced.length; j++) {
      const a = balanced[i];
      const b = balanced[j];
      const sameRadius = Math.abs(a.radiusM - b.radiusM) <= 0.015;
      const sameStopper = Math.abs(a.stopperMassKg - b.stopperMassKg) <= 0.002;
      if (!sameRadius || !sameStopper) continue;
      const low = a.hangingMassKg < b.hangingMassKg ? a : b;
      const high = a.hangingMassKg < b.hangingMassKg ? b : a;
      if (low.hangingMassKg <= 0 || low.driveFrequencyHz <= 0) continue;
      const massRatio = high.hangingMassKg / low.hangingMassKg;
      const freqRatio = high.driveFrequencyHz / low.driveFrequencyHz;
      if (massRatio >= 3.8 && massRatio <= 4.2 && freqRatio >= 1.85 && freqRatio <= 2.15) {
        return {
          lowFreqHz: low.driveFrequencyHz,
          highFreqHz: high.driveFrequencyHz,
          freqRatio,
        };
      }
    }
  }
  return null;
}

export function evaluateM13Mission(
  missionId: M13MissionId,
  state: M13MissionRuntimeState,
): MissionCheckResult {
  if (missionId === 'M13-T1') {
    const hitNow = Boolean(state.circularObs?.isCut && state.circularObs?.targetHit);
    if (state.t1TargetHitLatched || hitNow) {
      return {
        passed: true,
        feedback:
          '過關！已成功於目標切線點剪斷細繩，驗證小球因慣性沿切線等速度直線飛出並精準命中圓外靶心。',
      };
    }
    if (state.circularObs?.isCut) {
      return {
        passed: false,
        feedback:
          '細繩已剪斷但飛出切線未命中圓外靶心，請重設並開啟「切線導引線」對準靶心時機再剪斷。',
      };
    }
    return {
      passed: false,
      feedback: '請前往子實驗 1 調整小球位置並按下「剪斷細繩」，使切線飛出軌跡擊中圓外靶心。',
    };
  }

  if (missionId === 'M13-T2') {
    const pair = findFourToOneRubberTrialPair(state.rubberObs);
    if (pair) {
      return {
        passed: true,
        feedback: `過關！在相同半徑下砝碼增為 4 倍時，穩定頻率由 ${pair.lowFreqHz.toFixed(2)} Hz 升至 ${pair.highFreqHz.toFixed(2)} Hz（倍率 ${pair.freqRatio.toFixed(2)}× ≈ 2.00×），成功驗證 f ∝ √M。`,
      };
    }
    const balancedCount =
      state.rubberObs?.recordedBalancedTrials.filter((t) => t.isBalanced).length ?? 0;
    return {
      passed: false,
      feedback:
        balancedCount === 0
          ? '尚未記錄任何紙夾停穩平衡數據。請在子實驗 2 分別於 1 個與 4 個砝碼達成平衡並點擊「記錄數據」。'
          : `目前已記錄 ${balancedCount} 筆平衡數據，尚未湊齊相同半徑下「砝碼比 4:1、頻率比 2:1」的兩組平衡記錄。`,
    };
  }

  // M13-T3
  const grav = state.gravityObs;
  if (!grav) {
    return {
      passed: false,
      feedback: '請先切換至子實驗 3「萬有引力與克卜勒行星軌道」操作衛星軌道模擬。',
    };
  }
  if (grav.orbitRegime !== 'elliptical' || grav.crashed) {
    return {
      passed: false,
      feedback:
        grav.orbitRegime === 'crash' || grav.crashed
          ? '目前初速過慢導致衛星墜毀，請將切線初速調至 v₁ 與 v₂ 之間（例如 1.20 v₁）。'
          : grav.orbitRegime === 'escape'
            ? '目前初速達逃逸速度以上，請將切線初速調低至 1.05–1.35 v₁ 形成封閉橢圓軌道。'
            : '目前為正圓軌道，請微調切線初速（例如 1.20 v₁）以形成具明顯近日點與遠日點的穩定橢圓軌道。',
    };
  }
  if (!grav.showKeplerSectors) {
    return {
      passed: false,
      feedback: '已進入穩定橢圓軌道！請點擊「開啟克卜勒等時面積掃描」以驗證克卜勒第二定律。',
    };
  }
  if (grav.keplerRelativeDiff !== null && grav.keplerRelativeDiff <= 0.02) {
    return {
      passed: true,
      feedback: `過關！衛星已進入穩定橢圓軌道（v₀ = ${grav.tangentialSpeed.toFixed(2)} v₁），近日點與遠日點等時掃掠面積相對誤差僅 ${(grav.keplerRelativeDiff * 100).toFixed(2)}%，驗證克卜勒第二定律！`,
    };
  }
  return {
    passed: false,
    feedback: '請確認軌道處於封閉穩定橢圓並開啟等時面積掃描。',
  };
}
