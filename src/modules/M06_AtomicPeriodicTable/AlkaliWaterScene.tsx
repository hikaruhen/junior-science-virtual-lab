import { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import type { AlkaliMetalSymbol, AlkaliMetalWaterReactionResult } from './m06Engine';

type SceneProps = {
  metal: AlkaliMetalSymbol;
  reaction: AlkaliMetalWaterReactionResult | null;
  indicator: boolean;
  temperature: number;
  active: boolean;
};

type Context = CanvasRenderingContext2D;
type Paint = string | CanvasGradient;
const tau = Math.PI * 2;
const clamp = (x: number) => Math.max(0, Math.min(1, x));
const { sin, cos } = Math;

// Deterministic particle phases keep pause, indicator changes and time scrubbing continuous.
const seed = (n: number) => {
  const x = sin(n * 123.4 + 3.2) * 43758.5453;
  return x - Math.floor(x);
};

function gradient(c: Context, from: number, to: number, colors: string[], horizontal = false) {
  const g = horizontal ? c.createLinearGradient(from, 0, to, 0) : c.createLinearGradient(0, from, 0, to);
  colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color));
  return g;
}

function oval(
  c: Context,
  x: number,
  y: number,
  rx: number,
  ry: number,
  fill: Paint,
  line?: Paint,
  width = 1,
) {
  c.beginPath();
  c.ellipse(x, y, rx, ry, 0, 0, tau);
  c.fillStyle = fill;
  c.fill();
  if (line) {
    c.lineWidth = width;
    c.strokeStyle = line;
    c.stroke();
  }
}

function bloom(c: Context, x: number, y: number, w: number, h: number, color: string) {
  c.save();
  c.translate(x, y);
  c.scale(w, h);
  const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
  g.addColorStop(0, color);
  // Canvas interpolates unpremultiplied channels. Fade to the same hue to avoid gray halos.
  g.addColorStop(1, color.startsWith('#') ? color.slice(0, 7) + '00' : 'rgba(149,49,248,0)');
  c.fillStyle = g;
  c.fillRect(-1, -1, 2, 2);
  c.restore();
}

function vessel(c: Context, y: number, xRadius: number, yRadius: number) {
  c.beginPath();
  c.ellipse(400, y, xRadius, yRadius, 0, Math.PI, tau);
  c.ellipse(400, 254, xRadius, 40, 0, 0, Math.PI);
  c.closePath();
}

function drawStudio(c: Context) {
  c.clearRect(0, 0, 800, 326);
  bloom(c, 275, 65, 270, 155, '#ffffffee');
  bloom(c, 400, 275, 399, 50, '#3561718c');
  oval(c, 400, 262, 325, 45, '#7da2b466', '#f2ffffce', 4);
  oval(c, 400, 257, 316, 38, '#d9f6f9a8', '#588598ad', 2);
  vessel(c, 92, 323, 49);
  c.fillStyle = '#efffff40';
  c.fill();
  c.strokeStyle = '#729aaa';
  c.lineWidth = 2;
  c.stroke();
  oval(c, 400, 92, 324, 49, '#ffffff24', '#668e9a9c', 3);
  oval(c, 400, 92, 322, 46, 'transparent', '#ffffffee', 2);
}

function glassHighlights(c: Context) {
  c.save();
  vessel(c, 92, 323, 49);
  c.clip();
  const g = c.createLinearGradient(77, 0, 723, 0);
  const stops: [number, string][] = [
    [0, '#194e6677'],
    [0.01, '#fff'],
    [0.024, '#54819e99'],
    [0.041, '#ffffffcc'],
    [0.065, '#ffffff22'],
    [0.12, '#ffffff94'],
    [0.135, '#ffffff18'],
    [0.2, '#ffffff00'],
    [0.81, '#ffffff00'],
    [0.86, '#ffffff25'],
    [0.87, '#ffffffab'],
    [0.89, '#ffffff66'],
    [0.91, '#ffffff14'],
    [0.969, '#ffffff88'],
    [0.978, '#497691aa'],
    [0.99, 'white'],
    [1, '#30506b88'],
  ];
  stops.forEach(([position, color]) => g.addColorStop(position, color));
  c.fillStyle = g;
  c.fillRect(74, 91, 651, 206);
  c.restore();
  c.beginPath();
  c.ellipse(400, 92, 324, 49, 0, 0, Math.PI);
  c.strokeStyle = '#ffffffc0';
  c.lineWidth = 4;
  c.stroke();
  c.beginPath();
  c.ellipse(400, 92, 324, 51, 0, 0.2, Math.PI - 0.23);
  c.strokeStyle = '#50788955';
  c.lineWidth = 1;
  c.stroke();
}

function drawMetal(c: Context, molten: number) {
  const r = 23 + 4 * (1 - molten);
  const metal = c.createRadialGradient(-9, -12, 1, 2, 0, r * 1.2);
  ['#fff', '#c6dae7', '#8096ad', '#344359', '#e8f6fc'].forEach((v, i) => metal.addColorStop(i * 0.25, v));
  c.beginPath();
  c.roundRect(-r, -20 - molten * 3, 2 * r, 40 + molten * 6, 6 + 17 * molten);
  c.fillStyle = metal;
  c.fill();
  c.strokeStyle = '#4c617a';
  c.lineWidth = 1.4;
  c.stroke();
  c.save();
  c.clip();
  c.globalAlpha *= 1 - molten;
  c.fillStyle = gradient(c, -20, 20, ['#83969e', '#edf2f2', '#6a7884', '#b5ced8']);
  c.fillRect(-28, -21, 56, 42);
  c.fillStyle = '#ffffff88';
  c.fill(new Path2D('M-28 -20 H27 L15 -9 H-28Z'));
  c.fillStyle = '#203e5677';
  c.fill(new Path2D('M27 -20 L15 -9 V22 H28Z'));
  for (let i = 0; i < 22; i++) {
    c.fillStyle = i % 2 ? '#ffffff42' : '#1e293b24';
    c.fillRect(seed(i) * 55 - 27, seed(i + 21) * 39 - 20, seed(i + 62) * 15, 0.8);
  }
  c.restore();
  oval(c, -8, -11, 7, 3, '#ffffffcb');
}

function violetFlame(c: Context, t: number, intensity: number) {
  c.save();
  c.scale(intensity, intensity);
  bloom(c, 0, -48, 89, 92, '#a443ffbd');
  bloom(c, 0, -25, 54, 74, '#f8d4ff');
  for (let i = 0; i < 10; i++) {
    c.save();
    const phase = t * 8 + i * 2.65;
    const offset = i < 7 ? (i % 2 ? -1 : 1) * (8 + i * 3) : 0;
    c.translate(offset, -9);
    c.scale(((i % 3) + 1) * 0.27, (i > 6 ? 0.62 : 1) * (0.78 + 0.18 * sin(phase) + 0.1 * cos(phase * 1.5)));
    const top = -(120 - Math.abs(offset) * 1.65);
    const curve = 12 * sin(phase) + 10 * cos(phase * 0.3);
    c.beginPath();
    c.moveTo(-16, 0);
    c.bezierCurveTo(-36, -33, curve + 5, top * 0.64, curve - 7, top);
    c.bezierCurveTo(curve + 28, top * 0.6, -1, -53, 24, -26);
    c.bezierCurveTo(32, -11, 13, 14, -16, 0);
    c.fillStyle = gradient(
      c,
      top,
      0,
      i < 7
        ? ['#8b5cf600', '#a053ef72', '#d193fee6', '#866bffb3']
        : ['#f8d7ff55', '#ffdd82', '#fffbda', '#ffbf54'],
    );
    c.fill();
    c.restore();
  }
  c.restore();
}

function bubble(c: Context, x: number, y: number, r: number) {
  oval(c, x, y, r, r, '#ffffff65', '#2d739587', 0.85);
  oval(c, x - r * 0.24, y - r * 0.38, r * 0.4, r * 0.22, '#fff');
  c.beginPath();
  c.arc(x, y, r * 0.76, 0.45, 2.15);
  c.strokeStyle = '#ffffffdb';
  c.lineWidth = 0.8;
  c.stroke();
}

// Only visual timing and perspective live here. The reaction model selects the
// observed state, relative activity, melting and possible ignition.
const impact = 0.44;
const duration = 9;
function paint(c: Context, props: SceneProps, time: number) {
  const { reaction, indicator } = props;
  const t = Math.max(0, time - impact);
  const activity = reaction?.reactivityIndex ?? 1;
  const speed = activity === 1 ? 0.42 : activity === 2 ? 2.35 : 3.12;
  const phase = Math.min(t, 7.2) * speed;
  const x = 400 + sin(phase) * 175 + sin(phase * 2.54) * 38;
  const y = 173 + 14 * sin(phase * 1.57) + 2 * sin(t * 18);
  const contact = !!reaction && time >= impact;
  const flame = contact && reaction.ignitesSpontaneously;
  const strength = contact ? clamp(t * 5) * clamp((7.2 - t) * 0.9) : 0;
  const pink = indicator && contact ? clamp(t * 0.52 * activity) : 0;
  const molten = contact && reaction.meltsIntoSphere ? clamp(t * 3.4) : 0;
  const remaining = 1 - clamp((t - 4.5) / 2.7) ** 2;
  drawStudio(c);

  // Glass dish, separate refracted water body and elliptical surface.
  vessel(c, 174, 315, 44);
  c.fillStyle = gradient(c, 164, 298, ['#b2e9f6', '#8fcddf', '#caf6f9', '#5aa1be']);
  c.fill();
  c.save();
  c.clip();
  c.globalAlpha = pink;
  c.fillStyle = gradient(c, 168, 299, ['#ffc3ea', '#f882be', '#ffd3e6', '#ca689e']);
  c.fill();
  c.globalAlpha = 1;
  if (pink > 0) {
    for (let i = 0; i < 7; i++) {
      const u = Math.max(0, t - i * 0.13);
      const px = 400 + 175 * sin(u * speed) + 38 * sin(u * speed * 2.54);
      bloom(c, px + sin(i) * 22, y + 9 + i * 10, 68 + i * 6, 35, pink < 0.9 ? '#ff32a6a8' : '#ffcceb8a');
    }
  }
  for (let i = 0; i < 42; i++) {
    const xx = 95 + seed(i) * 570;
    const yy = 276 - ((xx - 400) / 300) ** 2 * 17 + seed(i + 2) * 10;
    const bend = sin(i + t * 2) * strength;
    c.beginPath();
    c.moveTo(xx, yy);
    c.quadraticCurveTo(xx + 14, yy - 7 + 5 * bend, xx + 18 + seed(i + 32) * 39, yy - 1);
    c.strokeStyle = '#ffffff50';
    c.lineWidth = 0.6 + seed(i + 5) * 1.8;
    c.stroke();
  }
  c.restore();
  oval(c, 400, 174, 315, 44, gradient(c, 128, 220, ['#84c6d7', '#e5fcff', '#a5e5ef']), '#508ea8', 1.4);
  c.save();
  c.clip();
  c.globalAlpha = pink;
  c.fillStyle = gradient(c, 130, 218, ['#ff9ed4', '#ffdaeb', '#ffa0d3']);
  c.fill();
  c.globalAlpha = 1;
  if (contact) {
    if (flame) bloom(c, x, y + 12, 110, 52, 'rgba(149,49,248,' + strength * 0.83 + ')');
    for (let i = 0; i < 19; i++) {
      const age = (t + i * 0.137) % 1.55;
      if (age > t) continue;
      const p = (t - age) * speed;
      const cx = 400 + 175 * sin(p) + 38 * sin(p * 2.54);
      const cy = 173 + 14 * sin(p * 1.57);
      const r = 17 + age * (58 + activity * 17);
      c.globalAlpha = (1 - age / 1.55) * strength * 0.83;
      oval(c, cx, cy, r, r * 0.235, 'transparent', '#3973977d', 1.15);
      oval(c, cx, cy + 2, r + 2, r * 0.235, 'transparent', '#fff', 1.8);
    }
    c.globalAlpha = 1;
    bloom(c, x, y + 4, 56 * remaining + 1, 12, '#244e6eb5');
    c.save();
    c.globalAlpha = 0.36;
    c.translate(x, y + 9);
    c.scale(remaining, -remaining * 0.68);
    drawMetal(c, molten);
    if (flame && strength > 0.01) violetFlame(c, t, strength);
    c.restore();
  }
  c.restore();
  c.beginPath();
  c.ellipse(400, 174, 314, 43, 0, 0, Math.PI);
  c.strokeStyle = '#ffffffdf';
  c.lineWidth = 2;
  c.stroke();
  glassHighlights(c);

  const py = contact ? y - 8 : 53 + 112 * (time / impact) ** 2;
  if (!contact) {
    bloom(c, 400, 173, 45, 10, '#3252684f');
    c.save();
    c.globalAlpha = 1 - clamp(time * 5);
    c.strokeStyle = '#0f766e';
    c.lineWidth = 2;
    c.setLineDash([5, 5]);
    c.beginPath();
    c.moveTo(400, 85);
    c.lineTo(400, 157);
    c.stroke();
    c.fillStyle = '#0f766e';
    c.fill(new Path2D('M392 150 H408 L400 161 Z'));
    c.restore();
  }
  if (contact && strength > 0) {
    c.save();
    c.translate(x, y - 6);
    if (flame) violetFlame(c, t, strength);
    c.restore();
  }
  if (remaining > 0) {
    c.save();
    c.translate(x, py);
    c.scale(remaining, remaining);
    c.rotate(0.11 * (1 - molten) * cos(t * 2));
    drawMetal(c, molten);
    c.restore();
  }

  if (!contact || strength === 0) return;
  // Bubbles are born at the interface and trail the moving metal, not at the bottom.
  for (let i = 0; i < activity * 21; i++) {
    const lifetime = 0.38 + seed(i + 4) * 0.47;
    const age = (t / lifetime + seed(i)) % 1;
    if (age * lifetime > t) continue;
    const dir = i % 2 ? 1 : -1;
    const p = (t - age * lifetime) * speed;
    const cx = 400 + 175 * sin(p) + 38 * sin(p * 2.54);
    const cy = 173 + 14 * sin(p * 1.57);
    const bx = cx + dir * (15 * remaining + 14 * seed(i + 7) + age * 18);
    const by = cy + 7 * cos(i * 2.26) - age * age * (8 + seed(i + 3) * activity * 7);
    c.globalAlpha = clamp((1 - age) * 4) * strength;
    bubble(c, bx, by, 1.5 + seed(i + 8) * 4.4);
  }
  for (let i = 0; i < activity * 9; i++) {
    const progress = (t * (1.3 + seed(i + 20)) + seed(i)) % 1;
    const rise = 18 + seed(i) * (activity === 1 ? 7 : activity === 2 ? 39 : 82);
    c.globalAlpha = strength * (1 - progress);
    const dx = (seed(i + 11) - 0.5) * (56 + activity * 35);
    const bx = x + dx * (0.25 + progress);
    const by = y - 4 - rise * 4 * progress * (1 - progress);
    oval(c, bx, by, 1.6, 2.5, flame ? '#fff9fc' : '#e4faff', '#6db1cd8c', 0.8);
  }
  c.globalAlpha = 1;
}

export function AlkaliWaterScene(props: SceneProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const elapsed = useRef(0);
  const [paused, setPaused] = useState(false);
  const [ended, setEnded] = useState(false);
  const { active, indicator, metal, reaction, temperature } = props;

  useEffect(() => {
    if (!active || !canvas.current) return;
    const ctx = canvas.current.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    let last = performance.now();
    let frame = 0;
    function render(now: number) {
      const dt = (now - last) / 1000;
      if (dt >= 1 / 60 || !frame) {
        last = now;
        if (reaction && !paused) elapsed.current = Math.min(duration, elapsed.current + Math.min(0.055, dt));
        paint(ctx!, { active, indicator, metal, reaction, temperature }, elapsed.current);
      }
      if (reaction && !paused) {
        if (elapsed.current < duration) frame = requestAnimationFrame(render);
        else setEnded(true);
      }
    }
    render(last);
    return () => cancelAnimationFrame(frame);
  }, [active, indicator, metal, reaction, temperature, paused, ended]);

  return (
    <div className="relative w-full h-[min(37vh,292px)] min-h-[200px] rounded-2xl overflow-hidden bg-gradient-to-b from-[#cde3e5] via-[#f1f7f9] to-[#a4c3cb]">
      <canvas
        data-testid="m06-alkali-trough-svg"
        className="w-full h-full object-contain"
        width="1600"
        height="652"
        ref={canvas}
        role="img"
        aria-label={metal + ' 與水反應示意，' + temperature + ' °C，' + (indicator ? '已加酚酞' : '未加酚酞')}
      />
      <div className="absolute left-2 top-2 flex gap-1.5 items-center text-sm font-bold bg-white/85 rounded-xl px-3 py-2 text-slate-800">
        <span className="text-teal-800">{metal}</span>
        <span>· {temperature} °C</span>
        {indicator && <span>· 酚酞</span>}
      </div>
      {reaction && (
        <button
          type="button"
          className="absolute right-2 top-2 min-h-[44px] rounded-xl bg-white/95 hover:bg-teal-50 inline-flex gap-1.5 items-center px-3 font-bold text-teal-900"
          onClick={() => {
            if (ended) {
              elapsed.current = 0;
              setEnded(false);
              setPaused(false);
            } else setPaused(!paused);
          }}
        >
          {ended ? <RotateCcw size={16} /> : paused ? <Play size={16} /> : <Pause size={16} />}
          {ended ? '重播' : paused ? '繼續' : '暫停'}
        </button>
      )}
    </div>
  );
}
