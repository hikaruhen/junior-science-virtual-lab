import { describe, expect, it } from 'vitest';
import {
  appendStopwatchLap,
  celsiusToFahrenheit,
  celsiusToKelvin,
  computeAngleFromPoints,
  computeBalanceScaleState,
  computeIncludedAngleDeg,
  computeSpringScaleState,
  computeThermometerState,
  computeTripleBeamScaleState,
  fahrenheitToCelsius,
  formatRulerReading,
  formatStopwatchTime,
  measureRulerSpanCm,
  normalizeAngleDeg,
} from '../../src/engines/instrumentMath';
import { formatPhysicalState } from '../../src/types/simulation';

describe('共用虛擬儀器純數學模型 (instrumentMath)', () => {
  it('直尺最小刻度 1 cm 與 0.1 cm 應輸出正確準確值與估計位數', () => {
    const coarse = formatRulerReading(4.3, 1);
    expect(coarse.decimalPlaces).toBe(1);
    expect(coarse.accurateText).toBe('4.');
    expect(coarse.estimatedDigit).toBe('3');
    expect(coarse.fullText).toBe('4.3 cm');

    const fine = formatRulerReading(4.32, 0.1);
    expect(fine.decimalPlaces).toBe(2);
    expect(fine.accurateText).toBe('4.3');
    expect(fine.estimatedDigit).toBe('2');
    expect(fine.fullText).toBe('4.32 cm');

    // 對稱性：反向量測兩端點距離相等
    expect(measureRulerSpanCm(2.5, 9.8)).toBeCloseTo(measureRulerSpanCm(9.8, 2.5), 10);
    expect(measureRulerSpanCm(2.5, 9.8)).toBeCloseTo(7.3, 10);
  });

  it('量角器角度歸一化、夾角與兩點反算應滿足對稱性與 0–180° 範圍', () => {
    expect(normalizeAngleDeg(-30)).toBe(330);
    expect(normalizeAngleDeg(450)).toBe(90);
    expect(computeIncludedAngleDeg(10, 350)).toBeCloseTo(20, 8);
    expect(computeIncludedAngleDeg(350, 10)).toBeCloseTo(20, 8);
    expect(computeIncludedAngleDeg(20, 145)).toBeCloseTo(125, 8);

    // 螢幕座標 Y 向下，正上方為 90°，正右方為 0°
    expect(computeAngleFromPoints(100, 100, 200, 100)).toBeCloseTo(0, 6);
    expect(computeAngleFromPoints(100, 100, 100, 0)).toBeCloseTo(90, 6);
  });

  it('碼錶時間格式化與分圈差值應保持單調與精確', () => {
    expect(formatStopwatchTime(0)).toBe('00:00.00');
    expect(formatStopwatchTime(65.432)).toBe('01:05.43');
    expect(formatStopwatchTime(-5)).toBe('00:00.00');

    let laps = appendStopwatchLap([], 3.25);
    laps = appendStopwatchLap(laps, 8.75);
    expect(laps).toHaveLength(2);
    expect(laps[0].deltaSeconds).toBeCloseTo(3.25, 6);
    expect(laps[1].deltaSeconds).toBeCloseTo(5.5, 6);
  });

  it('溫度計溫標換算與量程邊界應精確並嚴格區分無效與未建模', () => {
    expect(celsiusToFahrenheit(0)).toBeCloseTo(32, 8);
    expect(celsiusToFahrenheit(100)).toBeCloseTo(212, 8);
    expect(fahrenheitToCelsius(98.6)).toBeCloseTo(37, 8);
    expect(celsiusToKelvin(0)).toBeCloseTo(273.15, 8);

    const normal = computeThermometerState(25, { minC: -20, maxC: 120, unit: 'C' });
    expect(normal.displayState.kind).toBe('value');
    expect(formatPhysicalState(normal.displayState).text).toBe('25.0 °C');
    expect(normal.columnRatio).toBeCloseTo(45 / 140, 6);

    const zeroC = computeThermometerState(0, { minC: -20, maxC: 120, unit: 'C' });
    expect(formatPhysicalState(zeroC.displayState).text).toBe('0.0 °C');

    const overRange = computeThermometerState(150, { minC: -20, maxC: 120 });
    expect(overRange.displayState.kind).toBe('unmodeled');
    expect(formatPhysicalState(overRange.displayState).text).toBe('—');

    const belowAbsoluteZero = computeThermometerState(-300);
    expect(belowAbsoluteZero.displayState.kind).toBe('invalid');
  });

  it('上皿天平應正確呈現平衡、偏轉方向與未歸零系統誤差', () => {
    const balanced = computeBalanceScaleState({
      leftMassG: 34.5,
      rightWeightsG: 30,
      riderG: 4.5,
      zeroOffsetG: 0,
    });
    expect(balanced.isBalanced).toBe(true);
    expect(balanced.isZeroCalibrated).toBe(true);
    expect(balanced.pointerAngleDeg).toBe(0);

    // 未歸零偏移 +2g 時，右盤只放 32.5g 就假平衡（系統誤差）
    const unzeroed = computeBalanceScaleState({
      leftMassG: 34.5,
      rightWeightsG: 30,
      riderG: 2.5,
      zeroOffsetG: 2.0,
    });
    expect(unzeroed.isBalanced).toBe(true);
    expect(unzeroed.isZeroCalibrated).toBe(false);
    expect(unzeroed.apparentReadingG).toBeCloseTo(32.5, 4);
    expect(unzeroed.trueMassG).toBeCloseTo(34.5, 4);

    // 左右對調偏轉方向應嚴格相反
    const leftHeavy = computeBalanceScaleState({
      leftMassG: 50,
      rightWeightsG: 30,
      riderG: 0,
      zeroOffsetG: 0,
    });
    const rightHeavy = computeBalanceScaleState({
      leftMassG: 30,
      rightWeightsG: 50,
      riderG: 0,
      zeroOffsetG: 0,
    });
    expect(leftHeavy.pointerAngleDeg).toBeCloseTo(-rightHeavy.pointerAngleDeg, 6);
  });

  it('彈簧秤應正確執行 gw 與 N 單位換算及超量程保護', () => {
    const zero = computeSpringScaleState({ loadGw: 0, unit: 'gw' });
    expect(formatPhysicalState(zero.readingState).text).toBe('0.0 gw');
    expect(zero.extensionRatio).toBe(0);

    const midN = computeSpringScaleState({ loadGw: 250, maxLoadGw: 500, gravity: 9.8, unit: 'N' });
    expect(midN.extensionRatio).toBeCloseTo(0.5, 6);
    expect(midN.forceNewtons).toBeCloseTo(2.45, 4);
    expect(formatPhysicalState(midN.readingState).text).toBe('2.45 N');

    const overloaded = computeSpringScaleState({ loadGw: 650, maxLoadGw: 500 });
    expect(overloaded.isOverloaded).toBe(true);
    expect(overloaded.readingState.kind).toBe('unmodeled');
    expect(formatPhysicalState(overloaded.readingState).text).toBe('—');

    const negative = computeSpringScaleState({ loadGw: -10 });
    expect(negative.readingState.kind).toBe('invalid');
  });

  it('三梁天平三根橫梁讀數加總、歸零誤差與平衡判斷應正確', () => {
    const balanced = computeTripleBeamScaleState({
      panMassG: 146.5,
      beam100G: 100,
      beam10G: 40,
      beam1G: 6.5,
      zeroOffsetG: 0,
    });
    expect(balanced.apparentReadingG).toBeCloseTo(146.5, 4);
    expect(balanced.isBalanced).toBe(true);
    expect(balanced.isZeroCalibrated).toBe(true);
    expect(balanced.pointerAngleDeg).toBe(0);

    const heavierRiders = computeTripleBeamScaleState({
      panMassG: 79.0,
      beam100G: 100,
      beam10G: 0,
      beam1G: 0,
      zeroOffsetG: 0,
    });
    expect(heavierRiders.netDiffG).toBeCloseTo(21, 4);
    expect(heavierRiders.isBalanced).toBe(false);
    expect(heavierRiders.pointerAngleDeg).toBeGreaterThan(0);
  });
});
