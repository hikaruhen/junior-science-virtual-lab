import { describe, expect, it } from 'vitest';
import {
  OPTICAL_MEDIA,
  applyColorFilter,
  computeApparentDepth,
  computeEyeOpticsDetail,
  computeFresnelReflectance,
  computePerceivedObjectColor,
  computePinholeImaging,
  computePrismDispersion,
  computeReflectionLaw,
  computeSnellRefraction,
  evaluateEyeCorrection,
  getPrismDispersionOrder,
  getUnmodeledWaveOpticsNotice,
  reflectVector2D,
  refractVector2D,
  solveOpticalImaging,
  traceApparentDepthDarkroom,
  tracePlaneMirrorDarkroom,
  traceSemicircleBlockDarkroom,
  type Vector2D,
} from '../../src/engines/opticsEngine';

/** 檢查點 P 是否落在由兩點 (a, b) 延伸出的直線上 */
function distancePointToLine(p: Vector2D, a: Vector2D, b: Vector2D): number {
  const num = Math.abs((b.y - a.y) * p.x - (b.x - a.x) * p.y + b.x * a.y - b.y * a.x);
  const den = Math.hypot(b.y - a.y, b.x - a.x);
  return num / den;
}

describe('opticsEngine: 反射定律與 2D 向量反射', () => {
  it('verifies incident angle equals reflected angle including observable zero at normal incidence', () => {
    const normal = computeReflectionLaw(0);
    expect(normal.reflectedState.kind).toBe('value');
    expect(normal.reflectedAngleDeg).toBe(0);
    expect(normal.deviationAngleDeg).toBe(180);

    const oblique = computeReflectionLaw(35);
    expect(oblique.reflectedAngleDeg).toBe(35);
    expect(oblique.deviationAngleDeg).toBe(110);
  });

  it('preserves reflection symmetry for 2D vector reflection and rejects invalid angles', () => {
    const rLeft = reflectVector2D({ x: 1, y: -1 }, { x: 0, y: 1 });
    const rRight = reflectVector2D({ x: -1, y: -1 }, { x: 0, y: 1 });
    expect(rLeft).not.toBeNull();
    expect(rRight).not.toBeNull();
    expect(rLeft!.x).toBeCloseTo(-rRight!.x, 10);
    expect(rLeft!.y).toBeCloseTo(rRight!.y, 10);
    expect(Math.hypot(rLeft!.x, rLeft!.y)).toBeCloseTo(1, 10);

    expect(computeReflectionLaw(-5).reflectedState.kind).toBe('invalid');
    expect(computeReflectionLaw(95).reflectedState.kind).toBe('invalid');
    expect(computeReflectionLaw(Number.NaN).reflectedState.kind).toBe('invalid');
  });
});

describe('opticsEngine: 司乃耳折射定律、臨界角與全反射', () => {
  it('computes Snell refraction and reversibility between air and water', () => {
    const airToWater = computeSnellRefraction({
      n1: OPTICAL_MEDIA.air.refractiveIndex,
      n2: OPTICAL_MEDIA.water.refractiveIndex,
      incidentAngleDeg: 30,
    });
    expect(airToWater.isTotalInternalReflection).toBe(false);
    expect(airToWater.refractedAngleDeg).not.toBeNull();
    expect(airToWater.criticalAngleState.kind).toBe('invalid');

    const expectedTheta2 = (Math.asin(Math.sin(Math.PI / 6) / 1.333) * 180) / Math.PI;
    expect(airToWater.refractedAngleDeg!).toBeCloseTo(expectedTheta2, 6);

    // 光路可逆性：從水以該折射角射回空氣，折射角應還原為 30°
    const waterToAir = computeSnellRefraction({
      n1: OPTICAL_MEDIA.water.refractiveIndex,
      n2: OPTICAL_MEDIA.air.refractiveIndex,
      incidentAngleDeg: airToWater.refractedAngleDeg!,
    });
    expect(waterToAir.isTotalInternalReflection).toBe(false);
    expect(waterToAir.refractedAngleDeg!).toBeCloseTo(30, 6);
  });

  it('detects critical angle and total internal reflection for acrylic to air', () => {
    const nAcrylic = OPTICAL_MEDIA.acrylic.refractiveIndex; // 1.49
    const criticalExpected = (Math.asin(1 / nAcrylic) * 180) / Math.PI; // ~42.16°

    const atCritical = computeSnellRefraction({
      n1: nAcrylic,
      n2: 1.0,
      incidentAngleDeg: criticalExpected,
    });
    expect(atCritical.criticalAngleDeg!).toBeCloseTo(criticalExpected, 6);
    expect(atCritical.isAtCriticalAngle).toBe(true);
    expect(atCritical.isTotalInternalReflection).toBe(false);
    expect(atCritical.refractedAngleDeg!).toBeCloseTo(90, 5);

    const tir = computeSnellRefraction({
      n1: nAcrylic,
      n2: 1.0,
      incidentAngleDeg: 50,
    });
    expect(tir.isTotalInternalReflection).toBe(true);
    expect(tir.refractedAngleDeg).toBeNull();
    expect(tir.refractedState.kind).toBe('invalid');
    expect(tir.reflectedAngleDeg).toBe(50);

    // 2D 向量折射在全反射時應回傳 null
    const vecTIR = refractVector2D({ x: Math.sin(50 * Math.PI / 180), y: -Math.cos(50 * Math.PI / 180) }, { x: 0, y: 1 }, nAcrylic, 1.0);
    expect(vecTIR).toBeNull();
  });

  it('rejects refractive index below 1 as invalid', () => {
    const bad = computeSnellRefraction({ n1: 0.8, n2: 1.5, incidentAngleDeg: 20 });
    expect(bad.refractedState.kind).toBe('invalid');
    expect(bad.criticalAngleState.kind).toBe('invalid');
  });
});

describe('opticsEngine: 視深計算', () => {
  it('computes paraxial apparent depth, zero depth boundary, and oblique viewing reduction', () => {
    const zeroDepth = computeApparentDepth({ realDepth: 0, nObject: 1.333, nObserver: 1.0 });
    expect(zeroDepth.state.kind).toBe('value');
    expect(zeroDepth.apparentDepth).toBe(0);

    const normalView = computeApparentDepth({ realDepth: 12, nObject: 1.5, nObserver: 1.0 });
    expect(normalView.apparentDepth!).toBeCloseTo(8, 8);

    const obliqueView = computeApparentDepth({
      realDepth: 12,
      nObject: 1.5,
      nObserver: 1.0,
      viewingAngleDeg: 45,
    });
    // 斜視時視深比正視更淺
    expect(obliqueView.apparentDepth!).toBeLessThan(normalView.apparentDepth!);
  });
});

describe('opticsEngine: 薄透鏡與球面鏡高斯成像 + 三條特殊光線', () => {
  it('covers all 6 zones of converging convex lens and verifies all 3 principal rays intersect at image', () => {
    const f = 10;

    // 1. p = Infinity
    const inf = solveOpticalImaging({ elementType: 'convex_lens', focalLengthMagnitude: f, objectDistance: Infinity });
    expect(inf.zone).toBe('infinity');
    expect(inf.nature).toBe('real');
    expect(inf.sizeComparison).toBe('point');
    expect(inf.imageDistance).toBe(f);

    // 2. p > 2f -> 倒立縮小實像
    const beyond2f = solveOpticalImaging({ elementType: 'convex_lens', focalLengthMagnitude: f, objectDistance: 30, objectHeight: 6 });
    expect(beyond2f.zone).toBe('beyond_2f');
    expect(beyond2f.nature).toBe('real');
    expect(beyond2f.orientation).toBe('inverted');
    expect(beyond2f.sizeComparison).toBe('diminished');
    expect(beyond2f.imageDistance!).toBeCloseTo(15, 8);
    expect(beyond2f.magnification!).toBeCloseTo(-0.5, 8);

    // 3. p = 2f -> 倒立等大實像
    const at2f = solveOpticalImaging({ elementType: 'convex_lens', focalLengthMagnitude: f, objectDistance: 20, objectHeight: 6 });
    expect(at2f.zone).toBe('at_2f');
    expect(at2f.nature).toBe('real');
    expect(at2f.orientation).toBe('inverted');
    expect(at2f.sizeComparison).toBe('same');
    expect(at2f.imageDistance!).toBeCloseTo(20, 8);
    expect(at2f.magnification!).toBeCloseTo(-1, 8);

    // 4. f < p < 2f -> 倒立放大實像 (放大 2 倍例)
    const between = solveOpticalImaging({ elementType: 'convex_lens', focalLengthMagnitude: f, objectDistance: 15, objectHeight: 5 });
    expect(between.zone).toBe('between_f_and_2f');
    expect(between.nature).toBe('real');
    expect(between.orientation).toBe('inverted');
    expect(between.sizeComparison).toBe('magnified');
    expect(between.imageDistance!).toBeCloseTo(30, 8);
    expect(between.magnification!).toBeCloseTo(-2, 8);

    // 驗證三條特殊光線皆精確交會於實像端點 imagePosition
    expect(between.specialRays).toHaveLength(3);
    for (const ray of between.specialRays) {
      const outSeg = ray.realSegments[1];
      expect(distancePointToLine(between.imagePosition!, outSeg.from, outSeg.to)).toBeLessThan(1e-7);
    }

    // 5. p = f -> 不成像 (invalid)
    const atF = solveOpticalImaging({ elementType: 'convex_lens', focalLengthMagnitude: f, objectDistance: 10 });
    expect(atF.zone).toBe('at_f');
    expect(atF.nature).toBe('none');
    expect(atF.imageDistanceState.kind).toBe('invalid');
    expect(atF.specialRays).toHaveLength(2);

    // 6. p < f -> 正立放大虛像
    const withinF = solveOpticalImaging({ elementType: 'convex_lens', focalLengthMagnitude: f, objectDistance: 5, objectHeight: 4 });
    expect(withinF.zone).toBe('within_f');
    expect(withinF.nature).toBe('virtual');
    expect(withinF.orientation).toBe('upright');
    expect(withinF.sizeComparison).toBe('magnified');
    expect(withinF.imageDistance!).toBeCloseTo(-10, 8);
    expect(withinF.magnification!).toBeCloseTo(2, 8);
    for (const ray of withinF.specialRays) {
      expect(ray.virtualExtensions).toHaveLength(1);
      const ext = ray.virtualExtensions[0];
      expect(ext.to.x).toBeCloseTo(withinF.imagePosition!.x, 7);
      expect(ext.to.y).toBeCloseTo(withinF.imagePosition!.y, 7);
    }
  });

  it('handles diverging concave lens, concave mirror, convex mirror, and left-right mirror symmetry', () => {
    const concaveLens = solveOpticalImaging({ elementType: 'concave_lens', focalLengthMagnitude: 10, objectDistance: 10, objectHeight: 8 });
    expect(concaveLens.nature).toBe('virtual');
    expect(concaveLens.orientation).toBe('upright');
    expect(concaveLens.sizeComparison).toBe('diminished');
    expect(concaveLens.imageDistance!).toBeCloseTo(-5, 8);
    expect(concaveLens.magnification!).toBeCloseTo(0.5, 8);

    const concaveMirror = solveOpticalImaging({ elementType: 'concave_mirror', focalLengthMagnitude: 10, objectDistance: 15, objectHeight: 6 });
    expect(concaveMirror.nature).toBe('real');
    expect(concaveMirror.imageDistance!).toBeCloseTo(30, 8);
    // 凹面鏡實像位在鏡前同一側 (-x)
    expect(concaveMirror.imagePosition!.x).toBeCloseTo(-30, 8);
    for (const ray of concaveMirror.specialRays) {
      const outSeg = ray.realSegments[1];
      expect(distancePointToLine(concaveMirror.imagePosition!, outSeg.from, outSeg.to)).toBeLessThan(1e-7);
    }

    const convexMirror = solveOpticalImaging({ elementType: 'convex_mirror', focalLengthMagnitude: 10, objectDistance: 10, objectHeight: 6 });
    expect(convexMirror.nature).toBe('virtual');
    expect(convexMirror.orientation).toBe('upright');
    expect(convexMirror.sizeComparison).toBe('diminished');
    expect(convexMirror.imagePosition!.x).toBeCloseTo(5, 8);
    for (const ray of convexMirror.specialRays) {
      expect(ray.virtualExtensions[0].to.x).toBeCloseTo(convexMirror.imagePosition!.x, 7);
      expect(ray.virtualExtensions[0].to.y).toBeCloseTo(convexMirror.imagePosition!.y, 7);
    }

    // 左右擺向對稱性檢查：將物體換至右側，所有數值大小應完全相同，僅 x 座標反號
    const leftSide = solveOpticalImaging({ elementType: 'convex_lens', focalLengthMagnitude: 12, objectDistance: 18, objectHeight: 5, objectSide: 'left' });
    const rightSide = solveOpticalImaging({ elementType: 'convex_lens', focalLengthMagnitude: 12, objectDistance: 18, objectHeight: 5, objectSide: 'right' });
    expect(rightSide.imageDistance!).toBeCloseTo(leftSide.imageDistance!, 8);
    expect(rightSide.magnification!).toBeCloseTo(leftSide.magnification!, 8);
    expect(rightSide.imagePosition!.x).toBeCloseTo(-leftSide.imagePosition!.x, 8);
    expect(rightSide.imagePosition!.y).toBeCloseTo(leftSide.imagePosition!.y, 8);
  });

  it('rejects invalid focal length or object distance and exposes unmodeled wave optics state', () => {
    const invalid = solveOpticalImaging({ elementType: 'convex_lens', focalLengthMagnitude: -5, objectDistance: 10 });
    expect(invalid.imageDistanceState.kind).toBe('invalid');

    const unmodeled = getUnmodeledWaveOpticsNotice();
    expect(unmodeled.kind).toBe('unmodeled');
    if (unmodeled.kind === 'unmodeled') {
      expect(unmodeled.display).toBe('—');
    }
  });
});

describe('opticsEngine: 視力矯正、三稜鏡色散與色光視覺', () => {
  it('validates eye correction, prism dispersion refractive index ordering, and RGB color perception', () => {
    expect(evaluateEyeCorrection('myopia', 'concave_lens').isCorrected).toBe(true);
    expect(evaluateEyeCorrection('myopia', 'convex_lens').isCorrected).toBe(false);
    expect(evaluateEyeCorrection('hyperopia', 'convex_lens').isCorrected).toBe(true);

    const dispersion = getPrismDispersionOrder();
    expect(dispersion[0].colorZh).toBe('紅');
    expect(dispersion[dispersion.length - 1].colorZh).toBe('紫');
    // 紫光折射率大於紅光（偏折角度最大）
    expect(dispersion[dispersion.length - 1].typicalGlassN).toBeGreaterThan(dispersion[0].typicalGlassN);

    // 綠光照射紅色物體 -> 呈現黑色；白光照射黃色物體 -> 黃色
    expect(
      computePerceivedObjectColor({ r: false, g: true, b: false }, { r: true, g: false, b: false }).colorNameZh,
    ).toBe('黑色');
    expect(
      computePerceivedObjectColor({ r: true, g: true, b: true }, { r: true, g: true, b: false }).colorNameZh,
    ).toBe('黃色');
  });
});

describe('opticsEngine: 暗房雷射反射／折射／全反射多段光跡與視深雙光路', () => {
  it('computes Fresnel reflectance energy conservation, reversibility, and TIR', () => {
    const normal = computeFresnelReflectance(1.0, 1.5, 0);
    expect(normal.isTotalInternalReflection).toBe(false);
    expect(normal.reflectance).toBeCloseTo(0.04, 8);
    expect(normal.reflectance + normal.transmittance).toBeCloseTo(1, 10);

    const airToGlass = computeSnellRefraction({ n1: 1.0, n2: 1.5, incidentAngleDeg: 40 });
    const fForward = computeFresnelReflectance(1.0, 1.5, 40);
    const fReverse = computeFresnelReflectance(1.5, 1.0, airToGlass.refractedAngleDeg!);
    expect(fForward.reflectance).toBeCloseTo(fReverse.reflectance, 8);

    const tir = computeFresnelReflectance(1.49, 1.0, 50);
    expect(tir.isTotalInternalReflection).toBe(true);
    expect(tir.reflectance).toBe(1);
    expect(tir.transmittance).toBe(0);
  });

  it('traces plane mirror darkroom laser rays with 0° normal incidence and left-right symmetry', () => {
    const normalTrace = tracePlaneMirrorDarkroom({ signedIncidentAngleDeg: 0 });
    expect(normalTrace.incidentState.kind).toBe('value');
    expect(normalTrace.reflectedState.kind).toBe('value');
    expect(normalTrace.incidentAngleDeg).toBe(0);
    expect(normalTrace.reflectedAngleDeg).toBe(0);
    expect(normalTrace.sourcePosition.x).toBe(0);
    expect(normalTrace.reflectedEndpoint.x).toBe(0);
    expect(normalTrace.segments).toHaveLength(2);

    const leftTrace = tracePlaneMirrorDarkroom({ signedIncidentAngleDeg: -38 });
    const rightTrace = tracePlaneMirrorDarkroom({ signedIncidentAngleDeg: 38 });
    expect(leftTrace.reflectedAngleDeg).toBe(38);
    expect(rightTrace.reflectedAngleDeg).toBe(38);
    expect(leftTrace.sourcePosition.x).toBeCloseTo(-rightTrace.sourcePosition.x, 8);
    expect(leftTrace.sourcePosition.y).toBeCloseTo(rightTrace.sourcePosition.y, 8);
    expect(leftTrace.reflectedEndpoint.x).toBeCloseTo(-rightTrace.reflectedEndpoint.x, 8);
    expect(leftTrace.reflectedEndpoint.y).toBeCloseTo(rightTrace.reflectedEndpoint.y, 8);
    expect(leftTrace.reflectedEndpoint.x).toBeGreaterThan(0);

    const invalidTrace = tracePlaneMirrorDarkroom({ signedIncidentAngleDeg: 95 });
    expect(invalidTrace.incidentState.kind).toBe('invalid');
    expect(invalidTrace.segments).toHaveLength(0);
  });

  it('traces semicircle acrylic block air-to-medium, medium-to-air refraction, and TIR with zero refracted rays', () => {
    const nAcrylic = OPTICAL_MEDIA.acrylic.refractiveIndex;

    // 1. 空氣 -> 壓克力：折射光線於圓弧面正交射出，內外兩段必須共線
    const airToAcrylic = traceSemicircleBlockDarkroom({
      direction: 'air_to_medium',
      mediumRefractiveIndex: nAcrylic,
      signedIncidentAngleDeg: -40,
      blockRadiusCm: 6,
    });
    expect(airToAcrylic.isTotalInternalReflection).toBe(false);
    expect(airToAcrylic.refractedAngleDeg!).toBeLessThan(40);
    const refractedInside = airToAcrylic.segments.find((s) => s.id === 'semi-refracted-inside')!;
    const refractedOutside = airToAcrylic.segments.find((s) => s.id === 'semi-refracted-outside')!;
    expect(distancePointToLine(refractedOutside.to, refractedInside.from, refractedInside.to)).toBeLessThan(1e-7);

    // 2. 壓克力 -> 空氣（小於臨界角 30° < 42.16°）：入射段正交共線，折射角大於入射角
    const acrylicToAirSub = traceSemicircleBlockDarkroom({
      direction: 'medium_to_air',
      mediumRefractiveIndex: nAcrylic,
      signedIncidentAngleDeg: -30,
      blockRadiusCm: 6,
    });
    expect(acrylicToAirSub.isTotalInternalReflection).toBe(false);
    expect(acrylicToAirSub.refractedAngleDeg!).toBeGreaterThan(30);
    expect(acrylicToAirSub.refractedExitPoint).not.toBeNull();
    const entryAir = acrylicToAirSub.segments.find((s) => s.id === 'semi-med-incident-air')!;
    const entryInside = acrylicToAirSub.segments.find((s) => s.id === 'semi-med-incident-inside')!;
    expect(distancePointToLine(entryAir.from, entryInside.from, entryInside.to)).toBeLessThan(1e-7);

    // 左右對稱性驗證
    const acrylicToAirSubMirror = traceSemicircleBlockDarkroom({
      direction: 'medium_to_air',
      mediumRefractiveIndex: nAcrylic,
      signedIncidentAngleDeg: 30,
      blockRadiusCm: 6,
    });
    expect(acrylicToAirSub.refractedExitPoint!.x).toBeCloseTo(-acrylicToAirSubMirror.refractedExitPoint!.x, 8);
    expect(acrylicToAirSub.refractedExitPoint!.y).toBeCloseTo(acrylicToAirSubMirror.refractedExitPoint!.y, 8);

    // 3. 壓克力 -> 空氣（超過臨界角 50° > 42.16°）：完全無折射光、全反射強度 100%
    const acrylicToAirTIR = traceSemicircleBlockDarkroom({
      direction: 'medium_to_air',
      mediumRefractiveIndex: nAcrylic,
      signedIncidentAngleDeg: -50,
      blockRadiusCm: 6,
    });
    expect(acrylicToAirTIR.isTotalInternalReflection).toBe(true);
    expect(acrylicToAirTIR.refractedAngleDeg).toBeNull();
    expect(acrylicToAirTIR.refractedExitPoint).toBeNull();
    expect(acrylicToAirTIR.refractedState.kind).toBe('invalid');
    expect(acrylicToAirTIR.segments.filter((s) => s.kind === 'refracted')).toHaveLength(0);
    expect(acrylicToAirTIR.fresnelReflectance).toBe(1);
    expect(acrylicToAirTIR.reflectedExitPoint!.y).toBeLessThan(0);
  });

  it('traces coin apparent depth dual-ray intersection shallower than real depth and symmetric', () => {
    const zeroDepth = traceApparentDepthDarkroom({ realDepthCm: 0, nLiquid: OPTICAL_MEDIA.water.refractiveIndex });
    expect(zeroDepth.virtualImageDepthCm).toBe(0);
    expect(zeroDepth.virtualDepthState.kind).toBe('value');

    const sameIndex = traceApparentDepthDarkroom({ realDepthCm: 12, nLiquid: 1.0, viewingAngleDeg: 25 });
    expect(sameIndex.virtualImageDepthCm!).toBeCloseTo(12, 7);
    expect(sameIndex.virtualCoinPosition!.x).toBeCloseTo(0, 7);

    const normalWater = traceApparentDepthDarkroom({
      realDepthCm: 12,
      nLiquid: OPTICAL_MEDIA.water.refractiveIndex,
      viewingAngleDeg: 0,
      rayHalfSpreadDeg: 6,
    });
    expect(normalWater.rays).toHaveLength(2);
    expect(normalWater.virtualCoinPosition!.x).toBeCloseTo(0, 8);
    expect(normalWater.virtualImageDepthCm!).toBeLessThan(12);
    expect(normalWater.virtualImageDepthCm!).toBeCloseTo(normalWater.paraxialApparentDepthCm!, 1);

    // 兩條空氣折射光線反向延伸線皆精確通過 virtualCoinPosition，且斜視更淺、左右對稱
    const obliqueRight = traceApparentDepthDarkroom({
      realDepthCm: 12,
      nLiquid: OPTICAL_MEDIA.water.refractiveIndex,
      viewingAngleDeg: 32,
      rayHalfSpreadDeg: 7,
    });
    const obliqueLeft = traceApparentDepthDarkroom({
      realDepthCm: 12,
      nLiquid: OPTICAL_MEDIA.water.refractiveIndex,
      viewingAngleDeg: -32,
      rayHalfSpreadDeg: 7,
    });
    expect(obliqueRight.virtualImageDepthCm!).toBeLessThan(normalWater.virtualImageDepthCm!);
    for (const ray of obliqueRight.rays) {
      expect(
        distancePointToLine(obliqueRight.virtualCoinPosition!, ray.airSegment.from, ray.airSegment.to),
      ).toBeLessThan(1e-7);
    }
    expect(obliqueRight.virtualCoinPosition!.x).toBeCloseTo(-obliqueLeft.virtualCoinPosition!.x, 8);
    expect(obliqueRight.virtualImageDepthCm!).toBeCloseTo(obliqueLeft.virtualImageDepthCm!, 8);
  });

  it('computes pinhole imaging inversion, magnification, blur circle, and rejects invalid dimensions', () => {
    const res = computePinholeImaging({
      objectDistanceCm: 20,
      screenDistanceCm: 40,
      objectHeightCm: 6,
      pinholeDiameterMm: 2,
    });
    expect(res.magnification).toBeCloseTo(2.0, 8);
    expect(res.imageHeightCm).toBeCloseTo(-12.0, 8); // 倒立 2 倍
    expect(res.blurCircleDiameterMm).toBeCloseTo(6.0, 8); // 2 * (1 + 2)
    expect(res.sharpnessZh).toBe('微糊');

    const biggerHole = computePinholeImaging({
      objectDistanceCm: 20,
      screenDistanceCm: 40,
      objectHeightCm: 6,
      pinholeDiameterMm: 8,
    });
    expect(biggerHole.blurCircleDiameterMm!).toBeGreaterThan(res.blurCircleDiameterMm!);
    expect(biggerHole.relativeBrightnessPercent!).toBeGreaterThan(res.relativeBrightnessPercent!);
    expect(biggerHole.sharpnessZh).toBe('模糊');

    const invalid = computePinholeImaging({
      objectDistanceCm: 0,
      screenDistanceCm: 20,
      objectHeightCm: 6,
      pinholeDiameterMm: 2,
    });
    expect(invalid.imageHeightState.kind).toBe('invalid');
  });

  it('computes prism seven-color Snell dispersion, RGB filter transmission, and eye focal shift', () => {
    const prism = computePrismDispersion(50, 60);
    expect(prism.bands).toHaveLength(7);
    expect(prism.bands[0].colorZh).toBe('紅');
    expect(prism.bands[6].colorZh).toBe('紫');
    expect(prism.bands[6].deviationAngleDeg!).toBeGreaterThan(prism.bands[0].deviationAngleDeg!);
    expect(prism.angularSpreadDeg!).toBeGreaterThan(1.5);
    expect(prism.spreadState.kind).toBe('value');

    // 白光經綠濾片後僅剩綠光，照黃色物體（反 R+G）呈現綠色；照紅色物體呈黑色
    const greenFiltered = applyColorFilter({ r: true, g: true, b: true }, 'green');
    expect(greenFiltered).toEqual({ r: false, g: true, b: false });
    expect(computePerceivedObjectColor(greenFiltered, { r: true, g: true, b: false }).colorNameZh).toBe('綠色');
    expect(computePerceivedObjectColor(greenFiltered, { r: true, g: false, b: false }).colorNameZh).toBe('黑色');

    // 近視未矯正聚焦在視網膜前（error < 0），配戴第 2 級凹透鏡精準落於視網膜（error = 0）
    const myopiaUncorrected = computeEyeOpticsDetail({ visionType: 'myopia', selectedLens: 'none' });
    expect(myopiaUncorrected.focusErrorMm).toBeLessThan(0);
    expect(myopiaUncorrected.isCorrected).toBe(false);

    const myopiaCorrected = computeEyeOpticsDetail({
      visionType: 'myopia',
      selectedLens: 'concave_lens',
      lensStrengthLevel: 2,
    });
    expect(myopiaCorrected.focusErrorMm).toBeCloseTo(0, 6);
    expect(myopiaCorrected.isCorrected).toBe(true);

    const hyperopiaCorrected = computeEyeOpticsDetail({
      visionType: 'hyperopia',
      selectedLens: 'convex_lens',
      lensStrengthLevel: 2,
    });
    expect(hyperopiaCorrected.focusErrorMm).toBeCloseTo(0, 6);
    expect(hyperopiaCorrected.isCorrected).toBe(true);
  });
});
