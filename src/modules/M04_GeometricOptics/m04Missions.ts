import type { MissionCheckResult } from '../../types/simulation';
import type {
  GeoLensObservation,
  GeoRefractionObservation,
} from './geoOptics/mountGeoOptics.js';
import type { M04SubExperimentId } from './M04Module';
import type { SubExpVisionCorrectionObservation } from './SubExpVisionCorrection';

export type M04MissionId = 'M04-T1' | 'M04-T2' | 'M04-T3';

export interface M04MissionSpec {
  id: M04MissionId;
  order: number;
  title: string;
  prompt: string;
  recommendedSubExp: M04SubExperimentId;
  hints: readonly string[];
}

export interface M04MissionRuntimeState {
  refractionObservation: GeoRefractionObservation | null;
  glassTirTriggered: boolean;
  lensObservation: GeoLensObservation | null;
  eyeObservation: SubExpVisionCorrectionObservation | null;
  t1CriticalAngleInput: string;
}

export function createInitialM04MissionState(): M04MissionRuntimeState {
  return {
    refractionObservation: null,
    glassTirTriggered: false,
    lensObservation: null,
    eyeObservation: null,
    t1CriticalAngleInput: '',
  };
}

export const M04_MISSIONS: readonly M04MissionSpec[] = [
  {
    id: 'M04-T1',
    order: 1,
    title: '全反射與臨界角驗證',
    prompt:
      '前往「光的折射」，選擇「玻璃 → 空氣（n₁=1.50, n₂=1.00）」，拖曳雷射筆調大入射角觸發全反射後，填入測得的臨界角數值（單位 °）。',
    recommendedSubExp: 'sub3_refraction',
    hints: [
      '光由玻璃 (n₁=1.50) 射向空氣 (n₂=1.00) 滿足 sin(θc) = 1.00 / 1.50，臨界角約為 41.8°。',
      '可在底部快速切換介質為「玻璃→空氣」，再將雷射筆往左下方拖曳超過 41.8° 即可觸發全反射。',
    ],
  },
  {
    id: 'M04-T2',
    order: 2,
    title: '凸透鏡倒立放大 2 倍實像',
    prompt:
      '前往「透鏡」，選擇「凸透鏡」並將物體拖曳至 F 與 2F 之間，調出「倒立、放大約 2 倍（|m| ≈ 2.0）」的實像。',
    recommendedSubExp: 'sub4_lens',
    hints: [
      '當焦距 f = 80 cm、物距 p = 120 cm（介於 F 與 2F 之間）時，像距 q = 240 cm、放大率 |m| = 2.00×。',
      '可直接點選舞台下方「F~2F」快速定位，再微調物體位置讓放大率接近 2.00×。',
    ],
  },
  {
    id: 'M04-T3',
    order: 3,
    title: '近視眼視力矯正鏡片配對',
    prompt:
      '前往「視力矯正」，切換為「近視眼」，挑選正確矯正鏡片與適當焦距使平行光焦點精準落回視網膜。',
    recommendedSubExp: 'sub7_vision',
    hints: [
      '近視眼焦點落在視網膜前，配戴「凹透鏡」先發散光線即可使焦點後移精準落於視網膜上。',
    ],
  },
] as const;

export function evaluateM04Mission(
  missionId: M04MissionId,
  state: M04MissionRuntimeState,
): MissionCheckResult {
  if (missionId === 'M04-T1') {
    const obs = state.refractionObservation;
    const tirNow =
      obs !== null &&
      obs.subMode === 'interface' &&
      obs.n1 >= 1.48 &&
      obs.n2 <= 1.02 &&
      obs.isTotalInternalReflection;

    if (!state.glassTirTriggered && !tirNow) {
      return {
        passed: false,
        feedback: '請先在「光的折射」選擇「玻璃 → 空氣」（n₁=1.50, n₂=1.00）並調大入射角觸發全反射。',
      };
    }

    const parsed = Number.parseFloat(state.t1CriticalAngleInput.trim());
    if (!Number.isFinite(parsed)) {
      return {
        passed: false,
        feedback: '已觸發全反射！請輸入玻璃射向空氣之臨界角數值（單位 °）。',
      };
    }

    if (parsed >= 41.0 && parsed <= 42.8) {
      return {
        passed: true,
        feedback: `過關！玻璃射向空氣之臨界角約為 41.8°（你填入 ${parsed.toFixed(1)}°），已成功驗證全反射條件。`,
      };
    }

    return {
      passed: false,
      feedback: `輸入值 ${parsed.toFixed(1)}° 偏離玻璃臨界角範圍（約 41.5°–42.2°），請再微調確認。`,
    };
  }

  if (missionId === 'M04-T2') {
    const obs = state.lensObservation;
    if (!obs) {
      return {
        passed: false,
        feedback: '請先切換至「透鏡」單元調整凸透鏡物距。',
      };
    }
    if (obs.elementType !== 'convex-lens') {
      return {
        passed: false,
        feedback: '目前元件不是凸透鏡，請先切換為「凸透鏡」。',
      };
    }
    if (obs.nature !== 'real' || obs.orientation !== 'inverted' || obs.magnification === null) {
      return {
        passed: false,
        feedback: '目前未成倒立實像，請將物體置於焦點與兩倍焦距之間（F < p < 2F）。',
      };
    }
    const absM = Math.abs(obs.magnification);
    if (Math.abs(absM - 2.0) > 0.2) {
      return {
        passed: false,
        feedback: `目前放大率量值為 ${absM.toFixed(2)}×，請調整物距使 |m| 約為 2.0×（1.80×–2.20×）。`,
      };
    }
    if (obs.showScreen && !obs.isScreenFocused) {
      return {
        passed: false,
        feedback: '光源模式下請拖曳右側紙屏至像距位置對焦，使光斑清晰聚焦。',
      };
    }
    return {
      passed: true,
      feedback: `過關！成功以凸透鏡形成倒立、放大 ${absM.toFixed(2)} 倍的實像。`,
    };
  }

  const eye = state.eyeObservation;
  if (!eye) {
    return {
      passed: false,
      feedback: '請先切換至「視力矯正」為近視眼配戴矯正鏡片。',
    };
  }
  if (eye.visionType !== 'myopia') {
    return {
      passed: false,
      feedback: '請先將眼球視力狀況切換為「近視眼」。',
    };
  }
  if (eye.selectedLens !== 'concave_lens') {
    return {
      passed: false,
      feedback: '近視眼像成在視網膜前，請改選「凹透鏡」先發散光線。',
    };
  }
  if (!eye.isCorrected || !eye.isFocusOnRetina) {
    return {
      passed: false,
      feedback: '鏡片種類正確，請微調凹透鏡焦距使焦點精準落在視網膜上。',
    };
  }
  return {
    passed: true,
    feedback: '過關！近視眼配戴適當焦距之凹透鏡後，平行光焦點已精準落回視網膜上。',
  };
}
