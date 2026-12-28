/**
 * 數據記錄與繪圖純數學工具引擎
 * 嚴格遵守：零 React / DOM 依賴，可直接由 Vitest 引擎測試載入。
 */

import {
  formatPhysicalState,
  type DataPoint,
  type DataPointValue,
  type PhysicalState,
} from '../types/simulation';

export const UTF8_BOM = '\uFEFF';

export const DEFAULT_SERIES_PALETTE: readonly string[] = [
  '#0284c7',
  '#0f766e',
  '#d97706',
  '#dc2626',
  '#7c3aed',
  '#0891b2',
];

export interface SeriesMeta {
  key: string;
  label: string;
  unit?: string;
  color: string;
  precision?: number;
}

export interface NumericPoint2D {
  x: number;
  y: number;
}

export interface LinearRegressionResult {
  slope: number;
  intercept: number;
  r2: number;
  count: number;
  xMin: number;
  xMax: number;
  yAtMin: number;
  yAtMax: number;
  equationText: string;
}

export interface NiceAxisScale {
  min: number;
  max: number;
  step: number;
  ticks: number[];
  decimals: number;
}

export interface FormattedDataCell {
  text: string;
  kind: PhysicalState['kind'] | 'empty';
  reason?: string;
  numericValue: number | null;
}

export interface CsvColumnSpec {
  key: string;
  label: string;
  unit?: string;
  precision?: number;
}

export interface CsvBuildOptions {
  xLabel?: string;
  xUnit?: string;
  xPrecision?: number;
  includeNoteColumn?: boolean;
  includeBom?: boolean;
  lineEnding?: '\r\n' | '\n';
}

const KNOWN_SERIES_LABELS: Record<string, { label: string; unit?: string }> = {
  signal: { label: '量測訊號' },
  mass: { label: '質量', unit: 'g' },
  volume: { label: '體積', unit: 'cm³' },
  temperature: { label: '溫度', unit: '°C' },
  position: { label: '位置 x', unit: 'm' },
  velocity: { label: '速度 v', unit: 'm/s' },
  acceleration: { label: '加速度 a', unit: 'm/s²' },
  force: { label: '施力 F', unit: 'N' },
  ph: { label: 'pH 值' },
};

const PLAIN_NUMBER_REGEX = /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

export function normalizeZero(value: number): number {
  return Object.is(value, -0) || value === 0 ? 0 : value;
}

/**
 * 從 DataPointValue 提取可用於數值繪圖與迴歸之有限實數；
 * 若為 paused_condition / invalid / unmodeled 或無預覽值之 running，回傳 null。
 */
export function extractNumericValue(value: DataPointValue | undefined): number | null {
  if (value === undefined) {
    return null;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? normalizeZero(value) : null;
  }
  if (value.kind === 'value') {
    return Number.isFinite(value.value) ? normalizeZero(value.value) : null;
  }
  if (value.kind === 'running' && value.previewValue !== undefined) {
    return Number.isFinite(value.previewValue) ? normalizeZero(value.previewValue) : null;
  }
  return null;
}

/**
 * 將數據點欄位轉為表格與提示統一顯示文字，遵守五種物理狀態語意。
 */
export function formatDataCellDisplay(
  value: DataPointValue | undefined,
  defaultPrecision = 2,
): FormattedDataCell {
  if (value === undefined) {
    return { text: '—', kind: 'empty', numericValue: null };
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return { text: '—', kind: 'empty', numericValue: null };
    }
    const clean = normalizeZero(value);
    return {
      text: clean.toFixed(defaultPrecision),
      kind: 'value',
      numericValue: clean,
    };
  }
  const formatted = formatPhysicalState(value);
  return {
    text: formatted.text,
    kind: formatted.kind,
    reason: formatted.reason,
    numericValue: extractNumericValue(value),
  };
}

/**
 * 依據數據點鍵值自動推導數列中繼資料，確保多數列具備一致標籤與高對比色票。
 */
export function inferSeriesList(
  dataPoints: readonly DataPoint[],
  providedSeries?: readonly SeriesMeta[],
): SeriesMeta[] {
  if (providedSeries && providedSeries.length > 0) {
    return [...providedSeries];
  }

  const keys: string[] = [];
  const seen = new Set<string>();
  for (const pt of dataPoints) {
    for (const key of Object.keys(pt.series)) {
      if (!seen.has(key)) {
        seen.add(key);
        keys.push(key);
      }
    }
  }

  if (keys.length === 0) {
    return [
      {
        key: 'signal',
        label: KNOWN_SERIES_LABELS.signal.label,
        color: DEFAULT_SERIES_PALETTE[0],
        precision: 2,
      },
    ];
  }

  return keys.map((key, index) => {
    const known = KNOWN_SERIES_LABELS[key];
    return {
      key,
      label: known?.label ?? key,
      unit: known?.unit,
      color: DEFAULT_SERIES_PALETTE[index % DEFAULT_SERIES_PALETTE.length],
      precision: 2,
    };
  });
}

function formatSignedConstant(value: number, precision: number): string {
  const clean = normalizeZero(value);
  const rounded = Number(clean.toFixed(precision));
  const normalized = normalizeZero(rounded);
  const absText = Math.abs(normalized).toFixed(precision);
  return normalized < 0 ? `- ${absText}` : `+ ${absText}`;
}

/**
 * 最小平方法線性回歸（Ordinary Least Squares）：
 * 計算斜率、截距、決定係數 R² 與方程式字串。
 * 樣本數不足 2 筆或 X 變異為零（垂直線）時回傳 null。
 */
export function computeLinearRegression(
  points: readonly NumericPoint2D[],
  precision = 2,
): LinearRegressionResult | null {
  const valid = points.filter(
    (pt) => Number.isFinite(pt.x) && Number.isFinite(pt.y),
  );
  const count = valid.length;
  if (count < 2) {
    return null;
  }

  let sumX = 0;
  let sumY = 0;
  let xMin = Infinity;
  let xMax = -Infinity;

  for (const pt of valid) {
    sumX += pt.x;
    sumY += pt.y;
    if (pt.x < xMin) xMin = pt.x;
    if (pt.x > xMax) xMax = pt.x;
  }

  const meanX = sumX / count;
  const meanY = sumY / count;

  let sxx = 0;
  let sxy = 0;
  let syy = 0;

  for (const pt of valid) {
    const dx = pt.x - meanX;
    const dy = pt.y - meanY;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }

  if (sxx <= 1e-12) {
    return null;
  }

  const slope = normalizeZero(sxy / sxx);
  const intercept = normalizeZero(meanY - slope * meanX);

  let r2: number;
  if (syy <= 1e-12) {
    // 當 y 為常數且斜率趨近 0，殘差平方和為 0，屬於完全水平擬合 (R² = 1)
    let ssRes = 0;
    for (const pt of valid) {
      const residual = pt.y - (slope * pt.x + intercept);
      ssRes += residual * residual;
    }
    r2 = ssRes <= 1e-12 ? 1 : 0;
  } else {
    const rawR2 = (sxy * sxy) / (sxx * syy);
    r2 = Math.min(1, Math.max(0, rawR2));
  }

  const yAtMin = normalizeZero(slope * xMin + intercept);
  const yAtMax = normalizeZero(slope * xMax + intercept);

  const slopeText = normalizeZero(Number(slope.toFixed(precision))).toFixed(precision);
  const interceptClause = formatSignedConstant(intercept, precision);
  const r2Text = r2.toFixed(3);
  const equationText = `y = ${slopeText}x ${interceptClause} (R² = ${r2Text})`;

  return {
    slope,
    intercept,
    r2,
    count,
    xMin,
    xMax,
    yAtMin,
    yAtMax,
    equationText,
  };
}

function niceNumber(range: number, roundResult: boolean): number {
  if (!Number.isFinite(range) || range <= 0) {
    return 1;
  }
  const exponent = Math.floor(Math.log10(range));
  const fraction = range / Math.pow(10, exponent);
  let niceFraction: number;

  if (roundResult) {
    if (fraction < 1.5) niceFraction = 1;
    else if (fraction < 3) niceFraction = 2;
    else if (fraction < 7) niceFraction = 5;
    else niceFraction = 10;
  } else {
    if (fraction <= 1) niceFraction = 1;
    else if (fraction <= 2) niceFraction = 2;
    else if (fraction <= 5) niceFraction = 5;
    else niceFraction = 10;
  }

  return niceFraction * Math.pow(10, exponent);
}

/**
 * 計算圖表座標軸的整潔刻度（1 / 2 / 5 × 10^n），避免浮點尾數與標籤擁擠。
 */
export function computeNiceAxisTicks(
  rawMin: number,
  rawMax: number,
  targetTickCount = 5,
): NiceAxisScale {
  if (!Number.isFinite(rawMin) || !Number.isFinite(rawMax)) {
    return {
      min: 0,
      max: 1,
      step: 0.25,
      ticks: [0, 0.25, 0.5, 0.75, 1],
      decimals: 2,
    };
  }

  let minVal = Math.min(rawMin, rawMax);
  let maxVal = Math.max(rawMin, rawMax);

  if (Math.abs(maxVal - minVal) <= 1e-12) {
    const pad = Math.abs(minVal) > 1e-6 ? Math.abs(minVal) * 0.2 : 1;
    minVal -= pad;
    maxVal += pad;
  }

  const clampedTickTarget = Math.max(2, Math.min(10, Math.round(targetTickCount)));
  const niceRange = niceNumber(maxVal - minVal, false);
  const step = niceNumber(niceRange / (clampedTickTarget - 1), true);
  const decimals = Math.max(0, Math.min(6, -Math.floor(Math.log10(step) + 1e-12)));

  const tickMin = normalizeZero(Number((Math.floor(minVal / step + 1e-9) * step).toFixed(decimals)));
  const tickMax = normalizeZero(Number((Math.ceil(maxVal / step - 1e-9) * step).toFixed(decimals)));

  const ticks: number[] = [];
  const stepCount = Math.min(20, Math.max(1, Math.round((tickMax - tickMin) / step)));
  for (let i = 0; i <= stepCount; i += 1) {
    const val = normalizeZero(Number((tickMin + i * step).toFixed(decimals)));
    ticks.push(val);
  }

  return {
    min: ticks[0],
    max: ticks[ticks.length - 1],
    step,
    ticks,
    decimals,
  };
}

/**
 * 依水平座標反推最接近之數據點索引，供滑鼠與觸控十字線讀取。
 */
export function findNearestPointByX(
  dataPoints: readonly DataPoint[],
  targetX: number,
): { index: number; point: DataPoint } | null {
  if (dataPoints.length === 0 || !Number.isFinite(targetX)) {
    return null;
  }
  let bestIndex = -1;
  let bestDist = Infinity;

  for (let i = 0; i < dataPoints.length; i += 1) {
    const pt = dataPoints[i];
    if (!Number.isFinite(pt.t)) {
      continue;
    }
    const dist = Math.abs(pt.t - targetX);
    if (dist < bestDist) {
      bestDist = dist;
      bestIndex = i;
    }
  }

  if (bestIndex < 0) {
    return null;
  }
  return { index: bestIndex, point: dataPoints[bestIndex] };
}

/**
 * CSV 安全轉義：
 * 1. 防範公式注入（=, +, @, \t, \r 及非純數字之 - 開頭字串前加 '）。
 * 2. 負數科學測量值（如 -0.85）保留為有效數值不被破壞。
 * 3. 含逗號、雙引號、換行時依 RFC 4180 包裹雙引號並倍增內部引號。
 */
export function escapeCsvCell(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined) {
    return '';
  }

  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) {
      return '';
    }
    return String(normalizeZero(raw));
  }

  const str = String(raw);
  if (str.length === 0) {
    return '';
  }

  const trimmedStart = str.replace(/^[\s\uFEFF]+/, '');
  const firstChar = trimmedStart.charAt(0);
  const isFormulaRisk =
    firstChar === '=' ||
    firstChar === '+' ||
    firstChar === '@' ||
    str.charAt(0) === '\t' ||
    str.charAt(0) === '\r' ||
    (firstChar === '-' && !PLAIN_NUMBER_REGEX.test(trimmedStart));

  const neutralized = isFormulaRisk ? `'${str}` : str;
  const needsQuotes = /[",\r\n]/.test(neutralized);

  if (!needsQuotes) {
    return neutralized;
  }

  return `"${neutralized.replace(/"/g, '""')}"`;
}

/**
 * 建立帶 UTF-8 BOM 與安全轉義之完整 CSV 字串。
 */
export function buildCsvContent(
  dataPoints: readonly DataPoint[],
  columns: readonly CsvColumnSpec[],
  options?: CsvBuildOptions,
): string {
  const xLabel = options?.xLabel ?? '時間 t';
  const xUnit = options?.xUnit ?? 's';
  const xPrecision = options?.xPrecision ?? 2;
  const includeNoteColumn =
    options?.includeNoteColumn ?? dataPoints.some((pt) => Boolean(pt.note?.trim()));
  const includeBom = options?.includeBom ?? true;
  const lineEnding = options?.lineEnding ?? '\r\n';

  const headerCells: string[] = [
    escapeCsvCell(xUnit ? `${xLabel} (${xUnit})` : xLabel),
    ...columns.map((col) =>
      escapeCsvCell(col.unit ? `${col.label} (${col.unit})` : col.label),
    ),
  ];

  if (includeNoteColumn) {
    headerCells.push(escapeCsvCell('備註'));
  }

  const rows: string[] = [headerCells.join(',')];

  for (const pt of dataPoints) {
    const tValue = Number.isFinite(pt.t)
      ? normalizeZero(Number(pt.t.toFixed(xPrecision)))
      : '';
    const rowCells: string[] = [escapeCsvCell(tValue)];

    for (const col of columns) {
      const cellVal = pt.series[col.key];
      const numeric = extractNumericValue(cellVal);
      if (numeric !== null) {
        const precision =
          typeof cellVal === 'object' && cellVal !== null && 'precision' in cellVal && cellVal.precision !== undefined
            ? cellVal.precision
            : (col.precision ?? 3);
        const formattedNum = normalizeZero(Number(numeric.toFixed(precision)));
        rowCells.push(escapeCsvCell(formattedNum));
      } else {
        const display = formatDataCellDisplay(cellVal, col.precision ?? 2);
        rowCells.push(escapeCsvCell(display.text));
      }
    }

    if (includeNoteColumn) {
      rowCells.push(escapeCsvCell(pt.note ?? ''));
    }

    rows.push(rowCells.join(','));
  }

  const body = rows.join(lineEnding);
  return includeBom ? `${UTF8_BOM}${body}` : body;
}

export function buildCsvFilename(prefix = 'lab-data', date = new Date()): string {
  const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'lab-data';
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${safePrefix}-${yyyy}${mm}${dd}-${hh}${min}.csv`;
}
