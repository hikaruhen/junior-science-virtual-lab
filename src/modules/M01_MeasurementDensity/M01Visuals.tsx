import type { M01MaterialId } from './m01Engine';

// ==================== 1. 直尺真實待測物體向量圖樣 ====================

export type RulerObjectKind = 'pencil' | 'eraser' | 'bar' | 'chalk' | 'crayon' | 'nail';

export interface RulerObjectSvgProps {
  kind: RulerObjectKind;
  /** 左端點 X 座標（精準對齊待測物左緣） */
  startX: number;
  /** 右端點 X 座標（精準對齊待測物右緣／筆尖） */
  endX: number;
  /** 物體底緣 Y 座標（緊貼直尺上緣） */
  baselineY: number;
  /** 物體高度（SVG 單位） */
  height?: number;
  /** 避免同頁面多張 SVG 漸層 ID 衝突 */
  idPrefix: string;
}

/**
 * 繪製精準對齊 [startX, endX] 區間的擬真待測物體（用於直尺主舞台與右端點放大鏡）。
 * 左端與右端外輪廓嚴格吻合 startX 與 endX，確保學生讀數與物理真實長度零誤差。
 */
export function RulerObjectSvg({
  kind,
  startX,
  endX,
  baselineY,
  height = 24,
  idPrefix,
}: RulerObjectSvgProps) {
  const width = Math.max(12, endX - startX);
  const topY = baselineY - height;
  const midY = topY + height / 2;

  if (kind === 'pencil') {
    const tipLen = Math.min(width * 0.24, height * 1.45);
    const leadLen = tipLen * 0.34;
    const eraserLen = Math.min(width * 0.11, height * 0.85);
    const ferruleLen = Math.min(width * 0.08, height * 0.65);
    const bodyStart = startX + eraserLen + ferruleLen;
    const bodyEnd = endX - tipLen;
    const leadStart = endX - leadLen;

    return (
      <g data-object-kind="pencil">
        <defs>
          <linearGradient id={`${idPrefix}-pencil-body`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#fde047" />
            <stop offset="30%" stopColor="#facc15" />
            <stop offset="72%" stopColor="#eab308" />
            <stop offset="100%" stopColor="#ca8a04" />
          </linearGradient>
          <linearGradient id={`${idPrefix}-pencil-wood`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#f5d0a9" />
            <stop offset="55%" stopColor="#e6b17e" />
            <stop offset="100%" stopColor="#c58952" />
          </linearGradient>
          <linearGradient id={`${idPrefix}-pencil-ferrule`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#f1f5f9" />
            <stop offset="45%" stopColor="#cbd5e1" />
            <stop offset="100%" stopColor="#64748b" />
          </linearGradient>
        </defs>

        {/* 左端橡皮擦（嚴格對齊 startX） */}
        <path
          d={`M ${startX + 4} ${topY + 1} H ${startX + eraserLen} V ${baselineY - 1} H ${startX + 4} Q ${startX} ${baselineY - 1} ${startX} ${baselineY - 5} V ${topY + 5} Q ${startX} ${topY + 1} ${startX + 4} ${topY + 1} Z`}
          fill="#fda4af"
          stroke="#be123c"
          strokeWidth={1.1}
        />

        {/* 金屬箍 */}
        <rect
          x={startX + eraserLen}
          y={topY + 0.5}
          width={ferruleLen}
          height={height - 1}
          fill={`url(#${idPrefix}-pencil-ferrule)`}
          stroke="#475569"
          strokeWidth={1}
        />
        <line
          x1={startX + eraserLen + ferruleLen * 0.35}
          y1={topY + 1.5}
          x2={startX + eraserLen + ferruleLen * 0.35}
          y2={baselineY - 1.5}
          stroke="#64748b"
          strokeWidth={0.8}
        />
        <line
          x1={startX + eraserLen + ferruleLen * 0.68}
          y1={topY + 1.5}
          x2={startX + eraserLen + ferruleLen * 0.68}
          y2={baselineY - 1.5}
          stroke="#64748b"
          strokeWidth={0.8}
        />

        {/* 黃色六角筆桿（三面立體稜線） */}
        <rect
          x={bodyStart}
          y={topY}
          width={Math.max(4, bodyEnd - bodyStart)}
          height={height}
          fill={`url(#${idPrefix}-pencil-body)`}
          stroke="#a16207"
          strokeWidth={1.1}
        />
        <line
          x1={bodyStart}
          y1={topY + height * 0.32}
          x2={bodyEnd}
          y2={topY + height * 0.32}
          stroke="#fef08a"
          strokeWidth={1}
          opacity={0.8}
        />
        <line
          x1={bodyStart}
          y1={topY + height * 0.68}
          x2={bodyEnd}
          y2={topY + height * 0.68}
          stroke="#a16207"
          strokeWidth={0.9}
          opacity={0.55}
        />

        {/* 削尖木頭錐體 */}
        <polygon
          points={`${bodyEnd},${topY} ${endX},${midY} ${bodyEnd},${baselineY}`}
          fill={`url(#${idPrefix}-pencil-wood)`}
          stroke="#92400e"
          strokeWidth={1}
          strokeLinejoin="round"
        />

        {/* 石墨筆芯尖端（精準觸碰 endX） */}
        <polygon
          points={`${leadStart},${midY - (height * 0.5 * leadLen) / tipLen} ${endX},${midY} ${leadStart},${midY + (height * 0.5 * leadLen) / tipLen}`}
          fill="#1e293b"
          stroke="#0f172a"
          strokeWidth={0.6}
          strokeLinejoin="round"
        />
      </g>
    );
  }

  if (kind === 'eraser') {
    const sleeveStart = startX + width * 0.04;
    const sleeveWidth = width * 0.66;
    return (
      <g data-object-kind="eraser">
        <defs>
          <linearGradient id={`${idPrefix}-eraser-rubber`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="70%" stopColor="#f8fafc" />
            <stop offset="100%" stopColor="#e2e8f0" />
          </linearGradient>
          <linearGradient id={`${idPrefix}-eraser-sleeve`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0284c7" />
            <stop offset="45%" stopColor="#0369a1" />
            <stop offset="100%" stopColor="#0c4a6e" />
          </linearGradient>
        </defs>

        {/* 白色橡皮擦本體（嚴格對齊 startX 與 endX） */}
        <rect
          x={startX}
          y={topY}
          width={width}
          height={height}
          rx={3}
          fill={`url(#${idPrefix}-eraser-rubber)`}
          stroke="#64748b"
          strokeWidth={1.3}
        />

        {/* 經典藍白紙套 */}
        <rect
          x={sleeveStart}
          y={topY - 0.5}
          width={sleeveWidth}
          height={height + 1}
          rx={1.5}
          fill={`url(#${idPrefix}-eraser-sleeve)`}
          stroke="#0f172a"
          strokeWidth={0.9}
        />
        {/* 紙套裝飾條紋 */}
        <rect
          x={sleeveStart + 2}
          y={topY + height * 0.22}
          width={Math.max(4, sleeveWidth - 4)}
          height={height * 0.22}
          fill="#e0f2fe"
          opacity={0.9}
        />
        <rect
          x={sleeveStart + 2}
          y={topY + height * 0.66}
          width={Math.max(4, sleeveWidth - 4)}
          height={height * 0.14}
          fill="#0f172a"
          opacity={0.55}
        />
        {/* 右側露出的橡皮立體斜角 */}
        <line
          x1={endX - 4}
          y1={topY + 2}
          x2={endX - 4}
          y2={baselineY - 2}
          stroke="#cbd5e1"
          strokeWidth={1.1}
        />
      </g>
    );
  }

  if (kind === 'bar') {
    return (
      <g data-object-kind="bar">
        <defs>
          <linearGradient id={`${idPrefix}-alum-bar`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#f1f5f9" />
            <stop offset="22%" stopColor="#ffffff" />
            <stop offset="48%" stopColor="#cbd5e1" />
            <stop offset="78%" stopColor="#94a3b8" />
            <stop offset="100%" stopColor="#64748b" />
          </linearGradient>
        </defs>
        {/* 拉絲鋁棒本體 */}
        <rect
          x={startX}
          y={topY + 1}
          width={width}
          height={height - 2}
          rx={2.5}
          fill={`url(#${idPrefix}-alum-bar)`}
          stroke="#475569"
          strokeWidth={1.2}
        />
        {/* 高光與金屬拉絲紋 */}
        <line
          x1={startX + 3}
          y1={topY + height * 0.28}
          x2={endX - 3}
          y2={topY + height * 0.28}
          stroke="#ffffff"
          strokeWidth={1.6}
          opacity={0.85}
        />
        <line
          x1={startX + 4}
          y1={topY + height * 0.62}
          x2={endX - 4}
          y2={topY + height * 0.62}
          stroke="#475569"
          strokeWidth={0.7}
          opacity={0.4}
        />
        {/* 左右端面切角 */}
        <line
          x1={startX + 3.5}
          y1={topY + 2}
          x2={startX + 3.5}
          y2={baselineY - 2}
          stroke="#64748b"
          strokeWidth={1}
          opacity={0.65}
        />
        <line
          x1={endX - 3.5}
          y1={topY + 2}
          x2={endX - 3.5}
          y2={baselineY - 2}
          stroke="#334155"
          strokeWidth={1}
          opacity={0.65}
        />
      </g>
    );
  }

  if (kind === 'chalk') {
    return (
      <g data-object-kind="chalk">
        <defs>
          <linearGradient id={`${idPrefix}-chalk-body`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="55%" stopColor="#f8fafc" />
            <stop offset="100%" stopColor="#dbeafe" />
          </linearGradient>
        </defs>
        <rect
          x={startX}
          y={topY + 2}
          width={width}
          height={height - 4}
          rx={3}
          fill={`url(#${idPrefix}-chalk-body)`}
          stroke="#94a3b8"
          strokeWidth={1.3}
        />
        <line
          x1={startX + 5}
          y1={topY + height * 0.36}
          x2={endX - 5}
          y2={topY + height * 0.36}
          stroke="#ffffff"
          strokeWidth={2}
          opacity={0.9}
        />
        <circle cx={startX + width * 0.25} cy={midY + 2} r={1} fill="#cbd5e1" />
        <circle cx={startX + width * 0.58} cy={midY - 1} r={1.1} fill="#cbd5e1" />
        <circle cx={startX + width * 0.82} cy={midY + 2.5} r={0.9} fill="#cbd5e1" />
      </g>
    );
  }

  if (kind === 'crayon') {
    const tipLen = Math.min(width * 0.18, height * 1.15);
    const bodyEnd = endX - tipLen;
    const bandStart = startX + width * 0.12;
    const bandW = Math.max(8, bodyEnd - bandStart - width * 0.08);
    return (
      <g data-object-kind="crayon">
        <defs>
          <linearGradient id={`${idPrefix}-crayon-wax`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#fb7185" />
            <stop offset="45%" stopColor="#e11d48" />
            <stop offset="100%" stopColor="#9f1239" />
          </linearGradient>
        </defs>
        {/* 蠟筆本體 */}
        <path
          d={`M ${startX} ${topY + 2} H ${bodyEnd} L ${endX} ${midY - 2.5} V ${midY + 2.5} L ${bodyEnd} ${baselineY - 2} H ${startX} Z`}
          fill={`url(#${idPrefix}-crayon-wax)`}
          stroke="#881337"
          strokeWidth={1.1}
          strokeLinejoin="round"
        />
        {/* 紙包裝 */}
        <rect
          x={bandStart}
          y={topY + 1.5}
          width={bandW}
          height={height - 3}
          fill="#fecdd3"
          stroke="#be123c"
          strokeWidth={0.9}
        />
        <rect x={bandStart + 4} y={topY + 1.5} width={4} height={height - 3} fill="#1e293b" />
        <rect
          x={bandStart + bandW - 8}
          y={topY + 1.5}
          width={4}
          height={height - 3}
          fill="#1e293b"
        />
      </g>
    );
  }

  // nail (鐵釘)
  const headW = Math.min(7, width * 0.08);
  const shaftH = Math.max(7, height * 0.36);
  const shaftTop = midY - shaftH / 2;
  const pointLen = Math.min(width * 0.16, height * 1.1);
  return (
    <g data-object-kind="nail">
      <defs>
        <linearGradient id={`${idPrefix}-nail-steel`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#e2e8f0" />
          <stop offset="45%" stopColor="#94a3b8" />
          <stop offset="100%" stopColor="#475569" />
        </linearGradient>
      </defs>
      {/* 釘頭 */}
      <rect
        x={startX}
        y={topY + 1}
        width={headW}
        height={height - 2}
        rx={1.5}
        fill={`url(#${idPrefix}-nail-steel)`}
        stroke="#334155"
        strokeWidth={1.1}
      />
      {/* 釘身與尖端（精準對齊 endX） */}
      <path
        d={`M ${startX + headW} ${shaftTop} H ${endX - pointLen} L ${endX} ${midY} L ${endX - pointLen} ${shaftTop + shaftH} H ${startX + headW} Z`}
        fill={`url(#${idPrefix}-nail-steel)`}
        stroke="#334155"
        strokeWidth={1.1}
        strokeLinejoin="round"
      />
      <line
        x1={startX + headW + 2}
        y1={shaftTop + 2}
        x2={endX - pointLen}
        y2={shaftTop + 2}
        stroke="#ffffff"
        strokeWidth={1.1}
        opacity={0.75}
      />
    </g>
  );
}

/** 迷你圖示版本（用於切換待測物按鈕） */
export function RulerObjectIcon({ kind, className = 'h-5 w-10' }: { kind: RulerObjectKind; className?: string }) {
  return (
    <svg viewBox="0 0 64 22" className={className} aria-hidden="true">
      <RulerObjectSvg
        kind={kind}
        startX={3}
        endX={61}
        baselineY={19}
        height={15}
        idPrefix={`icon-${kind}`}
      />
    </svg>
  );
}

// ==================== 2. 材質待測物塊 3D 擬真向量圖樣 ====================

export interface MaterialBlockSvgProps {
  materialId: M01MaterialId;
  x: number;
  y: number;
  width: number;
  height: number;
  idPrefix: string;
  /** 是否顯示簡短材質代號（如 ?A / ?B） */
  showLabel?: boolean;
  labelText?: string;
}

interface MaterialVisualPalette {
  frontTop: string;
  frontBottom: string;
  topFace: string;
  sideFace: string;
  stroke: string;
  labelColor: string;
}

const MATERIAL_PALETTES: Record<M01MaterialId, MaterialVisualPalette> = {
  iron: {
    frontTop: '#64748b',
    frontBottom: '#334155',
    topFace: '#94a3b8',
    sideFace: '#1e293b',
    stroke: '#0f172a',
    labelColor: '#f8fafc',
  },
  aluminum: {
    frontTop: '#f1f5f9',
    frontBottom: '#94a3b8',
    topFace: '#ffffff',
    sideFace: '#64748b',
    stroke: '#475569',
    labelColor: '#0f172a',
  },
  copper: {
    frontTop: '#ea580c',
    frontBottom: '#9a3412',
    topFace: '#fdba74',
    sideFace: '#7c2d12',
    stroke: '#431407',
    labelColor: '#fff7ed',
  },
  wood: {
    frontTop: '#eab308',
    frontBottom: '#b45309',
    topFace: '#fde68a',
    sideFace: '#92400e',
    stroke: '#78350f',
    labelColor: '#451a03',
  },
  styrofoam: {
    frontTop: '#ffffff',
    frontBottom: '#e2e8f0',
    topFace: '#ffffff',
    sideFace: '#cbd5e1',
    stroke: '#64748b',
    labelColor: '#334155',
  },
  unknown_a: {
    frontTop: '#cbd5e1',
    frontBottom: '#475569',
    topFace: '#e2e8f0',
    sideFace: '#334155',
    stroke: '#0f172a',
    labelColor: '#ffffff',
  },
  unknown_b: {
    frontTop: '#d97706',
    frontBottom: '#78350f',
    topFace: '#fcd34d',
    sideFace: '#451a03',
    stroke: '#292524',
    labelColor: '#fffbeb',
  },
};

/**
 * 擬真 3D 質感待測物塊（鐵／鋁／銅／木／保麗龍／未知金屬 A、B）。
 * 同時用於天平左盤、待測物托盤、排水法電子秤與量筒水中。
 */
export function MaterialBlockSvg({
  materialId,
  x,
  y,
  width,
  height,
  idPrefix,
  showLabel = true,
  labelText,
}: MaterialBlockSvgProps) {
  const pal = MATERIAL_PALETTES[materialId];
  const depthX = Math.max(4, Math.min(10, width * 0.16));
  const depthY = Math.max(4, Math.min(9, height * 0.22));
  const frontW = width - depthX;
  const frontH = height - depthY;
  const fx = x;
  const fy = y + depthY;
  const gradId = `${idPrefix}-mat-${materialId}`;

  const defaultLabel =
    materialId === 'unknown_a'
      ? '?A'
      : materialId === 'unknown_b'
        ? '?B'
        : materialId === 'iron'
          ? 'Fe'
          : materialId === 'aluminum'
            ? 'Al'
            : materialId === 'copper'
              ? 'Cu'
              : '';
  const textToShow = labelText ?? defaultLabel;

  return (
    <g data-material-visual={materialId}>
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={pal.frontTop} />
          <stop offset="100%" stopColor={pal.frontBottom} />
        </linearGradient>
      </defs>

      {/* 頂面 */}
      <polygon
        points={`${fx},${fy} ${fx + depthX},${y} ${fx + width},${y} ${fx + frontW},${fy}`}
        fill={pal.topFace}
        stroke={pal.stroke}
        strokeWidth={1.1}
        strokeLinejoin="round"
      />
      {/* 右側面 */}
      <polygon
        points={`${fx + frontW},${fy} ${fx + width},${y} ${fx + width},${y + frontH} ${fx + frontW},${y + height}`}
        fill={pal.sideFace}
        stroke={pal.stroke}
        strokeWidth={1.1}
        strokeLinejoin="round"
      />
      {/* 正面主體 */}
      <rect
        x={fx}
        y={fy}
        width={frontW}
        height={frontH}
        rx={1.5}
        fill={`url(#${gradId})`}
        stroke={pal.stroke}
        strokeWidth={1.2}
      />

      {/* 材質表面微紋理 */}
      {materialId === 'wood' ? (
        <g opacity={0.55} stroke="#78350f" strokeWidth={1} fill="none">
          <path d={`M ${fx + 2} ${fy + frontH * 0.26} Q ${fx + frontW * 0.5} ${fy + frontH * 0.14} ${fx + frontW - 2} ${fy + frontH * 0.28}`} />
          <path d={`M ${fx + 2} ${fy + frontH * 0.55} Q ${fx + frontW * 0.5} ${fy + frontH * 0.68} ${fx + frontW - 2} ${fy + frontH * 0.52}`} />
          <path d={`M ${fx + 2} ${fy + frontH * 0.8} Q ${fx + frontW * 0.5} ${fy + frontH * 0.72} ${fx + frontW - 2} ${fy + frontH * 0.84}`} />
        </g>
      ) : materialId === 'styrofoam' ? (
        <g fill="#cbd5e1" opacity={0.75}>
          {[
            [0.2, 0.25],
            [0.45, 0.2],
            [0.72, 0.28],
            [0.3, 0.52],
            [0.58, 0.48],
            [0.82, 0.58],
            [0.22, 0.78],
            [0.5, 0.76],
            [0.76, 0.82],
          ].map(([rx, ry], idx) => (
            <circle
              key={idx}
              cx={fx + frontW * rx}
              cy={fy + frontH * ry}
              r={Math.max(1.4, Math.min(2.6, frontW * 0.06))}
              fill="#f1f5f9"
              stroke="#94a3b8"
              strokeWidth={0.7}
            />
          ))}
        </g>
      ) : (
        /* 金屬斜向光澤反光條 */
        <polygon
          points={`${fx + frontW * 0.14},${fy + 1.5} ${fx + frontW * 0.34},${fy + 1.5} ${fx + frontW * 0.16},${fy + frontH - 1.5} ${fx + frontW * 0.04},${fy + frontH - 1.5}`}
          fill="#ffffff"
          opacity={materialId === 'aluminum' ? 0.6 : 0.28}
        />
      )}

      {/* 材質符號／未知標章 */}
      {showLabel && textToShow ? (
        <text
          x={fx + frontW / 2}
          y={fy + frontH / 2 + Math.max(3, frontH * 0.14)}
          textAnchor="middle"
          fill={pal.labelColor}
          fontSize={Math.max(8, Math.min(13, frontH * 0.44))}
          fontWeight={800}
          fontFamily="ui-monospace, monospace"
        >
          {textToShow}
        </text>
      ) : null}
    </g>
  );
}

/** 用於待測物托盤與按鈕的迷你 3D 物體縮圖 */
export function MaterialThumbnailSvg({
  materialId,
  className = 'h-9 w-9',
}: {
  materialId: M01MaterialId;
  className?: string;
}) {
  return (
    <svg viewBox="0 0 44 38" className={className} aria-hidden="true">
      <MaterialBlockSvg
        materialId={materialId}
        x={4}
        y={4}
        width={36}
        height={30}
        idPrefix={`thumb-${materialId}`}
      />
    </svg>
  );
}

// ==================== 3. 黃銅標準砝碼向量圖樣 ====================

export interface WeightCylinderSvgProps {
  massG: number;
  x: number;
  /** 砝碼底緣 Y 座標（坐落於秤盤面或砝碼盒底） */
  bottomY: number;
  width: number;
  height: number;
  idPrefix: string;
  dimmed?: boolean;
}

/** 實驗室經典帶提柄黃銅砝碼圖樣（可繪製於天平右盤、砝碼盒與拖曳影子） */
export function WeightCylinderSvg({
  massG,
  x,
  bottomY,
  width,
  height,
  idPrefix,
  dimmed = false,
}: WeightCylinderSvgProps) {
  const knobH = Math.max(4, height * 0.24);
  const bodyH = height - knobH;
  const bodyTopY = bottomY - bodyH;
  const cx = x + width / 2;
  const knobR = Math.max(2.6, Math.min(5.5, width * 0.18));
  const gradId = `${idPrefix}-brass-${massG}`;

  return (
    <g opacity={dimmed ? 0.3 : 1}>
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#b45309" />
          <stop offset="28%" stopColor="#fde68a" />
          <stop offset="55%" stopColor="#f59e0b" />
          <stop offset="85%" stopColor="#b45309" />
          <stop offset="100%" stopColor="#78350f" />
        </linearGradient>
      </defs>

      {/* 頂部提柄（供鑷子夾取） */}
      <rect
        x={cx - knobR * 0.55}
        y={bodyTopY - knobH + knobR * 0.6}
        width={knobR * 1.1}
        height={knobH - knobR * 0.4}
        fill="#b45309"
        stroke="#78350f"
        strokeWidth={0.9}
      />
      <circle
        cx={cx}
        cy={bodyTopY - knobH + knobR * 0.9}
        r={knobR}
        fill={`url(#${gradId})`}
        stroke="#78350f"
        strokeWidth={1}
      />

      {/* 梯形圓柱主體 */}
      <path
        d={`M ${x + width * 0.08} ${bodyTopY} H ${x + width * 0.92} L ${x + width} ${bottomY} H ${x} Z`}
        fill={`url(#${gradId})`}
        stroke="#78350f"
        strokeWidth={1.15}
        strokeLinejoin="round"
      />
      {/* 頂緣高光 */}
      <line
        x1={x + width * 0.14}
        y1={bodyTopY + 1.5}
        x2={x + width * 0.86}
        y2={bodyTopY + 1.5}
        stroke="#fef3c7"
        strokeWidth={1}
        opacity={0.85}
      />
      <text
        x={cx}
        y={bodyTopY + bodyH * 0.68}
        textAnchor="middle"
        fill="#451a03"
        fontSize={Math.max(8, Math.min(12, width * 0.34))}
        fontWeight={800}
        fontFamily="ui-monospace, monospace"
      >
        {massG}g
      </text>
    </g>
  );
}

/** 砝碼盒內使用的迷你黃銅砝碼縮圖 */
export function WeightThumbnailSvg({
  massG,
  depleted = false,
  className = 'h-9 w-9',
}: {
  massG: number;
  depleted?: boolean;
  className?: string;
}) {
  // 依質量呈現真實比例差異（50g 最大、1g 最小）
  const scale =
    massG >= 50 ? 1 : massG >= 20 ? 0.9 : massG >= 10 ? 0.82 : massG >= 5 ? 0.76 : massG >= 2 ? 0.7 : 0.64;
  const w = 32 * scale;
  const h = 30 * scale;
  const x = (40 - w) / 2;

  return (
    <svg viewBox="0 0 40 36" className={className} aria-hidden="true">
      {/* 砝碼盒凹槽底座陰影 */}
      <ellipse cx={20} cy={32.5} rx={16} ry={2.5} fill="#cbd5e1" opacity={0.7} />
      <WeightCylinderSvg
        massG={massG}
        x={x}
        bottomY={32}
        width={w}
        height={h}
        idPrefix={`box-${massG}`}
        dimmed={depleted}
      />
    </svg>
  );
}
