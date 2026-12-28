import { describe, expect, it } from 'vitest';
import {
  buildPositionCurveSegments,
  computeKinematicsAxisScales,
  computeKinematicsTangentsAtTime,
  computeSignedAreaUnderCurve,
  computeTangentLine,
  extractKinematicsSamplesFromDataPoints,
  normalizeKinematicsSamples,
  sampleKinematicsAtTime,
  type KinematicsSample,
} from '../../src/engines/kinematicsPlotterMath';
import { computeKinematics1D } from '../../src/engines/mechanicsEngine';
import {
  physicalUnmodeled,
  physicalValue,
  type DataPoint,
} from '../../src/types/simulation';

function buildUniformAccelSamples(
  params: { x0: number; v0: number; a: number; tStart?: number; tEnd: number; dt: number },
): KinematicsSample[] {
  const tStart = params.tStart ?? 0;
  const count = Math.round((params.tEnd - tStart) / params.dt);
  const out: KinematicsSample[] = [];
  for (let i = 0; i <= count; i += 1) {
    const tau = i * params.dt;
    const t = tStart + tau;
    const k = computeKinematics1D({
      initialPositionM: params.x0,
      initialVelocityMps: params.v0,
      accelerationMps2: params.a,
      timeS: tau,
    })!;
    out.push({
      t,
      x: k.positionM,
      v: k.velocityMps,
      a: params.a,
      id: `pt-${i}`,
    });
  }
  return out;
}

describe('kinematicsPlotterMath: 運動學三圖連動純數學引擎', () => {
  it('等速運動：切線斜率與 v-t / a-t 有號面積嚴格精確', () => {
    // x(t) = -2 + 3.5 t, v(t) = 3.5, a(t) = 0
    const samples = buildUniformAccelSamples({ x0: -2, v0: 3.5, a: 0, tEnd: 6, dt: 0.5 });

    const interp = sampleKinematicsAtTime(samples, 2.35)!;
    expect(interp.x).toBeCloseTo(-2 + 3.5 * 2.35, 10);
    expect(interp.v).toBeCloseTo(3.5, 10);
    expect(interp.a).toBe(0);

    const tangents = computeKinematicsTangentsAtTime(samples, 2.35)!;
    expect(tangents.xTangent!.slope).toBeCloseTo(3.5, 10);
    expect(tangents.xTangent!.curveDerivative).toBeCloseTo(3.5, 10);
    const xtGeomSlope =
      (tangents.xTangent!.y2 - tangents.xTangent!.y1) /
      (tangents.xTangent!.t2 - tangents.xTangent!.t1);
    expect(xtGeomSlope).toBeCloseTo(3.5, 10);

    expect(tangents.vTangent!.slope).toBe(0);
    expect(tangents.vTangent!.curveDerivative).toBe(0);

    // v-t 面積 === 淨位移 Δx
    const fullVtArea = computeSignedAreaUnderCurve(samples, 'v', 0, 6);
    expect(fullVtArea.positiveArea).toBeCloseTo(21, 10);
    expect(fullVtArea.negativeArea).toBe(0);
    expect(fullVtArea.netSignedArea).toBeCloseTo(samples[samples.length - 1].x - samples[0].x, 10);
    expect(fullVtArea.totalAbsoluteArea).toBeCloseTo(21, 10);

    const subVtArea = computeSignedAreaUnderCurve(samples, 'v', 1.2, 4.7);
    expect(subVtArea.netSignedArea).toBeCloseTo(3.5 * (4.7 - 1.2), 10);

    // a-t 面積 === Δv = 0
    const fullAtArea = computeSignedAreaUnderCurve(samples, 'a', 0, 6);
    expect(fullAtArea.netSignedArea).toBe(0);
    expect(fullAtArea.polygons).toHaveLength(0);
  });

  it('等加速運動：粗取樣 Cubic Hermite 內插、切線斜率與面積積分皆無系統誤差', () => {
    // x(t) = 1 + 2t + 1.5 t² (a = 3), 刻意使用粗步距 dt = 1 s 檢驗高階精準度
    const samples = buildUniformAccelSamples({ x0: 1, v0: 2, a: 3, tEnd: 5, dt: 1 });

    for (const tStar of [0.4, 1.4, 2.75, 4.2]) {
      const exactX = 1 + 2 * tStar + 1.5 * tStar * tStar;
      const exactV = 2 + 3 * tStar;

      const tangents = computeKinematicsTangentsAtTime(samples, tStar, {
        xYBounds: { min: 0, max: 50 },
        vYBounds: { min: 0, max: 20 },
      })!;

      expect(tangents.sample.x).toBeCloseTo(exactX, 10);
      expect(tangents.sample.v).toBeCloseTo(exactV, 10);
      expect(tangents.sample.a).toBeCloseTo(3, 10);

      // x-t 切線斜率與曲線導數嚴格等於瞬時速度 v(t*)
      expect(tangents.xTangent!.slope).toBeCloseTo(exactV, 10);
      expect(tangents.xTangent!.curveDerivative).toBeCloseTo(exactV, 10);
      const xtLineSlope =
        (tangents.xTangent!.y2 - tangents.xTangent!.y1) /
        (tangents.xTangent!.t2 - tangents.xTangent!.t1);
      expect(xtLineSlope).toBeCloseTo(exactV, 10);

      // v-t 切線斜率與曲線導數嚴格等於瞬時加速度 a(t*)
      expect(tangents.vTangent!.slope).toBeCloseTo(3, 10);
      expect(tangents.vTangent!.curveDerivative).toBeCloseTo(3, 10);
    }

    // 任取子區間 [1.25, 3.85]：v-t 面積嚴格等於 Δx，a-t 面積嚴格等於 Δv
    const tA = 1.25;
    const tB = 3.85;
    const sA = sampleKinematicsAtTime(samples, tA)!;
    const sB = sampleKinematicsAtTime(samples, tB)!;
    const vtArea = computeSignedAreaUnderCurve(samples, 'v', tA, tB);
    const atArea = computeSignedAreaUnderCurve(samples, 'a', tA, tB);

    expect(vtArea.netSignedArea).toBeCloseTo(sB.x - sA.x, 10);
    expect(atArea.netSignedArea).toBeCloseTo(sB.v - sA.v, 10);
  });

  it('折返減速運動：零點自動拆色正／負向面積、折返點水平切線、淨位移與路徑長區辨', () => {
    // v0 = +8 m/s, a = -2 m/s² -> t = 4s 達折返最高點 x = 16 m, t = 6s 時 v = -4 m/s, x = 12 m
    const samples = buildUniformAccelSamples({ x0: 0, v0: 8, a: -2, tEnd: 6, dt: 0.25 });

    // 1. 折返前 (t* = 1.5s)：x-t 斜率為正 (+5 m/s)
    const beforeTurn = computeKinematicsTangentsAtTime(samples, 1.5)!;
    expect(beforeTurn.xTangent!.slope).toBeCloseTo(5, 10);
    expect(beforeTurn.vTangent!.slope).toBeCloseTo(-2, 10);

    // 2. 折返瞬間 (t* = 4.0s)：x-t 切線水平 (斜率 = 0)，但 v-t 切線斜率仍為 -2 m/s²
    const atTurn = computeKinematicsTangentsAtTime(samples, 4.0)!;
    expect(atTurn.sample.x).toBeCloseTo(16, 10);
    expect(atTurn.xTangent!.slope).toBe(0);
    expect(atTurn.xTangent!.y1).toBeCloseTo(16, 10);
    expect(atTurn.xTangent!.y2).toBeCloseTo(16, 10);
    expect(atTurn.vTangent!.slope).toBeCloseTo(-2, 10);

    // 3. 折返後 (t* = 5.3s)：x-t 斜率轉負 (-2.6 m/s)
    const afterTurn = computeKinematicsTangentsAtTime(samples, 5.3)!;
    expect(afterTurn.xTangent!.slope).toBeCloseTo(-2.6, 10);
    expect(afterTurn.vTangent!.slope).toBeCloseTo(-2, 10);

    // 4. v-t 圖下有號面積：[0, 4] 正向 +16 m，[4, 6] 負向折返 -4 m，淨位移 +12 m，路徑長 20 m
    const vtArea = computeSignedAreaUnderCurve(samples, 'v', 0, 6);
    expect(vtArea.polygons).toHaveLength(2);
    expect(vtArea.polygons[0].sign).toBe('positive');
    expect(vtArea.polygons[0].area).toBeCloseTo(16, 10);
    expect(vtArea.polygons[1].sign).toBe('negative');
    expect(vtArea.polygons[1].area).toBeCloseTo(-4, 10);
    expect(vtArea.positiveArea).toBeCloseTo(16, 10);
    expect(vtArea.negativeArea).toBeCloseTo(-4, 10);
    expect(vtArea.netSignedArea).toBeCloseTo(12, 10);
    expect(vtArea.netSignedArea).toBeCloseTo(samples[samples.length - 1].x - samples[0].x, 10);
    expect(vtArea.totalAbsoluteArea).toBeCloseTo(20, 10);

    // 5. a-t 圖下有號面積 = v(6) - v(0) = -4 - 8 = -12 m/s
    const atArea = computeSignedAreaUnderCurve(samples, 'a', 0, 6);
    expect(atArea.positiveArea).toBe(0);
    expect(atArea.negativeArea).toBeCloseTo(-12, 10);
    expect(atArea.netSignedArea).toBeCloseTo(-12, 10);
    expect(atArea.netSignedArea).toBeCloseTo(samples[samples.length - 1].v - samples[0].v, 10);

    // 6. 分段階躍加速度驗證（同時間點 t=2 具加速度跳變）
    const piecewise: KinematicsSample[] = [
      { t: 0, x: 0, v: 0, a: 2 },
      { t: 2, x: 4, v: 4, a: 2 },
      { t: 2, x: 4, v: 4, a: -3 },
      { t: 4, x: 6, v: -2, a: -3 },
    ];
    const pwAt = computeSignedAreaUnderCurve(piecewise, 'a', 0, 4);
    expect(pwAt.positiveArea).toBeCloseTo(4, 10);
    expect(pwAt.negativeArea).toBeCloseTo(-6, 10);
    expect(pwAt.netSignedArea).toBeCloseTo(-2, 10); // v(4)-v(0) = -2 - 0
    const pwVt = computeSignedAreaUnderCurve(piecewise, 'v', 0, 4);
    expect(pwVt.netSignedArea).toBeCloseTo(6, 10); // x(4)-x(0) = 6 - 0
  });

  it('時間反轉與空序列／單點邊界：順序反轉、積分上下限對調、負時間軸與空資料防呆', () => {
    // 1. 空序列與單點邊界
    expect(normalizeKinematicsSamples([])).toEqual([]);
    expect(sampleKinematicsAtTime([], 1.5)).toBeNull();
    expect(computeKinematicsTangentsAtTime([], 1.5)).toBeNull();
    const emptyArea = computeSignedAreaUnderCurve([], 'v');
    expect(emptyArea.netSignedArea).toBe(0);
    expect(emptyArea.polygons).toEqual([]);

    const single: KinematicsSample[] = [{ t: 2, x: 5, v: -3, a: 1 }];
    const singleInterp = sampleKinematicsAtTime(single, 10)!;
    expect(singleInterp.t).toBe(2);
    expect(singleInterp.x).toBe(5);
    expect(singleInterp.clamped).toBe(true);
    expect(computeKinematicsTangentsAtTime(single, 2)).toBeNull();
    expect(computeSignedAreaUnderCurve(single, 'v').netSignedArea).toBe(0);

    // 過濾非有限數值與負零正規化
    const dirty: KinematicsSample[] = [
      { t: -0, x: -0, v: 0, a: 0 },
      { t: 1, x: Number.NaN, v: 2, a: 0 },
      { t: 2, x: 4, v: 2, a: 0 },
    ];
    const cleaned = normalizeKinematicsSamples(dirty);
    expect(cleaned).toHaveLength(2);
    expect(Object.is(cleaned[0].t, -0)).toBe(false);
    expect(Object.is(cleaned[0].x, -0)).toBe(false);

    // 2. 輸入樣本陣列時間反序（降冪）：應自動正規化並產出完全一致的切線與面積
    const forwardSamples = buildUniformAccelSamples({ x0: 0, v0: 8, a: -2, tEnd: 6, dt: 0.5 });
    const reversedInput = [...forwardSamples].reverse();
    const tForward = computeKinematicsTangentsAtTime(forwardSamples, 2.7)!;
    const tReversed = computeKinematicsTangentsAtTime(reversedInput, 2.7)!;
    expect(tReversed.sample.x).toBeCloseTo(tForward.sample.x, 12);
    expect(tReversed.xTangent!.slope).toBeCloseTo(tForward.xTangent!.slope, 12);

    const aForward = computeSignedAreaUnderCurve(forwardSamples, 'v', 0, 6);
    const aReversedInput = computeSignedAreaUnderCurve(reversedInput, 'v', 0, 6);
    expect(aReversedInput.netSignedArea).toBeCloseTo(aForward.netSignedArea, 12);
    expect(aReversedInput.positiveArea).toBeCloseTo(aForward.positiveArea, 12);
    expect(aReversedInput.negativeArea).toBeCloseTo(aForward.negativeArea, 12);

    // 3. 積分區間上下限反轉：∫[tB -> tA] f(t) dt === -∫[tA -> tB] f(t) dt
    const revVt = computeSignedAreaUnderCurve(forwardSamples, 'v', 6, 0);
    expect(revVt.netSignedArea).toBeCloseTo(-aForward.netSignedArea, 12);
    expect(revVt.positiveArea + revVt.negativeArea).toBeCloseTo(revVt.netSignedArea, 12);
    expect(revVt.totalAbsoluteArea).toBeCloseTo(aForward.totalAbsoluteArea, 12);
    expect(revVt.positiveArea).toBeCloseTo(-aForward.negativeArea, 12);
    expect(revVt.negativeArea).toBeCloseTo(-aForward.positiveArea, 12);

    const revSubAt = computeSignedAreaUnderCurve(forwardSamples, 'a', 5.2, 1.3);
    const fwdSubAt = computeSignedAreaUnderCurve(forwardSamples, 'a', 1.3, 5.2);
    expect(revSubAt.netSignedArea).toBeCloseTo(-fwdSubAt.netSignedArea, 12);

    // 同起訖時刻積分面積必為 0
    const zeroSpanArea = computeSignedAreaUnderCurve(forwardSamples, 'v', 3, 3);
    expect(zeroSpanArea.netSignedArea).toBe(0);
    expect(zeroSpanArea.polygons).toHaveLength(0);

    // 4. 負時間領域 (t ∈ [-4, 0]) 與時間反演物理對稱性
    const negativeTimeSamples = buildUniformAccelSamples({
      x0: 16,
      v0: 0,
      a: -2,
      tStart: -4,
      tEnd: 0,
      dt: 0.5,
    });
    const negArea = computeSignedAreaUnderCurve(negativeTimeSamples, 'v', -4, 0);
    expect(negArea.netSignedArea).toBeCloseTo(
      negativeTimeSamples[negativeTimeSamples.length - 1].x - negativeTimeSamples[0].x,
      10,
    );
    expect(computeTangentLine({ metric: 'x', tStar: 0, yStar: 0, slope: 1, tMin: 1, tMax: 1 })).toBeNull();
  });

  it('DataPoint 抽取、Hermite 拋物線極值偵測與三圖刻度基準線計算', () => {
    const dataPoints: DataPoint[] = [
      { id: 'd1', t: 0, series: { position: physicalValue(0), velocity: 8, acceleration: -2 } },
      { id: 'd2', t: 3, series: { position: physicalUnmodeled('遮蔽'), velocity: 2, acceleration: -2 } },
      { id: 'd3', t: 6, series: { position: 12, velocity: -4, acceleration: -2 } },
    ];

    // d2 含未建模欄位應安全跳過，僅保留 d1 與 d3
    const extracted = extractKinematicsSamplesFromDataPoints(dataPoints);
    expect(extracted).toHaveLength(2);

    // 僅以 (t=0, x=0, v=8) 與 (t=6, x=12, v=-4) 兩點建構 Hermite 曲線，應自動偵測出頂點極值 xMax = 16
    const curve = buildPositionCurveSegments(extracted);
    expect(curve.segments).toHaveLength(1);
    expect(curve.segments[0].isHermite).toBe(true);
    expect(curve.xMin).toBe(0);
    expect(curve.xMax).toBeCloseTo(16, 10);

    const scales = computeKinematicsAxisScales(extracted);
    expect(scales.hasData).toBe(true);
    expect(scales.xScale.max).toBeGreaterThanOrEqual(16);
    expect(scales.vScale.ticks).toContain(0);
    expect(scales.aScale.ticks).toContain(0);
  });
});
