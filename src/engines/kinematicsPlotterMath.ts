/**
 * 運動學三圖連動（x-t、v-t、a-t）純數學引擎（零 React / DOM 依賴）
 * 提供：
 * 1. 統一序列型別 KinematicsSample 與 DataPoint 轉換
 * 2. 指定時刻 t* 內插取樣（x-t 採用運動學一致性 Cubic Hermite 內插）
 * 3. x-t / v-t 切線斜率與端點座標計算（含邊界裁切維持斜率精確度）
 * 4. v-t 與 a-t 圖下有號梯形積分面積計算（自動於零點分割正／負向折返區域）
 */

import type { DataPoint } from '../types/simulation';
import {
  computeNiceAxisTicks,
  extractNumericValue,
  normalizeZero,
  type NiceAxisScale,
} from './dataLoggerMath';

const TIME_EPS = 1e-12;
const AREA_EPS = 1e-15;

export interface KinematicsSample {
  t: number;
  x: number;
  v: number;
  a: number;
  id?: string;
  note?: string;
}

export type KinematicsMetric = 'x' | 'v' | 'a';

export interface KinematicsInterpolatedSample extends KinematicsSample {
  segmentIndex: number;
  clamped: boolean;
}

export interface KinematicsTangentResult {
  metric: 'x' | 'v';
  tStar: number;
  yStar: number;
  slope: number;
  curveDerivative: number;
  t1: number;
  y1: number;
  t2: number;
  y2: number;
}

export interface KinematicsSignedAreaPolygon {
  sign: 'positive' | 'negative';
  area: number;
  points: Array<{ t: number; value: number }>;
}

export interface KinematicsSignedAreaResult {
  metric: 'v' | 'a';
  startTime: number;
  endTime: number;
  positiveArea: number;
  negativeArea: number;
  netSignedArea: number;
  totalAbsoluteArea: number;
  polygons: KinematicsSignedAreaPolygon[];
}

export interface KinematicsPositionSegment {
  t0: number;
  x0: number;
  t1: number;
  x1: number;
  c1t: number | null;
  c1x: number | null;
  c2t: number | null;
  c2x: number | null;
  isHermite: boolean;
}

interface HermiteCubicCoeffs {
  useHermite: boolean;
  dt: number;
  a: number;
  b: number;
  c: number;
  d: number;
}

function computePositionHermiteCoeffs(
  s0: KinematicsSample,
  s1: KinematicsSample,
): HermiteCubicCoeffs {
  const dt = s1.t - s0.t;
  const actualDx = s1.x - s0.x;
  const trapezoidDx = 0.5 * (s0.v + s1.v) * dt;
  const scale =
    Math.abs(actualDx) + (Math.abs(s0.v) + Math.abs(s1.v)) * dt + 1e-6;
  const useHermite =
    dt > TIME_EPS && Math.abs(actualDx - trapezoidDx) <= 0.25 * scale;

  if (!useHermite) {
    return {
      useHermite: false,
      dt,
      a: 0,
      b: 0,
      c: actualDx,
      d: s0.x,
    };
  }

  const d = s0.x;
  const c = dt * s0.v;
  const b = 3 * actualDx - dt * (2 * s0.v + s1.v);
  const a = -2 * actualDx + dt * (s0.v + s1.v);

  return { useHermite: true, dt, a, b, c, d };
}

function evaluatePositionSegment(
  coeffs: HermiteCubicCoeffs,
  u: number,
): { x: number; dxDt: number } {
  if (!coeffs.useHermite) {
    const x = coeffs.d + u * coeffs.c;
    const dxDt = coeffs.dt > TIME_EPS ? coeffs.c / coeffs.dt : 0;
    return { x, dxDt };
  }
  const x = ((coeffs.a * u + coeffs.b) * u + coeffs.c) * u + coeffs.d;
  const dxDt =
    ((3 * coeffs.a * u + 2 * coeffs.b) * u + coeffs.c) / coeffs.dt;
  return { x, dxDt };
}

/**
 * 過濾無效非有限數值、正規化 -0，並依時間軸穩定升冪排序。
 */
export function normalizeKinematicsSamples(
  samples: readonly KinematicsSample[],
): KinematicsSample[] {
  const indexed: Array<{ index: number; sample: KinematicsSample }> = [];

  for (let i = 0; i < samples.length; i += 1) {
    const item = samples[i];
    if (
      Number.isFinite(item.t) &&
      Number.isFinite(item.x) &&
      Number.isFinite(item.v) &&
      Number.isFinite(item.a)
    ) {
      indexed.push({
        index: i,
        sample: {
          t: normalizeZero(item.t),
          x: normalizeZero(item.x),
          v: normalizeZero(item.v),
          a: normalizeZero(item.a),
          id: item.id,
          note: item.note,
        },
      });
    }
  }

  indexed.sort((left, right) => {
    const diff = left.sample.t - right.sample.t;
    return diff !== 0 ? diff : left.index - right.index;
  });

  return indexed.map((entry) => entry.sample);
}

/**
 * 由標準實驗室 DataPoint[] 抽取運動學三圖資料序列（相容 position/x、velocity/v、acceleration/a）。
 */
export function extractKinematicsSamplesFromDataPoints(
  dataPoints: readonly DataPoint[],
  keys?: { x?: string; v?: string; a?: string },
): KinematicsSample[] {
  const raw: KinematicsSample[] = [];

  for (const pt of dataPoints) {
    if (!Number.isFinite(pt.t)) {
      continue;
    }
    const xVal = extractNumericValue(
      keys?.x !== undefined ? pt.series[keys.x] : (pt.series.position ?? pt.series.x),
    );
    const vVal = extractNumericValue(
      keys?.v !== undefined ? pt.series[keys.v] : (pt.series.velocity ?? pt.series.v),
    );
    const aVal = extractNumericValue(
      keys?.a !== undefined ? pt.series[keys.a] : (pt.series.acceleration ?? pt.series.a),
    );

    if (xVal === null || vVal === null || aVal === null) {
      continue;
    }

    raw.push({
      t: pt.t,
      x: xVal,
      v: vVal,
      a: aVal,
      id: pt.id,
      note: pt.note,
    });
  }

  return normalizeKinematicsSamples(raw);
}

function findBracketingSegment(
  sorted: readonly KinematicsSample[],
  tStar: number,
): number {
  const lastSegment = sorted.length - 2;
  if (tStar <= sorted[0].t) {
    return 0;
  }
  if (tStar >= sorted[sorted.length - 1].t) {
    return lastSegment;
  }

  let lo = 0;
  let hi = lastSegment;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const t0 = sorted[mid].t;
    const t1 = sorted[mid + 1].t;
    if (tStar < t0) {
      hi = mid - 1;
    } else if (tStar > t1) {
      lo = mid + 1;
    } else {
      // 若恰好落在多點同時刻階躍點上，優先選擇非零寬度區間
      if (t1 - t0 <= TIME_EPS) {
        for (let k = mid; k <= lastSegment; k += 1) {
          if (sorted[k].t <= tStar && tStar <= sorted[k + 1].t && sorted[k + 1].t - sorted[k].t > TIME_EPS) {
            return k;
          }
        }
      }
      return mid;
    }
  }

  return Math.max(0, Math.min(lastSegment, lo));
}

function sampleNormalizedWithDerivatives(
  sorted: readonly KinematicsSample[],
  targetTime: number,
): {
  sample: KinematicsInterpolatedSample;
  dxDt: number;
  dvDt: number;
} | null {
  if (sorted.length === 0 || !Number.isFinite(targetTime)) {
    return null;
  }

  if (sorted.length === 1) {
    const only = sorted[0];
    return {
      sample: {
        ...only,
        segmentIndex: 0,
        clamped: Math.abs(targetTime - only.t) > TIME_EPS,
      },
      dxDt: only.v,
      dvDt: only.a,
    };
  }

  const tMin = sorted[0].t;
  const tMax = sorted[sorted.length - 1].t;
  const clamped = targetTime < tMin - TIME_EPS || targetTime > tMax + TIME_EPS;
  const tStar = Math.max(tMin, Math.min(tMax, targetTime));

  const segIndex = findBracketingSegment(sorted, tStar);
  const s0 = sorted[segIndex];
  const s1 = sorted[segIndex + 1];
  const dt = s1.t - s0.t;

  if (dt <= TIME_EPS) {
    return {
      sample: {
        ...s0,
        t: normalizeZero(tStar),
        segmentIndex: segIndex,
        clamped,
      },
      dxDt: s0.v,
      dvDt: s0.a,
    };
  }

  const u = Math.max(0, Math.min(1, (tStar - s0.t) / dt));
  const coeffs = computePositionHermiteCoeffs(s0, s1);
  const posEval = evaluatePositionSegment(coeffs, u);
  const v = s0.v + u * (s1.v - s0.v);
  const a = s0.a + u * (s1.a - s0.a);
  const dvDt = (s1.v - s0.v) / dt;

  const matched =
    u <= TIME_EPS ? s0 : u >= 1 - TIME_EPS ? s1 : undefined;

  return {
    sample: {
      t: normalizeZero(tStar),
      x: normalizeZero(posEval.x),
      v: normalizeZero(v),
      a: normalizeZero(a),
      id: matched?.id,
      note: matched?.note,
      segmentIndex: segIndex,
      clamped,
    },
    dxDt: normalizeZero(posEval.dxDt),
    dvDt: normalizeZero(dvDt),
  };
}

/**
 * 在指定時刻 t* 對運動學三圖資料進行精確內插取樣。
 */
export function sampleKinematicsAtTime(
  samples: readonly KinematicsSample[],
  targetTime: number,
): KinematicsInterpolatedSample | null {
  const sorted = normalizeKinematicsSamples(samples);
  const evaluated = sampleNormalizedWithDerivatives(sorted, targetTime);
  return evaluated ? evaluated.sample : null;
}

/**
 * 計算過點 (t*, y*)、斜率為 slope 的切線線段端點座標 (t1, y1)-(t2, y2)，
 * 可選依可視範圍裁切並嚴格保持 (y2 - y1)/(t2 - t1) === slope。
 */
export function computeTangentLine(params: {
  metric: 'x' | 'v';
  tStar: number;
  yStar: number;
  slope: number;
  curveDerivative?: number;
  tMin: number;
  tMax: number;
  halfSpanT?: number;
  yMin?: number;
  yMax?: number;
}): KinematicsTangentResult | null {
  const { metric, tStar, yStar, slope, tMin, tMax } = params;
  if (
    !Number.isFinite(tStar) ||
    !Number.isFinite(yStar) ||
    !Number.isFinite(slope) ||
    !Number.isFinite(tMin) ||
    !Number.isFinite(tMax) ||
    tMax - tMin <= TIME_EPS
  ) {
    return null;
  }

  const totalSpan = tMax - tMin;
  const halfSpan =
    params.halfSpanT !== undefined && Number.isFinite(params.halfSpanT) && params.halfSpanT > 0
      ? params.halfSpanT
      : totalSpan * 0.18;

  let t1 = Math.max(tMin, tStar - halfSpan);
  let t2 = Math.min(tMax, tStar + halfSpan);

  if (
    params.yMin !== undefined &&
    params.yMax !== undefined &&
    Number.isFinite(params.yMin) &&
    Number.isFinite(params.yMax) &&
    params.yMax > params.yMin &&
    Math.abs(slope) > TIME_EPS &&
    yStar >= params.yMin - 1e-9 &&
    yStar <= params.yMax + 1e-9
  ) {
    const tauAtMin = tStar + (params.yMin - yStar) / slope;
    const tauAtMax = tStar + (params.yMax - yStar) / slope;
    const yBoundLowT = Math.min(tauAtMin, tauAtMax);
    const yBoundHighT = Math.max(tauAtMin, tauAtMax);
    const clipped1 = Math.max(t1, yBoundLowT);
    const clipped2 = Math.min(t2, yBoundHighT);
    if (clipped2 - clipped1 > TIME_EPS) {
      t1 = clipped1;
      t2 = clipped2;
    }
  }

  if (t2 - t1 <= TIME_EPS) {
    return null;
  }

  const y1 = yStar + slope * (t1 - tStar);
  const y2 = yStar + slope * (t2 - tStar);

  return {
    metric,
    tStar: normalizeZero(tStar),
    yStar: normalizeZero(yStar),
    slope: normalizeZero(slope),
    curveDerivative: normalizeZero(params.curveDerivative ?? slope),
    t1: normalizeZero(t1),
    y1: normalizeZero(y1),
    t2: normalizeZero(t2),
    y2: normalizeZero(y2),
  };
}

/**
 * 同時計算指定時刻 t* 之 x-t 切線（斜率＝瞬時速度 v）與 v-t 切線（斜率＝瞬時加速度 a）。
 */
export function computeKinematicsTangentsAtTime(
  samples: readonly KinematicsSample[],
  targetTime: number,
  options?: {
    halfSpanT?: number;
    xYBounds?: { min: number; max: number };
    vYBounds?: { min: number; max: number };
  },
): {
  sample: KinematicsInterpolatedSample;
  xTangent: KinematicsTangentResult | null;
  vTangent: KinematicsTangentResult | null;
} | null {
  const sorted = normalizeKinematicsSamples(samples);
  if (sorted.length < 2) {
    return null;
  }

  const evaluated = sampleNormalizedWithDerivatives(sorted, targetTime);
  if (!evaluated) {
    return null;
  }

  const tMin = sorted[0].t;
  const tMax = sorted[sorted.length - 1].t;
  if (tMax - tMin <= TIME_EPS) {
    return null;
  }

  const { sample, dxDt, dvDt } = evaluated;

  const xTangent = computeTangentLine({
    metric: 'x',
    tStar: sample.t,
    yStar: sample.x,
    slope: sample.v,
    curveDerivative: dxDt,
    tMin,
    tMax,
    halfSpanT: options?.halfSpanT,
    yMin: options?.xYBounds?.min,
    yMax: options?.xYBounds?.max,
  });

  const vTangent = computeTangentLine({
    metric: 'v',
    tStar: sample.t,
    yStar: sample.v,
    slope: sample.a,
    curveDerivative: dvDt,
    tMin,
    tMax,
    halfSpanT: options?.halfSpanT,
    yMin: options?.vYBounds?.min,
    yMax: options?.vYBounds?.max,
  });

  return { sample, xTangent, vTangent };
}

interface SubTrapezoid {
  tStart: number;
  yStart: number;
  tEnd: number;
  yEnd: number;
  area: number;
  sign: 'positive' | 'negative';
}

function createSubTrapezoid(
  tStart: number,
  yStart: number,
  tEnd: number,
  yEnd: number,
  reversed: boolean,
): SubTrapezoid | null {
  const dt = tEnd - tStart;
  if (dt <= TIME_EPS) {
    return null;
  }
  const rawArea = 0.5 * (yStart + yEnd) * dt;
  if (
    Math.abs(rawArea) <= AREA_EPS &&
    Math.abs(yStart) <= AREA_EPS &&
    Math.abs(yEnd) <= AREA_EPS
  ) {
    return null;
  }
  const signedArea = reversed ? -rawArea : rawArea;
  const sign: 'positive' | 'negative' = signedArea >= 0 ? 'positive' : 'negative';
  return {
    tStart,
    yStart,
    tEnd,
    yEnd,
    area: normalizeZero(signedArea),
    sign,
  };
}

/**
 * 計算 v-t（位移 Δx）或 a-t（速度變化量 Δv）圖下之有號梯形積分面積，
 * 遇到穿過縱軸零線時自動拆分為正向面積與負向折返面積多邊形。
 * 支援 startTime > endTime 時間反轉積分（滿足 ∫[b->a] = -∫[a->b]）。
 */
export function computeSignedAreaUnderCurve(
  samples: readonly KinematicsSample[],
  metric: 'v' | 'a',
  startTime?: number,
  endTime?: number,
): KinematicsSignedAreaResult {
  const sorted = normalizeKinematicsSamples(samples);
  const emptyResult = (s: number, e: number): KinematicsSignedAreaResult => ({
    metric,
    startTime: normalizeZero(s),
    endTime: normalizeZero(e),
    positiveArea: 0,
    negativeArea: 0,
    netSignedArea: 0,
    totalAbsoluteArea: 0,
    polygons: [],
  });

  if (sorted.length < 2) {
    return emptyResult(
      Number.isFinite(startTime) ? startTime! : 0,
      Number.isFinite(endTime) ? endTime! : 0,
    );
  }

  const tMin = sorted[0].t;
  const tMax = sorted[sorted.length - 1].t;
  const rawStart = startTime ?? tMin;
  const rawEnd = endTime ?? tMax;

  if (!Number.isFinite(rawStart) || !Number.isFinite(rawEnd) || tMax - tMin <= TIME_EPS) {
    return emptyResult(0, 0);
  }

  const cStart = Math.max(tMin, Math.min(tMax, rawStart));
  const cEnd = Math.max(tMin, Math.min(tMax, rawEnd));
  if (Math.abs(cEnd - cStart) <= TIME_EPS) {
    return emptyResult(cStart, cEnd);
  }

  const reversed = cEnd < cStart;
  const tA = reversed ? cEnd : cStart;
  const tB = reversed ? cStart : cEnd;

  const pieces: SubTrapezoid[] = [];

  for (let i = 0; i < sorted.length - 1; i += 1) {
    const s0 = sorted[i];
    const s1 = sorted[i + 1];
    const dtSeg = s1.t - s0.t;
    if (dtSeg <= TIME_EPS) {
      continue;
    }

    const segStart = Math.max(tA, s0.t);
    const segEnd = Math.min(tB, s1.t);
    if (segEnd - segStart <= TIME_EPS) {
      continue;
    }

    const y0 = s0[metric];
    const y1 = s1[metric];
    const uStart = (segStart - s0.t) / dtSeg;
    const uEnd = (segEnd - s0.t) / dtSeg;
    const yStart = y0 + uStart * (y1 - y0);
    const yEnd = y0 + uEnd * (y1 - y0);

    if ((yStart > AREA_EPS && yEnd < -AREA_EPS) || (yStart < -AREA_EPS && yEnd > AREA_EPS)) {
      const tZero = segStart + ((segEnd - segStart) * yStart) / (yStart - yEnd);
      const first = createSubTrapezoid(segStart, yStart, tZero, 0, reversed);
      const second = createSubTrapezoid(tZero, 0, segEnd, yEnd, reversed);
      if (first) pieces.push(first);
      if (second) pieces.push(second);
    } else {
      const single = createSubTrapezoid(segStart, yStart, segEnd, yEnd, reversed);
      if (single) pieces.push(single);
    }
  }

  let positiveArea = 0;
  let negativeArea = 0;
  const polygons: KinematicsSignedAreaPolygon[] = [];

  for (const piece of pieces) {
    if (piece.sign === 'positive') {
      positiveArea += piece.area;
    } else {
      negativeArea += piece.area;
    }

    const prev = polygons[polygons.length - 1];
    const prevTopEndT = prev ? prev.points[prev.points.length - 2]?.t : undefined;
    if (
      prev &&
      prev.sign === piece.sign &&
      prevTopEndT !== undefined &&
      Math.abs(prevTopEndT - piece.tStart) <= 1e-9
    ) {
      prev.area = normalizeZero(prev.area + piece.area);
      const prevTopEndY = prev.points[prev.points.length - 2]?.value;
      // 保留頂邊連續性，若同時刻有階躍跳動則加入新頂點
      if (prevTopEndY !== undefined && Math.abs(prevTopEndY - piece.yStart) > 1e-9) {
        prev.points.splice(prev.points.length - 1, 0, {
          t: normalizeZero(piece.tStart),
          value: normalizeZero(piece.yStart),
        });
      }
      prev.points.splice(
        prev.points.length - 1,
        1,
        { t: normalizeZero(piece.tEnd), value: normalizeZero(piece.yEnd) },
        { t: normalizeZero(piece.tEnd), value: 0 },
      );
    } else {
      polygons.push({
        sign: piece.sign,
        area: piece.area,
        points: [
          { t: normalizeZero(piece.tStart), value: 0 },
          { t: normalizeZero(piece.tStart), value: normalizeZero(piece.yStart) },
          { t: normalizeZero(piece.tEnd), value: normalizeZero(piece.yEnd) },
          { t: normalizeZero(piece.tEnd), value: 0 },
        ],
      });
    }
  }

  const cleanPos = normalizeZero(positiveArea);
  const cleanNeg = normalizeZero(negativeArea);
  const netSignedArea = normalizeZero(cleanPos + cleanNeg);
  const totalAbsoluteArea = normalizeZero(cleanPos + Math.abs(cleanNeg));

  return {
    metric,
    startTime: normalizeZero(cStart),
    endTime: normalizeZero(cEnd),
    positiveArea: cleanPos,
    negativeArea: cleanNeg,
    netSignedArea,
    totalAbsoluteArea,
    polygons,
  };
}

/**
 * 建構 x-t 平滑曲線段落（符合運動學一致性時產生精確 Cubic Bezier 控制點）並找出真實極值範圍。
 */
export function buildPositionCurveSegments(
  samples: readonly KinematicsSample[],
): {
  segments: KinematicsPositionSegment[];
  xMin: number;
  xMax: number;
} {
  const sorted = normalizeKinematicsSamples(samples);
  if (sorted.length === 0) {
    return { segments: [], xMin: -1, xMax: 1 };
  }

  let xMin = Infinity;
  let xMax = -Infinity;
  for (const s of sorted) {
    if (s.x < xMin) xMin = s.x;
    if (s.x > xMax) xMax = s.x;
  }

  const segments: KinematicsPositionSegment[] = [];

  for (let i = 0; i < sorted.length - 1; i += 1) {
    const s0 = sorted[i];
    const s1 = sorted[i + 1];
    const dt = s1.t - s0.t;
    if (dt <= TIME_EPS) {
      continue;
    }

    const coeffs = computePositionHermiteCoeffs(s0, s1);
    if (coeffs.useHermite) {
      // 解析求解 3au² + 2bu + c = 0 於 (0, 1) 之極值，確保拋物線頂點不會超出座標軸
      const qA = 3 * coeffs.a;
      const qB = 2 * coeffs.b;
      const qC = coeffs.c;
      const candidates: number[] = [];

      if (Math.abs(qA) <= 1e-12) {
        if (Math.abs(qB) > 1e-12) {
          candidates.push(-qC / qB);
        }
      } else {
        const disc = qB * qB - 4 * qA * qC;
        if (disc >= 0) {
          const sqrtDisc = Math.sqrt(disc);
          candidates.push((-qB - sqrtDisc) / (2 * qA));
          candidates.push((-qB + sqrtDisc) / (2 * qA));
        }
      }

      for (const u of candidates) {
        if (u > 0 && u < 1) {
          const val = evaluatePositionSegment(coeffs, u).x;
          if (val < xMin) xMin = val;
          if (val > xMax) xMax = val;
        }
      }

      segments.push({
        t0: s0.t,
        x0: s0.x,
        t1: s1.t,
        x1: s1.x,
        c1t: normalizeZero(s0.t + dt / 3),
        c1x: normalizeZero(s0.x + (s0.v * dt) / 3),
        c2t: normalizeZero(s1.t - dt / 3),
        c2x: normalizeZero(s1.x - (s1.v * dt) / 3),
        isHermite: true,
      });
    } else {
      segments.push({
        t0: s0.t,
        x0: s0.x,
        t1: s1.t,
        x1: s1.x,
        c1t: null,
        c1x: null,
        c2t: null,
        c2x: null,
        isHermite: false,
      });
    }
  }

  return {
    segments,
    xMin: Number.isFinite(xMin) ? normalizeZero(xMin) : -1,
    xMax: Number.isFinite(xMax) ? normalizeZero(xMax) : 1,
  };
}

/**
 * 同步計算三圖共用時間軸與各自縱軸整潔刻度；預設 v-t 與 a-t 包含零基準線以利面積著色。
 */
export function computeKinematicsAxisScales(
  samples: readonly KinematicsSample[],
  options?: { includeZeroForVA?: boolean },
): {
  hasData: boolean;
  tScale: NiceAxisScale;
  xScale: NiceAxisScale;
  vScale: NiceAxisScale;
  aScale: NiceAxisScale;
} {
  const sorted = normalizeKinematicsSamples(samples);
  if (sorted.length === 0) {
    return {
      hasData: false,
      tScale: computeNiceAxisTicks(0, 5, 6),
      xScale: computeNiceAxisTicks(-1, 1, 5),
      vScale: computeNiceAxisTicks(-1, 1, 5),
      aScale: computeNiceAxisTicks(-1, 1, 5),
    };
  }

  const includeZero = options?.includeZeroForVA ?? true;
  const tMin = sorted[0].t;
  const tMax = sorted[sorted.length - 1].t;
  const { xMin, xMax } = buildPositionCurveSegments(sorted);

  let vMin = Infinity;
  let vMax = -Infinity;
  let aMin = Infinity;
  let aMax = -Infinity;

  for (const s of sorted) {
    if (s.v < vMin) vMin = s.v;
    if (s.v > vMax) vMax = s.v;
    if (s.a < aMin) aMin = s.a;
    if (s.a > aMax) aMax = s.a;
  }

  if (includeZero) {
    vMin = Math.min(0, vMin);
    vMax = Math.max(0, vMax);
    aMin = Math.min(0, aMin);
    aMax = Math.max(0, aMax);
  }

  return {
    hasData: true,
    tScale: computeNiceAxisTicks(tMin, tMax, 6),
    xScale: computeNiceAxisTicks(xMin, xMax, 5),
    vScale: computeNiceAxisTicks(vMin, vMax, 5),
    aScale: computeNiceAxisTicks(aMin, aMax, 5),
  };
}
