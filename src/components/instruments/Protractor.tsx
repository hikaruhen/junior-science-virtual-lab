import { useCallback, useRef, useState } from 'react';
import { RotateCw } from 'lucide-react';
import {
  computeAngleFromPoints,
  computeIncludedAngleDeg,
  normalizeAngleDeg,
} from '../../engines/instrumentMath';

export interface ProtractorProps {
  /** 量角器基準旋轉角 (deg) */
  rotationDeg?: number;
  onRotationChange?: (deg: number) => void;
  /** 量測射線相對於水平基準的角度 (0–180°) */
  rayAngleDeg?: number;
  onRayAngleChange?: (deg: number) => void;
  className?: string;
}

export function Protractor({
  rotationDeg: controlledRot,
  onRotationChange,
  rayAngleDeg: controlledRay,
  onRayAngleChange,
  className = '',
}: ProtractorProps) {
  const [internalRot, setInternalRot] = useState<number>(0);
  const [internalRay, setInternalRay] = useState<number>(42);
  const svgRef = useRef<SVGSVGElement>(null);
  const dragModeRef = useRef<'ray' | 'rotate' | null>(null);

  const rotationDeg = controlledRot ?? internalRot;
  const rayAngleDeg = controlledRay ?? internalRay;

  const setRotation = useCallback(
    (next: number) => {
      const norm = Number(normalizeAngleDeg(next).toFixed(1));
      if (onRotationChange) {
        onRotationChange(norm);
      } else {
        setInternalRot(norm);
      }
    },
    [onRotationChange],
  );

  const setRayAngle = useCallback(
    (next: number) => {
      const clamped = Number(Math.min(180, Math.max(0, next)).toFixed(1));
      if (onRayAngleChange) {
        onRayAngleChange(clamped);
      } else {
        setInternalRay(clamped);
      }
    },
    [onRayAngleChange],
  );

  const cx = 160;
  const cy = 152;
  const radius = 122;

  const updateAngleFromPointer = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg || !dragModeRef.current) return;
    const rect = svg.getBoundingClientRect();
    const scaleX = 320 / rect.width;
    const scaleY = 180 / rect.height;
    const px = (clientX - rect.left) * scaleX;
    const py = (clientY - rect.top) * scaleY;
    const rawAngle = computeAngleFromPoints(cx, cy, px, py);

    if (dragModeRef.current === 'ray') {
      // 將滑鼠角度轉換到量角器 0–180° 上半圓範圍
      const bounded = rawAngle > 180 ? (rawAngle > 270 ? 0 : 180) : rawAngle;
      setRayAngle(bounded);
    } else {
      setRotation(rawAngle);
    }
  };

  const handlePointerDown = (mode: 'ray' | 'rotate') => (e: React.PointerEvent) => {
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    dragModeRef.current = mode;
    updateAngleFromPointer(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragModeRef.current) return;
    updateAngleFromPointer(e.clientX, e.clientY);
  };

  const handlePointerUp = () => {
    dragModeRef.current = null;
  };

  const rayRad = (rayAngleDeg * Math.PI) / 180;
  const rayX = cx + Math.cos(rayRad) * (radius + 8);
  const rayY = cy - Math.sin(rayRad) * (radius + 8);
  const includedFromRight = computeIncludedAngleDeg(0, rayAngleDeg);
  const includedFromNormal = Math.abs(90 - includedFromRight);

  const majorAngles = [0, 15, 30, 45, 60, 75, 90, 105, 120, 135, 150, 165, 180];

  return (
    <div
      data-testid="instrument-protractor"
      className={`flex flex-col gap-2.5 rounded-2xl border border-slate-300 bg-white p-3 shadow-sm ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="rounded-md bg-sky-100 px-2 py-0.5 text-xs font-bold text-sky-950">
            量角器 Protractor
          </span>
          <span className="font-mono text-xs text-slate-600 tabular-nums">
            法線夾角 {includedFromNormal.toFixed(1)}°
          </span>
        </div>

        <button
          type="button"
          data-testid="protractor-reset-rotation"
          onClick={() => {
            setRotation(0);
            setRayAngle(45);
          }}
          className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border border-slate-300 bg-slate-50 px-2.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
        >
          <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
          歸正 45°
        </button>
      </div>

      <div className="rounded-xl border border-slate-200 bg-slate-50 p-1.5">
        <svg
          ref={svgRef}
          viewBox="0 0 320 180"
          className="h-44 w-full select-none"
          style={{ touchAction: 'none' }}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          role="img"
          aria-label={`虛擬量角器，目前角度 ${includedFromRight.toFixed(1)} 度`}
        >
          <g transform={`rotate(${-rotationDeg} ${cx} ${cy})`}>
            {/* 半透明半圓本體 */}
            <path
              d={`M ${cx - radius} ${cy} A ${radius} ${radius} 0 0 1 ${cx + radius} ${cy} Z`}
              fill="#e0f2fe"
              fillOpacity={0.7}
              stroke="#0369a1"
              strokeWidth={2}
            />
            <path
              d={`M ${cx - 56} ${cy} A 56 56 0 0 1 ${cx + 56} ${cy} Z`}
              fill="#ffffff"
              fillOpacity={0.85}
              stroke="#7dd3fc"
              strokeWidth={1.2}
            />
            {/* 90° 法線虛線 */}
            <line
              x1={cx}
              y1={cy}
              x2={cx}
              y2={cy - radius}
              stroke="#0284c7"
              strokeWidth={1.2}
              strokeDasharray="4 3"
            />
            {/* 每 5° 刻度線 */}
            {Array.from({ length: 37 }, (_, i) => i * 5).map((deg) => {
              const rad = (deg * Math.PI) / 180;
              const isMajor = deg % 15 === 0;
              const innerR = isMajor ? radius - 14 : radius - 8;
              return (
                <line
                  key={deg}
                  x1={cx + Math.cos(rad) * innerR}
                  y1={cy - Math.sin(rad) * innerR}
                  x2={cx + Math.cos(rad) * radius}
                  y2={cy - Math.sin(rad) * radius}
                  stroke="#0c4a6e"
                  strokeWidth={isMajor ? 1.4 : 0.8}
                />
              );
            })}
            {/* 主要數字標記 */}
            {majorAngles.map((deg) => {
              const rad = (deg * Math.PI) / 180;
              const tx = cx + Math.cos(rad) * (radius - 26);
              const rawTy = cy - Math.sin(rad) * (radius - 26);
              const ty = deg === 0 || deg === 180 ? cy - 8 : rawTy + 3;
              return (
                <text
                  key={deg}
                  x={tx}
                  y={ty}
                  textAnchor="middle"
                  fill="#0c4a6e"
                  fontSize={9.5}
                  fontWeight={700}
                  fontFamily="ui-monospace, monospace"
                >
                  {deg}
                </text>
              );
            })}

            {/* 夾角扇形陰影 */}
            <path
              d={`M ${cx} ${cy} L ${cx + 52} ${cy} A 52 52 0 0 0 ${cx + Math.cos(rayRad) * 52} ${cy - Math.sin(rayRad) * 52} Z`}
              fill="#f43f5e"
              fillOpacity={0.22}
            />

            {/* 可拖曳射線（全程寬帶透明命中區） */}
            <line
              x1={cx}
              y1={cy}
              x2={rayX}
              y2={rayY}
              stroke="#e11d48"
              strokeWidth={2.5}
            />
            <line
              data-testid="protractor-ray-handle"
              x1={cx}
              y1={cy}
              x2={rayX}
              y2={rayY}
              stroke="transparent"
              strokeWidth={28}
              className="cursor-pointer"
              onPointerDown={handlePointerDown('ray')}
            />
            <circle
              cx={rayX}
              cy={rayY}
              r={10}
              fill="#e11d48"
              stroke="#ffffff"
              strokeWidth={2}
              className="cursor-grab"
              onPointerDown={handlePointerDown('ray')}
            />
            <circle cx={cx} cy={cy} r={4.5} fill="#0c4a6e" />
          </g>
        </svg>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex min-h-[44px] flex-1 items-center gap-2 text-xs font-semibold text-slate-700">
          <span className="shrink-0">射線角</span>
          <input
            type="range"
            data-testid="protractor-angle-slider"
            min={0}
            max={180}
            step={0.5}
            value={rayAngleDeg}
            onChange={(e) => setRayAngle(Number(e.target.value))}
            className="h-11 w-full cursor-pointer accent-rose-600"
            aria-label="調整量角器量測射線角度"
          />
        </label>

        <div
          data-testid="protractor-reading"
          className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 font-mono text-lg font-extrabold text-rose-900 tabular-nums"
        >
          {includedFromRight.toFixed(1)}°
        </div>
      </div>
    </div>
  );
}
