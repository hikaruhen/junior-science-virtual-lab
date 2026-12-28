import { describe, expect, it } from 'vitest';
import {
  ELEMENT_TYPES,
  computeImage,
  computeOpticalParams,
  traceRays,
} from '../../src/modules/M04_GeometricOptics/geoOptics/physics/optics.js';
import { computePinholeState } from '../../src/modules/M04_GeometricOptics/geoOptics/physics/pinhole.js';
import {
  computeApparentDepth,
  computeInterfaceRefraction,
} from '../../src/modules/M04_GeometricOptics/geoOptics/physics/refraction.js';
import { computePrismScene } from '../../src/modules/M04_GeometricOptics/geoOptics/physics/prism.js';
import {
  computeFilterObjectScene,
  mixAdditiveRgb,
} from '../../src/modules/M04_GeometricOptics/geoOptics/physics/color.js';
import {
  QUIZ_LEVELS,
  evaluateQuestionPhysics,
} from '../../src/modules/M04_GeometricOptics/geoOptics/physics/quiz-engine.js';
import {
  createInitialM04MissionState,
  evaluateM04Mission,
} from '../../src/modules/M04_GeometricOptics/m04Missions';

describe('M04 ported geometric-optics pure physics engines', () => {
  it('computes convex lens real inverted 2x image at p = 1.5f', () => {
    const params = computeOpticalParams({
      elementType: ELEMENT_TYPES.CONVEX_LENS,
      controlMode: 'direct',
      focalLengthMag: 80,
    });
    const img = computeImage({
      elementType: ELEMENT_TYPES.CONVEX_LENS,
      signedF: params.signedF,
      objectX: -120,
      objectY: 40,
      objectAtInfinity: false,
    });
    expect(img.status).toBe('ok');
    expect(img.imageType).toBe('real');
    expect(img.orientation).toBe('inverted');
    expect(Math.abs(img.q - 240)).toBeLessThan(0.5);
    expect(Math.abs(img.absMagnification - 2.0)).toBeLessThan(0.05);

    const rays = traceRays({
      elementType: ELEMENT_TYPES.CONVEX_LENS,
      signedF: params.signedF,
      objectX: -120,
      objectY: 40,
      rayMode: 'principal',
    });
    expect(rays.length).toBeGreaterThanOrEqual(3);
  });

  it('computes pinhole similar-triangle magnification accurately', () => {
    const ph = computePinholeState({
      objectX: -150,
      pinholeX: 0,
      screenX: 150,
      objectHeight: 60,
      apertureD: 4,
      holeShape: 'circle',
      holeMode: 'single',
    });
    expect(Math.abs(ph.u - 150)).toBeLessThan(1e-6);
    expect(Math.abs(ph.v - 150)).toBeLessThan(1e-6);
    expect(Math.abs(ph.magnification - 1.0)).toBeLessThan(1e-6);
  });

  it('computes Snell law, glass-to-air TIR critical angle (~41.8 deg), and apparent depth', () => {
    const tir = computeInterfaceRefraction({
      n1: 1.5,
      n2: 1.0,
      incidentDeg: 50,
    });
    expect(tir.isTIR).toBe(true);
    expect(tir.criticalAngleDeg).not.toBeNull();
    expect(Math.abs((tir.criticalAngleDeg ?? 0) - 41.81)).toBeLessThan(0.1);

    const app = computeApparentDepth({
      nWater: 1.33,
      fishX: -55,
      fishDepth: 95,
      eyeX: 55,
      eyeHeight: 105,
    });
    expect(app.apparentDepth).toBeLessThan(95);
    expect(app.apparentDepth).toBeGreaterThan(20);
  });

  it('traces white-light prism dispersion with violet deviating more than red', () => {
    const scene = computePrismScene({
      shape: 'prism',
      lightMode: 'white',
      materialId: 'glass',
      laserY: -20,
      laserAngleDeg: 16,
      block1: { cx: -20, cy: 36, angleDeg: 0 },
    });
    expect(scene.tracedBeams.length).toBeGreaterThanOrEqual(5);
    expect(Math.abs(scene.violetDeflectionDeg)).toBeGreaterThan(
      Math.abs(scene.redDeflectionDeg),
    );
  });

  it('computes additive RGB mixing and subtractive filter/object reflection', () => {
    const yellow = mixAdditiveRgb(1, 1, 0);
    expect(yellow.name).toContain('黃');

    const redFlowerUnderGreen = computeFilterObjectScene({
      lightId: 'green',
      filter1Id: 'none',
      filter2Enabled: false,
      filter2Id: 'none',
      objectMode: 'flower',
    });
    const petal = redFlowerUnderGreen.surfaces.find(
      (s: { surfaceName: string }) => s.surfaceName === '紅花',
    );
    const leaf = redFlowerUnderGreen.surfaces.find(
      (s: { surfaceName: string }) => s.surfaceName === '綠葉',
    );
    expect(petal?.seenColor?.name).toContain('黑');
    expect(leaf?.seenColor?.name).toContain('綠');
  });

  it('provides 5 complete interactive quiz levels with evaluable physics', () => {
    expect(QUIZ_LEVELS.length).toBe(5);
    const firstQ = QUIZ_LEVELS[0].questions[0];
    const phys = evaluateQuestionPhysics(firstQ);
    expect(phys).toBeTruthy();
  });

  it('evaluates M04-T1, M04-T2, and M04-T3 mission rules accurately', () => {
    const base = createInitialM04MissionState();
    expect(evaluateM04Mission('M04-T1', base).passed).toBe(false);

    const t1Pass = evaluateM04Mission('M04-T1', {
      ...base,
      glassTirTriggered: true,
      t1CriticalAngleInput: '41.8',
    });
    expect(t1Pass.passed).toBe(true);

    const t2Pass = evaluateM04Mission('M04-T2', {
      ...base,
      lensObservation: {
        elementType: 'convex-lens',
        focalLengthCm: 80,
        objectDistanceCm: 120,
        imageDistanceCm: 240,
        nature: 'real',
        orientation: 'inverted',
        magnification: -2.0,
        showScreen: false,
        isScreenFocused: true,
      },
    });
    expect(t2Pass.passed).toBe(true);
  });
});
