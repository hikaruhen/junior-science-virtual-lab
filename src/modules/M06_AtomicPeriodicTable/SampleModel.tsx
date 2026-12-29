import { useId, useRef, useState, type PointerEvent, type RefObject } from 'react';
import type { M06TargetSpeciesId } from './m06Engine';

const colors = {
  H: ['#fff', '#cbd5e1', '#64748b'],
  O: ['#ff9488', '#dc2626', '#881337'],
  C: ['#94a3b8', '#334155', '#0f172a'],
  'Na⁺': ['#a5d8ff', '#2563eb', '#1e3a8a'],
  'Cl⁻': ['#a7f3d0', '#047857', '#064e3b'],
};

export function SampleModel({ id }: { id: M06TargetSpeciesId }) {
  const prefix = useId();
  function sphere(symbol: keyof typeof colors, x: number, y: number, radius: number) {
    return (
      <g transform={`translate(${x} ${y})`} key={x + ',' + y}>
        <circle r={radius} fill={`url(#${prefix}${symbol})`} stroke={colors[symbol][2]} />
        <text
          textAnchor="middle"
          dy=".35em"
          fontSize={radius * (symbol.length > 1 ? 0.79 : 1)}
          fontWeight="bold"
          fill={symbol === 'H' ? '#334155' : 'white'}
        >
          {symbol}
        </text>
      </g>
    );
  }
  return (
    <svg viewBox="0 0 320 200" className="h-full w-full" aria-hidden="true">
      <defs>
        {Object.entries(colors).map(([symbol, [light, base, shadow]]) => (
          <radialGradient id={prefix + symbol} key={symbol} cx="31%" cy="24%" r="78%">
            <stop stopColor={light} />
            <stop offset=".56" stopColor={base} />
            <stop offset="1" stopColor={shadow} />
          </radialGradient>
        ))}
      </defs>
      <ellipse cx="160" cy="191" rx="91" ry="7" fill="#0f766e" opacity=".09" />
      {id === 'H2O' && (
        <>
          {sphere('O', 160, 72, 58)}
          {sphere('H', 86, 129, 39)}
          {sphere('H', 234, 129, 39)}
        </>
      )}
      {id === 'O2' && (
        <>
          {sphere('O', 107, 98, 61)}
          {sphere('O', 213, 98, 61)}
        </>
      )}
      {id === 'CO2' && (
        <>
          {sphere('O', 62, 98, 51)}
          {sphere('O', 258, 98, 51)}
          {sphere('C', 160, 98, 55)}
        </>
      )}
      {id === 'CH4' && (
        <>
          {sphere('H', 205, 57, 30)}
          {sphere('H', 91, 126, 35)}
          {sphere('H', 130, 41, 35)}
          {sphere('C', 160, 98, 54)}
          {sphere('H', 219, 146, 40)}
        </>
      )}
      {id === 'NaCl' &&
        Array.from({ length: 2 }, (_, layer) => (
          <g key={layer} transform={layer ? 'translate(0 0)' : 'translate(31 -22)'}>
            {Array.from({ length: 12 }, (_, i) => {
              const row = Math.floor(i / 4);
              const col = i % 4;
              const sodium = (row + col + layer) % 2 === 0;
              return sphere(sodium ? 'Na⁺' : 'Cl⁻', 64 + col * 53, 59 + row * 53, sodium ? 22 : 31);
            })}
          </g>
        ))}
    </svg>
  );
}

interface Props {
  id: M06TargetSpeciesId;
  name: string;
  box: RefObject<HTMLDivElement>;
  onAdd: () => void;
  onHover: (over: boolean) => void;
}

export function DraggableSample({ id, name, box, onAdd, onHover }: Props) {
  const pointer = useRef<number | null>(null);
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null);

  function overBox(event: PointerEvent) {
    const bounds = box.current?.getBoundingClientRect();
    return (
      !!bounds &&
      event.clientX >= bounds.left &&
      event.clientX <= bounds.right &&
      event.clientY >= bounds.top &&
      event.clientY <= bounds.bottom
    );
  }

  function release() {
    pointer.current = null;
    setPosition(null);
    onHover(false);
  }

  return (
    <button
      data-testid="m06-mol-model"
      aria-label={`將${name}放入樣本盒`}
      className="block w-full h-[clamp(140px,24vh,260px)] rounded-2xl touch-none select-none cursor-grab active:cursor-grabbing"
      onPointerDown={(event) => {
        if (!event.isPrimary || event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        pointer.current = event.pointerId;
      }}
      onPointerMove={(event) => {
        if (pointer.current !== event.pointerId) return;
        setPosition({ x: event.clientX, y: event.clientY });
        onHover(overBox(event));
      }}
      onPointerUp={(event) => {
        if (pointer.current !== event.pointerId) return;
        if (overBox(event)) onAdd();
        release();
      }}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onClick={(event) => {
        if (event.detail === 0) onAdd();
      }}
    >
      <SampleModel id={id} />
      {position && (
        <span
          aria-hidden="true"
          className="fixed pointer-events-none z-50 w-32 h-20 -translate-x-1/2 -translate-y-1/2 drop-shadow-lg"
          style={{ left: position.x, top: position.y }}
        >
          <SampleModel id={id} />
        </span>
      )}
    </button>
  );
}
