import { useEffect, useRef, useState } from 'react';
import { Flame, ArrowRightLeft, ListOrdered, RotateCcw } from 'lucide-react';
import { getOxygenActivityEntry, sortByOxygenActivity } from '../../engines/chemistryEngine';
import type { DataPoint } from '../../types/simulation';
import { RedoxScene } from './RedoxScene';
import './redox.css';

export type CombustionSampleId = 'Mg' | 'Zn' | 'Cu' | 'S';
export type RedoxDemoId = 'mg_co2' | 'c_cuo' | 'c_fe2o3';
export type ActivityQuizElement = 'Mg' | 'C' | 'Zn' | 'Cu';

export interface SubExpRedoxObservation {
  burnedSamples: CombustionSampleId[];
  litmusTestedSamples: CombustionSampleId[];
  redoxDemosObserved: RedoxDemoId[];
  activityOrder: ActivityQuizElement[];
}

export interface SubExpRedoxActivityProps {
  active?: boolean;
  resetCounter?: number;
  onRecordDataPoint?: (point: DataPoint) => void;
  onObservationChange?: (obs: SubExpRedoxObservation) => void;
}

const samples = {
  Mg: {
    name: '鎂帶',
    eq: '2Mg + O₂ → 2MgO',
    color: '#b3c6d0',
    intensity: 4,
    result: '發出強烈白光，留下白色氧化鎂。',
    test: '部分氧化鎂與水反應生成氫氧化鎂，水溶液呈鹼性，紅色石蕊變藍。',
  },
  Zn: {
    name: '鋅粉',
    eq: '2Zn + O₂ → 2ZnO',
    color: '#798899',
    intensity: 3,
    result: '鋅粉燃燒時發出藍綠色光。氧化鋅熱時偏黃，冷卻後變白。',
    test: '氧化鋅難溶於水，兩張試紙都沒有明顯變色。',
  },
  Cu: {
    name: '銅片',
    eq: '2Cu + O₂ → 2CuO',
    color: '#bd663b',
    intensity: 1,
    result: '銅片沒有明顯火焰，表面逐漸生成黑色氧化銅。',
    test: '氧化銅難溶於水，兩張試紙都沒有明顯變色。',
  },
  S: {
    name: '硫粉',
    eq: 'S + O₂ → SO₂',
    color: '#f6cc35',
    intensity: 2,
    result: '硫是非金屬。燃燒時有藍色火焰，產生無色的二氧化硫。',
    test: '二氧化硫溶於水後，溶液呈酸性，藍色石蕊變紅。',
  },
} as const;
const demos = {
  mg_co2: {
    name: '鎂與二氧化碳',
    action: '放入燃燒的鎂帶',
    question: '二氧化碳能讓燃燒的鎂熄滅嗎？',
    eq: '2Mg + CO₂ → 2MgO + C',
    result: '鎂持續燃燒，留下白色氧化鎂與黑色碳粒。',
    gain: 'Mg → MgO',
    loss: 'CO₂ → C',
    reason: '鎂比碳更容易與氧結合。',
  },
  c_cuo: {
    name: '碳還原氧化銅',
    action: '加熱混合粉末',
    question: '黑色粉末加熱後，能找到銅嗎？',
    eq: '2CuO + C → 2Cu + CO₂',
    result: '出現紅棕色銅，生成的二氧化碳使澄清石灰水變混濁。',
    gain: 'C → CO₂',
    loss: 'CuO → Cu',
    reason: '碳比銅更容易與氧結合。',
  },
  c_fe2o3: {
    name: '高爐煉鐵',
    action: '啟動高爐',
    question: '誰帶走了氧化鐵中的氧？',
    eq: 'Fe₂O₃ + 3CO → 2Fe + 3CO₂',
    result: '焦炭在高爐中產生的一氧化碳還原氧化鐵。鐵在高溫區熔化。',
    gain: 'CO → CO₂',
    loss: 'Fe₂O₃ → Fe',
    reason: '這裡顯示高爐中的主要還原反應。',
  },
} as const;
const choices = { Cu: '銅', Mg: '鎂', Zn: '鋅', C: '碳' } as const;
const solution = sortByOxygenActivity(Object.keys(choices)).sorted;
const empty = (): SubExpRedoxObservation => ({
  burnedSamples: [],
  litmusTestedSamples: [],
  redoxDemosObserved: [],
  activityOrder: [],
});
const tabs = [
  ['a', '加熱觀察', Flame],
  ['b', '氧的轉移', ArrowRightLeft],
  ['c', '活性排序', ListOrdered],
] as const;

export function SubExpRedoxActivity({
  active = true,
  resetCounter = 0,
  onRecordDataPoint,
  onObservationChange,
}: SubExpRedoxActivityProps) {
  const [section, setSection] = useState<'a' | 'b' | 'c'>('a');
  const [sample, setSample] = useState<CombustionSampleId>('Mg');
  const [demo, setDemo] = useState<RedoxDemoId>('mg_co2');
  const [obs, setObs] = useState(empty);
  const [running, setRunning] = useState(false);
  const timer = useRef<number>();
  const [tested, setTested] = useState(false);
  const [trial, setTrial] = useState(0);
  const { burnedSamples, litmusTestedSamples, redoxDemosObserved, activityOrder } = obs;
  const heating = section === 'a';
  const done = !running && (heating ? burnedSamples.includes(sample) : redoxDemosObserved.includes(demo));
  const complete = activityOrder.length === 4;
  const correct = complete && solution.every((sym, i) => sym === activityOrder[i]);
  const bench = heating ? samples[sample] : demos[demo];
  const action = heating ? '加熱樣本' : demos[demo].action;
  const callback = useRef(onObservationChange);
  callback.current = onObservationChange;
  useEffect(() => {
    callback.current?.(obs);
  }, [obs]);
  useEffect(() => {
    setRunning(false);
    setObs(empty());
    setSection('a');
    setDemo('mg_co2');
    setSample('Mg');
    setTested(false);
    return () => window.clearTimeout(timer.current);
  }, [resetCounter]);
  function cancel() {
    window.clearTimeout(timer.current);
    setRunning(false);
  }
  useEffect(() => {
    if (!active) cancel();
  }, [active]);
  function run() {
    if (running) return;
    setTrial((v) => v + 1);
    setRunning(true);
    setTested(false);
    timer.current = window.setTimeout(
      () => {
        setRunning(false);
        if (heating) {
          setObs((prev) =>
            prev.burnedSamples.includes(sample)
              ? prev
              : { ...prev, burnedSamples: [...prev.burnedSamples, sample] },
          );
          onRecordDataPoint?.({
            id: crypto.randomUUID(),
            t: trial + 1,
            note: '加熱觀察 · ' + samples[sample].name + ' · ' + samples[sample].result,
            series: {
              intensity: samples[sample].intensity,
              ...(sample === 'S' ? {} : { activityRank: getOxygenActivityEntry(sample)!.activityRank }),
            },
          });
        } else {
          setObs((prev) =>
            prev.redoxDemosObserved.includes(demo)
              ? prev
              : { ...prev, redoxDemosObserved: [...prev.redoxDemosObserved, demo] },
          );
        }
      },
      window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 120 : 2300,
    );
  }
  function test() {
    if (!heating || !done) return;
    setTested(true);
    setObs((prev) =>
      prev.litmusTestedSamples.includes(sample)
        ? prev
        : { ...prev, litmusTestedSamples: [...prev.litmusTestedSamples, sample] },
    );
  }
  function setOrder(activityOrder: ActivityQuizElement[]) {
    setObs((prev) => ({ ...prev, activityOrder }));
  }
  return (
    <div className="rx7">
      <div className="rx7-tabs">
        {tabs.map(([key, label, Icon]) => (
          <button
            key={key}
            data-testid={'m07-redox-tab-' + key}
            aria-pressed={section === key}
            onClick={() => {
              cancel();
              setSection(key);
              setTested(litmusTestedSamples.includes(sample));
            }}
          >
            <Icon size={18} />
            {label}
          </button>
        ))}
      </div>
      {section === 'c' ? (
        <section className="rx7-order" data-testid="m07-activity-order-section">
          <h3>誰最容易與氧結合？</h3>
          <p>從對氧活性最大開始點選，再點一次可以移除。</p>
          <div className="rx7-slots" data-testid="m07-order-slots">
            {[0, 1, 2, 3].map((i) => (
              <span key={i}>{activityOrder[i] || '？'}</span>
            ))}
          </div>
          <div className="rx7-choices">
            {(Object.keys(choices) as ActivityQuizElement[]).map((el) => (
              <button
                key={el}
                data-testid={'m07-order-chip-' + el}
                aria-pressed={activityOrder.includes(el)}
                onClick={() =>
                  setOrder(
                    activityOrder.includes(el)
                      ? activityOrder.filter((v) => v !== el)
                      : [...activityOrder, el],
                  )
                }
              >
                <b>{el}</b>
                {choices[el]}
              </button>
            ))}
            <button data-testid="m07-clear-order-btn" onClick={() => setOrder([])}>
              <RotateCcw size={17} />
              清空
            </button>
          </div>
          <div
            role="status"
            className={complete && !correct ? 'rx7-hint' : 'rx7-ok'}
            data-testid="m07-order-status"
          >
            {correct
              ? '排序正確！鎂能從二氧化碳奪氧，碳能還原氧化鋅，鋅比銅活潑。'
              : complete
                ? '再想想，鎂能從二氧化碳奪氧，碳在高溫下能還原氧化鋅。'
                : '線索：高溫下，碳能從氧化鋅取走氧。'}
          </div>
        </section>
      ) : (
        <section className="rx7-panel" data-testid={'m07-redox-section-' + section}>
          <div className="rx7-picker">
            {heating
              ? (Object.keys(samples) as CombustionSampleId[]).map((id) => (
                  <button
                    key={id}
                    data-testid={'m07-sample-' + id}
                    aria-pressed={sample === id}
                    onClick={() => {
                      cancel();
                      setSample(id);
                      setTested(litmusTestedSamples.includes(id));
                    }}
                  >
                    <i style={{ backgroundColor: samples[id].color }} />
                    {samples[id].name} {id}
                    {burnedSamples.includes(id) ? ' ✓' : ''}
                  </button>
                ))
              : (Object.keys(demos) as RedoxDemoId[]).map((id) => (
                  <button
                    key={id}
                    data-testid={'m07-redox-demo-' + id}
                    aria-pressed={demo === id}
                    onClick={() => {
                      cancel();
                      setDemo(id);
                    }}
                  >
                    {demos[id].name}
                    {redoxDemosObserved.includes(id) ? ' ✓' : ''}
                  </button>
                ))}
          </div>
          <div className="rx7-body">
            <RedoxScene
              key={section + sample + demo + trial}
              kind={heating ? sample : demo}
              running={running}
              done={done}
              tested={heating && tested}
              run={run}
              test={test}
            />
            <aside>
              <div aria-live="polite" className="rx7-reading">
                <strong>{done ? bench.eq : heating ? '加熱後有什麼變化？' : demos[demo].question}</strong>
                <p>
                  {done
                    ? bench.result
                    : running
                      ? '觀察顏色、光和生成物的變化。'
                      : heating
                        ? '點酒精燈的燈芯，觀察樣本。'
                        : '點選器材，觀察氧的去向。'}
                </p>
              </div>
              {done && heating && tested && (
                <div className="rx7-ok" role="status">
                  {samples[sample].test}
                </div>
              )}
              {done && !heating && (
                <div className="rx7-transfer">
                  <b>得氧 · 還原劑　{demos[demo].gain}</b>
                  <b>失氧 · 氧化劑　{demos[demo].loss}</b>
                  <span>{demos[demo].reason}</span>
                </div>
              )}
              <div className="rx7-actions">
                <button
                  data-testid={heating ? 'm07-burn-btn' : 'm07-run-redox-btn'}
                  className={!done ? 'rx7-main' : ''}
                  disabled={running}
                  aria-busy={running}
                  onClick={run}
                >
                  {running ? (
                    '反應中…'
                  ) : done ? (
                    <>
                      <RotateCcw size={18} />
                      再看一次
                    </>
                  ) : (
                    action
                  )}
                </button>
                {heating && (
                  <button
                    data-testid="m07-litmus-btn"
                    disabled={!done || tested}
                    className={done && !tested ? 'rx7-main' : ''}
                    onClick={test}
                  >
                    {tested ? '已測石蕊 ✓' : '加水測石蕊'}
                  </button>
                )}
              </div>
            </aside>
          </div>
        </section>
      )}
    </div>
  );
}
