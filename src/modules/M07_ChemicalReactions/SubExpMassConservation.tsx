import { useEffect, useRef, useState } from 'react';
import type { DataPoint, PlayIntentState } from '../../types/simulation';
import { massExperiment, phenomena, reactions, type ReactionId } from './m07Engine';
import { MassVessel } from './MassVessel';
import { ClipboardPlus, CheckCircle2, Atom, Eye } from 'lucide-react';
import './mass.css';

export interface MassProps {
  playIntent?: PlayIntentState;
  onSetPlaying?: (playing: boolean) => void;
  onRecordDataPoint?: (point: DataPoint) => void;
  active?: boolean;
  mission?: boolean;
}

export function SubExpMassConservation({
  playIntent,
  onSetPlaying,
  onRecordDataPoint,
  active = true,
  mission,
}: MassProps) {
  const [id, setId] = useState<ReactionId>('gas');
  const [closed, setClosed] = useState(true);
  const [tick, setTick] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [slow, setSlow] = useState(false);
  const [records, setRecords] = useState<string[]>([]);
  const [stage, setStage] = useState(0);
  const [panel, setPanel] = useState<'atoms' | 'phenomena' | null>(null);
  const previous = useRef(playIntent);
  const running = playIntent?.isPlaying ?? playing;
  const speed = playIntent?.speed ?? (slow ? 0.5 : 1);
  const gas = id === 'gas';
  const sample = massExperiment(id, closed, tick / 100);
  function reset() {
    setPlaying(false);
    setTick(0);
  }
  useEffect(() => {
    const old = previous.current;
    previous.current = playIntent;
    if (!old || !playIntent) return;
    if (old.resetCounter !== playIntent.resetCounter) {
      reset();
      setRecords([]);
      setStage(0);
    } else if (active && old.stepCounter !== playIntent.stepCounter) setTick((t) => Math.min(100, t + 5));
  }, [playIntent, active]);
  const done = tick === 100;
  const wasRunning = useRef(false);
  useEffect(() => {
    const replay = active && running && !wasRunning.current && done;
    wasRunning.current = active && running;
    if (replay) {
      setTick(0);
      return;
    }
    if (done || !active) {
      if (done && active && running) onSetPlaying?.(false);
      setPlaying(false);
      return;
    }
    if (!running) return;
    const timer = window.setInterval(() => setTick((t) => Math.min(100, t + 1)), 60 / speed);
    return () => window.clearInterval(timer);
  }, [active, done, running, speed]);
  if (sample.kind === 'invalid') return <p>{sample.reason}</p>;
  const other = massExperiment(id, !closed, tick / 100);
  if (other.kind === 'invalid') return <p>{other.reason}</p>;
  const { readingG, generatedG, escapedG, atoms, conserved } = sample.value;
  const note = reactions[id].name + ' · ' + (closed ? '密閉' : '開放');
  function record() {
    onRecordDataPoint?.({
      id: crypto.randomUUID(),
      t: tick * 0.06,
      note,
      series: { progress: tick / 100, readingG, generatedG, escapedG, closedGas: gas && closed ? 1 : 0 },
    });
    setRecords((old) => [`${note} · ${tick}% · ${readingG.toFixed(2)} g`, ...old].slice(0, 4));
    if (gas && closed) setStage((s) => s | (tick === 0 ? 1 : done ? 2 : 0));
  }
  const lead = !tick
    ? '按播放，看看哪一臺秤的讀數會變。'
    : gas
      ? '密閉時氣球留住 CO₂，開放時 CO₂ 逸散到空氣中。'
      : '白色碳酸鈣留在容器裡，兩臺秤的讀數都不變。';
  return (
    <div className="m7m" data-testid="m07-mass-root">
      <div className="m7m-tools">
        {(['gas', 'solid'] as const).map((key) => (
          <button
            key={key}
            data-testid={'m07-mass-' + key}
            aria-pressed={key === id}
            onClick={() => {
              if (key !== id) {
                onSetPlaying?.(false);
                reset();
                setId(key);
                setRecords([]);
                setPanel(null);
              }
            }}
          >
            {reactions[key].name}
          </button>
        ))}
        <button
          className="m7m-more"
          data-testid="m07-mass-phenomena"
          aria-expanded={panel === 'phenomena'}
          onClick={() => setPanel(panel === 'phenomena' ? null : 'phenomena')}
        >
          <Eye size={18} />
          四大反應現象
        </button>
        <button
          data-testid="m07-mass-atoms"
          aria-expanded={panel === 'atoms'}
          onClick={() => setPanel(panel === 'atoms' ? null : 'atoms')}
        >
          <Atom size={18} />
          數原子
        </button>
      </div>
      {mission && gas && (
        <b className="text-amber-900">
          {
            [
              '選密閉容器，先記錄反應前的質量。',
              '等反應完成，再記錄密閉容器的質量。',
              '還缺反應前的數據。請回到起點記錄。',
              '密閉反應前後的讀數相同。',
            ][stage]
          }
        </b>
      )}
      <div className="m7m-tray">
        <div className="m7m-info">
          <strong>{lead}</strong>
          <span>
            {done ? '反應完成' : running ? '反應中' : tick ? '暫停' : '待命'} · {tick}%
          </span>
        </div>
        <progress
          className="m7m-progress"
          data-testid="m07-mass-progress"
          aria-label="反應進度"
          value={tick}
          max={100}
        />
        <div className="m7m-devices">
          {[true, false].map((sealed) => {
            const selected = sealed === closed;
            const value = selected ? sample.value : other.value;
            return (
              <button
                key={String(sealed)}
                aria-pressed={selected}
                data-testid={'m07-mass-' + (sealed ? 'closed' : 'open')}
                className="m7m-device"
                onClick={() => setClosed(sealed)}
              >
                <span className="m7m-label">
                  {selected && <CheckCircle2 size={18} />}
                  {sealed ? '密閉容器' : '開放燒杯'}
                </span>
                <MassVessel
                  gas={gas}
                  closed={sealed}
                  reading={value.readingG}
                  selected={selected}
                  progress={tick / 100}
                />
                <span className="m7m-summary">
                  {gas ? (sealed ? '留在容器的 CO₂' : '逸散的 CO₂') : '生成物'}　
                  <b>
                    {gas
                      ? (sealed ? value.generatedG : value.escapedG).toFixed(2) + ' g'
                      : tick
                        ? '白色沉澱'
                        : '待反應'}
                  </b>
                </span>
              </button>
            );
          })}
        </div>
        <div className="m7m-ledger">
          <div>
            <div className="m7m-equation">
              <b>{closed ? '密閉' : '開放'}</b>　秤上 {readingG.toFixed(2)} g ＋ 逸散{' '}
              <span data-testid="m07-mass-escaped">{escapedG.toFixed(2)} g</span> ＝{' '}
              <strong>{sample.value.initialG.toFixed(2)} g</strong>
            </div>
            <span className="m7m-last" role="status">
              {records[0] ? '已記錄 ' + records[0] : '兩組均已扣除容器質量。點選裝置，再記錄數據。'}
            </span>
          </div>
          <button data-testid="m07-mass-record" onClick={record}>
            <ClipboardPlus size={18} />
            記錄數據
          </button>
        </div>
        {panel && (
          <aside className="m7m-panel">
            <div className="m7m-info">
              <strong>{panel === 'atoms' ? '反應前後的原子數' : '化學反應四大常見現象'}</strong>
              <button data-testid="m07-mass-close" onClick={() => setPanel(null)}>
                收合
              </button>
            </div>
            {panel === 'atoms' ? (
              <>
                <p className="font-bold text-center py-2">
                  {gas ? 'NaHCO₃ ＋ HCl → NaCl ＋ H₂O ＋ CO₂' : 'CaCl₂ ＋ Na₂CO₃ → CaCO₃ ＋ 2 NaCl'}
                </p>
                <table className="w-full text-center">
                  <thead>
                    <tr>
                      <th>元素</th>
                      <th>反應前</th>
                      <th>反應後</th>
                    </tr>
                  </thead>
                  <tbody>
                    {atoms
                      .filter((a) => a.before || a.after)
                      .map((a) => (
                        <tr key={a.symbol}>
                          <th>{a.symbol}</th>
                          <td>{a.before}</td>
                          <td>{a.after}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
                <p className="text-center text-teal-800 font-bold pt-2">
                  {conserved ? '各元素原子數守恆。' : '原子數不符。'}
                  {gas ? '逸散的 CO₂ 也要算進去。' : ''}
                </p>
              </>
            ) : (
              <div className="grid grid-cols-2 gap-2 pt-2">
                {phenomena.map(([label, name, detail], i) => (
                  <article
                    className="rounded-xl bg-slate-50 p-3 text-sm"
                    key={label}
                    style={{ borderTop: '4px solid ' + ['#0284c7', '#ea580c', '#9333ea', '#64748b'][i] }}
                  >
                    <strong className="block text-base">
                      {label} · {name}
                    </strong>
                    <p>{detail}</p>
                  </article>
                ))}
              </div>
            )}
          </aside>
        )}
      </div>
      {!playIntent ? (
        <div className="shrink-0 m7row rounded-xl border border-slate-200 bg-white px-2.5 py-1">
          <button
            aria-pressed={playing}
            onClick={() => {
              if (done) setTick(0);
              setPlaying(!playing);
            }}
          >
            {done ? '重播' : playing ? '暫停' : '播放'}
          </button>
          <button
            disabled={done}
            onClick={() => {
              setPlaying(false);
              setTick((t) => Math.min(100, t + 5));
            }}
          >
            單步
          </button>
          <button aria-pressed={slow} onClick={() => setSlow(!slow)}>
            慢速
          </button>
          <button onClick={reset}>重設</button>
        </div>
      ) : null}
    </div>
  );
}
