import { describe, expect, it } from 'vitest';
import {
  UTF8_BOM,
  buildCsvContent,
  buildCsvFilename,
  computeLinearRegression,
  computeNiceAxisTicks,
  escapeCsvCell,
  extractNumericValue,
  findNearestPointByX,
  formatDataCellDisplay,
  inferSeriesList,
} from '../../src/engines/dataLoggerMath';
import {
  physicalInvalid,
  physicalPausedCondition,
  physicalRunning,
  physicalUnmodeled,
  physicalValue,
  type DataPoint,
} from '../../src/types/simulation';

describe('數據記錄與繪圖純數學引擎 (dataLoggerMath)', () => {
  it('線性回歸應精確計算斜率、截距與 R²，並處理邊界與無效條件', () => {
    const exact = computeLinearRegression([
      { x: 0, y: 1 },
      { x: 2, y: 6 },
      { x: 4, y: 11 },
    ]);
    expect(exact).not.toBeNull();
    expect(exact!.slope).toBeCloseTo(2.5, 10);
    expect(exact!.intercept).toBeCloseTo(1, 10);
    expect(exact!.r2).toBeCloseTo(1, 10);
    expect(exact!.equationText).toBe('y = 2.50x + 1.00 (R² = 1.000)');

    // 負斜率與負截距格式驗證
    const negative = computeLinearRegression([
      { x: 1, y: -1.5 },
      { x: 3, y: -5.5 },
      { x: 5, y: -9.5 },
    ]);
    expect(negative).not.toBeNull();
    expect(negative!.slope).toBeCloseTo(-2, 10);
    expect(negative!.intercept).toBeCloseTo(0.5, 10);
    expect(negative!.r2).toBeCloseTo(1, 10);

    // 水平常數線：斜率為 0、R² 定義為 1
    const horizontal = computeLinearRegression([
      { x: 0, y: 4.2 },
      { x: 5, y: 4.2 },
      { x: 10, y: 4.2 },
    ]);
    expect(horizontal).not.toBeNull();
    expect(horizontal!.slope).toBe(0);
    expect(horizontal!.intercept).toBeCloseTo(4.2, 10);
    expect(horizontal!.r2).toBe(1);

    // 含雜訊數據獨立驗算
    const noisy = computeLinearRegression([
      { x: 1, y: 2 },
      { x: 2, y: 3 },
      { x: 3, y: 5 },
      { x: 4, y: 4 },
    ]);
    // meanX=2.5, meanY=3.5, sxx=5, sxy=4, syy=5 -> slope=0.8, intercept=1.5, r2=16/25=0.64
    expect(noisy).not.toBeNull();
    expect(noisy!.slope).toBeCloseTo(0.8, 10);
    expect(noisy!.intercept).toBeCloseTo(1.5, 10);
    expect(noisy!.r2).toBeCloseTo(0.64, 10);

    // 少於 2 點、垂直線（X 相同）或含 NaN 時安全退回 null
    expect(computeLinearRegression([{ x: 1, y: 2 }])).toBeNull();
    expect(
      computeLinearRegression([
        { x: 3, y: 1 },
        { x: 3, y: 5 },
      ]),
    ).toBeNull();
    expect(
      computeLinearRegression([
        { x: 1, y: Number.NaN },
        { x: 2, y: 4 },
      ]),
    ).toBeNull();
  });

  it('座標軸刻度計算應涵蓋原始範圍並處理單點與負值區間', () => {
    const standard = computeNiceAxisTicks(0.12, 9.73, 5);
    expect(standard.min).toBeLessThanOrEqual(0.12);
    expect(standard.max).toBeGreaterThanOrEqual(9.73);
    expect(standard.ticks.length).toBeGreaterThanOrEqual(3);
    expect(standard.ticks.length).toBeLessThanOrEqual(10);

    const symmetric = computeNiceAxisTicks(-0.95, 0.98, 5);
    expect(symmetric.min).toBeLessThanOrEqual(-0.95);
    expect(symmetric.max).toBeGreaterThanOrEqual(0.98);
    expect(symmetric.ticks).toContain(0);

    const zeroSpan = computeNiceAxisTicks(0, 0, 5);
    expect(zeroSpan.min).toBeLessThan(0);
    expect(zeroSpan.max).toBeGreaterThan(0);

    const swapped = computeNiceAxisTicks(10, 2, 5);
    expect(swapped.min).toBeLessThanOrEqual(2);
    expect(swapped.max).toBeGreaterThanOrEqual(10);

    const fallback = computeNiceAxisTicks(Number.NaN, Number.POSITIVE_INFINITY, 5);
    expect(fallback.ticks).toEqual([0, 0.25, 0.5, 0.75, 1]);
  });

  it('物理狀態數值提取與儲存格顯示應嚴格區分可觀察零值與未建模狀態', () => {
    expect(extractNumericValue(0)).toBe(0);
    expect(extractNumericValue(-0)).toBe(0);
    expect(extractNumericValue(physicalValue(0, { precision: 2 }))).toBe(0);
    expect(extractNumericValue(physicalUnmodeled('超量程'))).toBeNull();
    expect(extractNumericValue(physicalInvalid('體積不可為負'))).toBeNull();
    expect(extractNumericValue(physicalPausedCondition('未放砝碼'))).toBeNull();
    expect(extractNumericValue(physicalRunning('進行中', { previewValue: 3.2 }))).toBe(3.2);
    expect(extractNumericValue(physicalRunning('待命中'))).toBeNull();

    const zeroCell = formatDataCellDisplay(physicalValue(0, { unit: 'g', precision: 2 }));
    expect(zeroCell.kind).toBe('value');
    expect(zeroCell.text).toBe('0.00 g');
    expect(zeroCell.numericValue).toBe(0);

    const unmodeledCell = formatDataCellDisplay(physicalUnmodeled('未計入空氣阻力'));
    expect(unmodeledCell.kind).toBe('unmodeled');
    expect(unmodeledCell.text).toBe('—');
    expect(unmodeledCell.numericValue).toBeNull();
  });

  it('CSV 安全轉義應防範公式注入並保留負數科學測量值', () => {
    expect(escapeCsvCell('=CMD()')).toBe("'=CMD()");
    expect(escapeCsvCell('+1+1')).toBe("'+1+1");
    expect(escapeCsvCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(escapeCsvCell('\t123')).toBe("'\t123");
    expect(escapeCsvCell('-SUM(A1:A2)')).toBe("'-SUM(A1:A2)");
    expect(escapeCsvCell(' =1+1')).toBe("' =1+1");

    // 負數物理量不可加上單引號，以免試算表無法繪圖
    expect(escapeCsvCell(-0.85)).toBe('-0.85');
    expect(escapeCsvCell('-0.85')).toBe('-0.85');
    expect(escapeCsvCell('-1.2e-3')).toBe('-1.2e-3');
    expect(escapeCsvCell(-0)).toBe('0');

    // RFC 4180 引號與換行轉義
    expect(escapeCsvCell('水, 甘油')).toBe('"水, 甘油"');
    expect(escapeCsvCell('say "hello"')).toBe('"say ""hello"""');
    expect(escapeCsvCell('line1\nline2')).toBe('"line1\nline2"');
  });

  it('CSV 建構應包含 UTF-8 BOM、多數列欄位、未建模標記與安全檔名', () => {
    const points: DataPoint[] = [
      {
        id: 'p1',
        t: 0.1,
        series: {
          water: physicalValue(25.0, { precision: 1 }),
          oil: -0.5,
        },
        note: '=1+1',
      },
      {
        id: 'p2',
        t: 0.2,
        series: {
          water: physicalUnmodeled('溫度計超量程'),
          oil: 27.35,
        },
      },
    ];

    const csv = buildCsvContent(
      points,
      [
        { key: 'water', label: '水溫', unit: '°C', precision: 1 },
        { key: 'oil', label: '甘油溫度', unit: '°C', precision: 2 },
      ],
      { xLabel: '加熱時間', xUnit: 's' },
    );

    expect(csv.startsWith(UTF8_BOM)).toBe(true);
    const lines = csv.slice(UTF8_BOM.length).split('\r\n');
    expect(lines).toEqual([
      '加熱時間 (s),水溫 (°C),甘油溫度 (°C),備註',
      "0.1,25,-0.5,'=1+1",
      '0.2,—,27.35,',
    ]);

    const noBom = buildCsvContent(points, [{ key: 'oil', label: '油溫' }], {
      includeBom: false,
      includeNoteColumn: false,
    });
    expect(noBom.startsWith(UTF8_BOM)).toBe(false);

    const filename = buildCsvFilename('M01 密度!', new Date(2026, 11, 16, 9, 5));
    expect(filename).toBe('M01-20261216-0905.csv');
  });

  it('數列自動推導與最近點反查應支援多數列與非均勻時間點', () => {
    const points: DataPoint[] = [
      { id: '1', t: 0.2, series: { mass: 10, volume: 10 } },
      { id: '2', t: 0.8, series: { mass: 27, volume: 10 } },
      { id: '3', t: 1.5, series: { mass: 45, volume: 10 } },
    ];
    const inferred = inferSeriesList(points);
    expect(inferred.map((s) => s.key)).toEqual(['mass', 'volume']);
    expect(inferred[0].label).toBe('質量');
    expect(inferred[0].unit).toBe('g');

    expect(findNearestPointByX(points, 0.72)?.index).toBe(1);
    expect(findNearestPointByX(points, 1.4)?.point.id).toBe('3');
    expect(findNearestPointByX([], 1.0)).toBeNull();
  });
});
