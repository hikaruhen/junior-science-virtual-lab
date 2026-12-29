import { useEffect, useState } from 'react';
import { checkEquation, equations, formulaBalls } from './m07Engine';
import './EquationBalance.css';

const models: Record<string, [number, number][]> = {
  H2O: [
    [-14, 9],
    [14, 9],
    [0, -5],
  ],
  CO2: [
    [0, 0],
    [-19, 0],
    [19, 0],
  ],
  NH3: [
    [0, -3],
    [-17, 6],
    [0, 14],
    [17, 6],
  ],
  CH4: [
    [0, 0],
    [-17, 0],
    [17, 0],
    [0, -17],
    [0, 17],
  ],
  CaCO3: [
    [-24, 0],
    [9, 0],
    [9, -18],
    [25, 9],
    [-7, 9],
  ],
  CaCl2: [
    [0, 0],
    [-20, 0],
    [20, 0],
  ],
};

// Each group represents the atoms in one formula unit, including for ionic solids.
function ParticleGroups({ formula, count }: { formula: string; count: number }) {
  const atoms = formulaBalls(formula);
  const positions =
    models[formula] ??
    (atoms.length === 1
      ? [[0, 0]]
      : [
          [-10, 0],
          [10, 0],
        ]);
  const columns = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / columns);
  const width = Math.max(...positions.map(([x]) => Math.abs(x))) * 2 + 34;
  const height = Math.max(...positions.map(([, y]) => Math.abs(y))) * 2 + 32;
  return (
    <svg viewBox={`0 0 ${width * columns} ${height * rows}`} aria-hidden="true">
      {Array.from({ length: count }, (_, i) => {
        const row = Math.floor(i / columns);
        const rowLength = Math.min(columns, count - row * columns);
        const x = ((i % columns) + 0.5 + (columns - rowLength) / 2) * width;
        const y = (row + 0.5) * height;
        return (
          <g key={i} transform={`translate(${x} ${y})`}>
            {atoms.map((atom, k) => {
              const [dx, dy] = positions[k];
              return (
                <g key={k} transform={`translate(${dx} ${dy})`} className={`eq-${atom}`}>
                  <circle
                    r={atom === 'H' ? 8.6 : 11}
                    fill={`url(#balance-${atom})`}
                    stroke="var(--edge)"
                    strokeWidth=".6"
                  />
                  <text
                    fill="var(--ink, white)"
                    textAnchor="middle"
                    dy=".35em"
                    fontSize={atom.length === 1 ? 10 : 9}
                    fontWeight="800"
                  >
                    {atom}
                  </text>
                </g>
              );
            })}
          </g>
        );
      })}
    </svg>
  );
}

interface Props {
  mission?: boolean;
  onBalancedEquationsChange?: (names: string[]) => void;
}

export function SubExpEquationBalance({ mission, onBalancedEquationsChange }: Props) {
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState(() =>
    equations.map((q) => Array<number>(q.left.length + q.right.length).fill(1)),
  );
  const q = equations[index];
  const values = answers[index];
  const checks = equations.map((item, i) => checkEquation(item, answers[i]));
  const result = checks[index];
  const solved = equations.filter((_, i) => checks[i].isBalanced && checks[i].isSimplestRatio);
  const solvedKey = solved.map((item) => item.name).join('|');
  useEffect(() => {
    onBalancedEquationsChange?.(solvedKey ? solvedKey.split('|') : []);
  }, [solvedKey, onBalancedEquationsChange]);

  const rows = Object.entries(result.elementChecks);
  const max = Math.max(...rows.flatMap(([, c]) => [c.reactantCount, c.productCount]));
  const mismatch = rows.find(([, c]) => !c.isEqual);
  function change(term: number, delta: number) {
    setAnswers((old) =>
      old.map((a, j) =>
        j === index ? a.map((n, k) => (k === term ? Math.max(1, Math.min(6, n + delta)) : n)) : a,
      ),
    );
  }

  function side(formulas: readonly string[], offset: number, mass: number | null) {
    return (
      <section className="eq-side" style={{ flex: formulas.length }}>
        <header>
          {offset ? '生成物' : '反應物'} <span>相對質量合計 {mass?.toFixed(2) ?? '—'}</span>
        </header>
        <div className="eq-terms">
          {formulas.map((formula, j) => {
            const i = offset + j;
            const count = values[i];
            return (
              <div key={formula} className="eq-term" data-testid={`m07-coeff-${i}`}>
                <strong>
                  <em>{count > 1 && count}</em>
                  {formula.replace(/\d/g, (n) => '₀₁₂₃₄₅₆₇₈₉'[Number(n)])}
                </strong>
                <div className="eq-groups">
                  <ParticleGroups formula={formula} count={count} />
                </div>
                <div className="eq-controls">
                  <button aria-label={'減少 ' + formula} disabled={count === 1} onClick={() => change(i, -1)}>
                    −
                  </button>
                  <b>{count}</b>
                  <button aria-label={'增加 ' + formula} disabled={count === 6} onClick={() => change(i, 1)}>
                    ＋
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    );
  }

  return (
    <div className="eq-lab">
      <svg width="0" height="0" aria-hidden="true" className="absolute">
        <defs>
          {['H', 'O', 'C', 'N', 'Ca', 'Mg', 'Cl'].map((symbol) => (
            <radialGradient
              key={symbol}
              id={'balance-' + symbol}
              className={'eq-' + symbol}
              cx="30%"
              cy="25%"
              r="78%"
            >
              <stop stopColor="var(--light)" />
              <stop offset=".56" stopColor="var(--base)" />
              <stop offset="1" stopColor="var(--edge)" />
            </radialGradient>
          ))}
        </defs>
      </svg>
      <div className="eq-questions">
        {equations.map((item, i) => (
          <button
            key={item.name}
            data-testid={`m07-equation-${i}`}
            aria-pressed={index === i}
            onClick={() => setIndex(i)}
          >
            {item.name}
            {solved.includes(item) && ' ✓'}
          </button>
        ))}
      </div>
      <div className="eq-stage">
        {side(q.left, 0, result.reactantTotalMassGPerMol)}
        <span aria-label="生成">→</span>
        {side(q.right, q.left.length, result.productTotalMassGPerMol)}
      </div>
      <section className="eq-totals">
        <header>
          反應物原子數 <small>每組球代表一個化學式的原子組成</small> <span>生成物原子數</span>
        </header>
        {rows.map(([symbol, { reactantCount, productCount, isEqual }]) => (
          <div key={symbol} className={`eq-count eq-${symbol}`} data-testid={`m07-atom-${symbol}`}>
            <i style={{ width: (reactantCount / max) * 100 + '%' }} />
            <b>{reactantCount}</b>
            <strong>{symbol}</strong>
            <b>{productCount}</b>
            <i style={{ width: (productCount / max) * 100 + '%' }} />
            <span className={isEqual ? 'text-teal-800' : 'text-amber-800'}>{isEqual ? '＝' : '≠'}</span>
          </div>
        ))}
        <div
          role="status"
          data-testid="m07-balance-status"
          className={result.isBalanced ? 'text-teal-800' : 'text-amber-900'}
        >
          {result.isBalanced
            ? result.isSimplestRatio
              ? '✓ 平衡，已是最簡整數比！'
              : '已平衡，請將係數約分至最簡整數比。'
            : mismatch &&
              `調整係數，讓兩側原子數相等。${mismatch[0]} 原子在${mismatch[1].difference > 0 ? '左' : '右'}側較少。`}
          {mission && (
            <span>
              　已完成 {solved.length} 題{solved.length >= 2 ? '，可送出任務' : '，目標 2 題'}
            </span>
          )}
        </div>
      </section>
    </div>
  );
}
