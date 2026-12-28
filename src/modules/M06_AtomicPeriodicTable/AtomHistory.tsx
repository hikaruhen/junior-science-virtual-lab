import { useState } from 'react';
import { ArrowLeft, ArrowRight, RotateCcw } from 'lucide-react';

// Historical references: https://plato.stanford.edu/entries/atomism-modern/
// https://history.aip.org/exhibits/electron/jjelectr.htm
// https://openstax.org/books/physics/pages/22-1-the-structure-of-the-atom
// https://www.nobelprize.org/uploads/sites/2/2025/05/Chadwick-1935-Neutronen.pdf
const milestones = [
  {
    id: 'dalton',
    year: '1808',
    name: '道爾頓',
    model: '實心球模型',
    question: '化學反應時，原子去哪了？',
    observation: '同一種化合物中，各元素的質量比固定。道爾頓認為原子像不可再分的小球，能按固定數目結合。',
    act: '讓小球重新組合',
    result: '數一數，兩種顏色各有 2 顆。前後數量都沒變，改變的是組合方式。',
  },
  {
    id: 'thomson',
    year: '1904',
    name: '湯姆生',
    model: '葡萄乾布丁模型',
    question: '原子裡面還有更小的粒子嗎？',
    observation: '1897 年，湯姆生研究陰極射線，發現帶負電的電子。他提出一個能解釋原子電中性的模型。',
    act: '透視布丁內部',
    result: '負電的電子像葡萄乾，散布在均勻帶正電的布丁中。這個模型還沒有原子核。',
  },
  {
    id: 'rutherford',
    year: '1911',
    name: '拉塞福',
    model: '核式模型',
    question: '正電荷分散在整顆原子裡嗎？',
    observation: '蓋革與馬士登用帶正電的 α 粒子轟擊金箔。多數直穿，少數偏轉，極少數甚至折返。',
    act: '追蹤 α 粒子',
    result: '拉塞福推論，正電荷與大部分質量集中在極小的原子核。α 粒子越靠近核，受到的排斥越強。',
  },
  {
    id: 'chadwick',
    year: '1932',
    name: '查兌克',
    model: '原子核裡的中子',
    question: '核內除了質子，還有什麼？',
    observation: '用 α 粒子轟擊鈹會產生能撞出質子的輻射。查兌克發現其中的粒子不帶電，質量接近質子。',
    act: '找出碳核裡的中子',
    result: '碳-12 的核有 6 個質子和 6 個中子。中子增加質量，不增加電荷。',
  },
];

export function AtomHistory({ onBack }: { onBack: () => void }) {
  const [index, setIndex] = useState(0);
  const [shown, setShown] = useState(false);
  const step = milestones[index];
  function choose(next: number) {
    setIndex(next);
    setShown(false);
  }
  return (
    <div className="m6a-history flex min-h-0 flex-1 flex-col gap-2 overflow-auto">
      <div className="flex flex-wrap gap-1.5">
        <button className="m6a-action" data-testid="m06-toggle-history" onClick={onBack}>
          <ArrowLeft size={18} />
          回到組裝
        </button>
        {milestones.map((m, i) => (
          <button
            className="m6a-action flex-1"
            key={m.id}
            aria-pressed={index === i}
            data-testid={'m06-history-' + m.id}
            onClick={() => choose(i)}
          >
            <span className="text-xs tabular-nums opacity-85">{m.year}</span>
            {m.name}
          </button>
        ))}
      </div>
      <div className="m6a-history-grid flex-1">
        <div className="m6-stage justify-center gap-2 p-3 text-center">
          <strong className="text-xl">{step.model}</strong>
          <HistoryPicture key={index === 2 && shown ? 'scatter' : 'model'} index={index} shown={shown} />
          <div className="text-sm font-medium text-slate-600">
            {
              [
                '示意反應 · 顏色代表不同元素',
                '正電均勻分布 · 電子帶負電',
                '代表路徑示意 · 粒子數量與大小不按比例',
                '碳-12 核內示意 · 紅色為質子',
              ][index]
            }
          </div>
        </div>
        <aside className="flex flex-col justify-center gap-4 rounded-2xl border border-slate-200 bg-white p-5">
          <div className="text-base font-bold text-teal-700">
            {step.year} 年　{step.name}
          </div>
          <h3 className="text-xl font-bold">{step.question}</h3>
          <p className="text-base leading-relaxed">{step.observation}</p>
          <button
            className="m6a-action"
            data-testid="m06-history-act"
            aria-pressed={!shown}
            onClick={() => setShown(!shown)}
          >
            {shown ? (
              <>
                <RotateCcw size={17} />
                重看模型
              </>
            ) : (
              step.act
            )}
          </button>
          <div aria-live="polite">
            {shown && (
              <p className="rounded-xl bg-teal-50 p-3 font-medium leading-relaxed text-teal-950">
                {step.result}
              </p>
            )}
          </div>
          <button
            className="m6a-action"
            data-testid="m06-history-next"
            onClick={() => (index === 3 ? onBack() : choose(index + 1))}
          >
            {index === 3 ? '試著改變中子數' : '下一站 · ' + milestones[index + 1].name}
            <ArrowRight size={17} />
          </button>
        </aside>
      </div>
    </div>
  );
}

function HistoryPicture({ index, shown }: { index: number; shown: boolean }) {
  return (
    <svg
      viewBox="0 0 540 310"
      className="mx-auto min-h-[205px] w-full max-w-[700px] flex-1"
      aria-label={milestones[index].model}
    >
      <defs>
        {['#15847a', '#db7723', '#b54a24', '#466782', '#1177c2'].map((c, i) => (
          <radialGradient id={'historySphere' + i} key={c} cx=".32" cy=".26" r=".75">
            <stop stopColor="white" stopOpacity=".7" />
            <stop offset=".66" stopColor={c} />
            <stop offset="1" stopColor={c} />
          </radialGradient>
        ))}
      </defs>
      {index === 0 &&
        [0, 1, 2, 3].map((i) => {
          const x = shown ? (i % 2 ? 310 : 230) : [110, 350, 190, 430][i];
          const y = shown ? (i < 2 ? 93 : 217) : 155;
          return (
            <g
              key={i}
              style={{ transform: 'translate(' + x + 'px,' + y + 'px)', transition: 'transform .7s ease' }}
            >
              <circle r="40" fill={i % 2 ? '#db7723' : '#15847a'} />
              <circle r="40" fill={'url(#historySphere' + (i % 2) + ')'} />
            </g>
          );
        })}
      {index === 1 && (
        <g>
          <circle cx="270" cy="155" r="139" fill="#f3a975" stroke="#ba4d1c" strokeWidth="2" />
          <circle cx="270" cy="155" r="139" fill="url(#historySphere1)" opacity={shown ? 0.12 : 0.8} />
          {shown && (
            <g textAnchor="middle" fontSize="25" fontWeight="bold">
              {[
                [192, 104],
                [344, 92],
                [270, 110],
                [216, 183],
                [300, 192],
                [252, 259],
              ].map(([x, y]) => (
                <text key={x} x={x} y={y + 8} fill="#9a3412">
                  +
                </text>
              ))}
              {[
                [255, 72],
                [195, 138],
                [312, 135],
                [249, 208],
                [355, 197],
                [300, 253],
              ].map(([x, y]) => (
                <g key={x}>
                  <circle cx={x} cy={y} r="16" fill="#0369a1" />
                  <text x={x} y={y + 8} fill="white">
                    −
                  </text>
                </g>
              ))}
            </g>
          )}
        </g>
      )}
      {index === 2 && (
        <g>
          <circle
            cx="270"
            cy="155"
            r="141"
            fill="#dbedfc"
            fillOpacity=".45"
            stroke="#9fc6e2"
            strokeDasharray="6 5"
          />
          {[
            [190, 100],
            [220, 238],
            [285, 56],
            [396, 181],
            [314, 258],
            [335, 114],
          ].map(([x, y]) => (
            <g key={x}>
              <circle cx={x} cy={y} r="10" fill="#0369a1" />
              <path d={'M' + (x - 5) + ' ' + y + 'h10'} stroke="white" strokeWidth="2" />
            </g>
          ))}
          <circle cx="270" cy="155" r="15" fill="#cf4628" />
          <path d="M261 155h18 M270 146v18" stroke="white" strokeWidth="3" />
          <text x="295" y="162" fontSize="18" fill="#9a3412">
            原子核
          </text>
          {[
            'M20 38 H520',
            'M20 72 H520',
            'M20 122 H210 Q260 122 314 95 L470 16',
            'M20 160 H214 Q252 160 201 190 L20 259',
            'M20 212 H220 Q257 212 332 233 L510 285',
            'M20 277 H390',
          ].map((path, i) => (
            <g key={i}>
              {shown && (
                <path d={path} stroke="#0f766e" strokeWidth="2.5" strokeDasharray="7 4" fill="none" />
              )}
              {shown ? (
                <circle r="7" fill="#0f766e">
                  <animateMotion path={path} dur="1.8s" fill="freeze" />
                </circle>
              ) : (
                <circle cx="20" cy={[38, 72, 122, 160, 212, 277][i]} r="7" fill="#0f766e" />
              )}
            </g>
          ))}
        </g>
      )}
      {index === 3 && (
        <g>
          {Array.from({ length: 12 }, (_, i) => {
            const x = 165 + (i % 4) * 70 + (Math.floor(i / 4) % 2) * 18 - 9;
            const y = 90 + Math.floor(i / 4) * 65;
            const neutral = (i + Math.floor(i / 4)) % 2 === 1;
            return (
              <g key={i} transform={'translate(' + x + ' ' + y + ')'}>
                {neutral && !shown ? (
                  <circle r="34" fill="#e2e8f0" stroke="#94a3b8" strokeDasharray="5 4" />
                ) : (
                  <>
                    <circle r="34" fill={neutral ? '#466782' : '#b54a24'} />
                    <circle r="34" fill={'url(#historySphere' + (neutral ? 3 : 2) + ')'} />
                  </>
                )}
                <text
                  y="9"
                  fontSize="27"
                  fontWeight="bold"
                  fill={neutral && !shown ? '#475569' : 'white'}
                  textAnchor="middle"
                >
                  {neutral ? (shown ? '0' : '?') : '+'}
                </text>
              </g>
            );
          })}
        </g>
      )}
    </svg>
  );
}
