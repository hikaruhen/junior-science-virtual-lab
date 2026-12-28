import { useState } from 'react'
import { checkEquation, equations, formulaBalls } from './m07Engine'

const colors: Record<string,string> = {
  H:'#0369a1', O:'#be123c', C:'#334155', N:'#4338ca', Mg:'#9a3412',
  Ca:'#6d28d9', Cl:'#047857', Na:'#a21caf',
}
const display = (formula:string) => formula.replace(/\d/g, n => '₀₁₂₃₄₅₆₇₈₉'[Number(n)])

export function AtomComparison({rows}: {rows: {symbol:string; before:number; after:number}[]}) {
  const max = Math.max(1,...rows.flatMap(r => [r.before,r.after]))
  return <div>{rows.map(({symbol,before,after}) => {
    const bar = (count:number) => <span style={{width:count/max*100+'%',height:10,borderRadius:6,background:colors[symbol]}}/>
    return <div key={symbol} style={{display:'grid',gridTemplateColumns:'1fr 32px 42px 32px 1fr',alignItems:'center',textAlign:'center',minHeight:32}}>
      <div style={{display:'flex',justifyContent:'end'}}>{bar(before)}</div>
      <b>{before}</b><strong style={{color:colors[symbol]}}>{symbol}</strong><b>{after}</b>
      <div style={{display:'flex'}}>{bar(after)}</div>
    </div>
  })}</div>
}

export function SubExpEquationBalance({mission=false}:{mission?:boolean}) {
  const [index,setIndex] = useState(0)
  const [answers,setAnswers] = useState(() => equations.map(q => Array<number>(q.left.length+q.right.length).fill(1)))
  const q = equations[index]
  const values = answers[index]
  const checks = equations.map((item,i) => checkEquation(item,answers[i]))
  const result = checks[index]
  const solved = checks.filter(c => c.isBalanced && c.isSimplestRatio).length
  const rows = Object.entries(result.elementChecks).map(([symbol,c]) => ({symbol,before:c.reactantCount,after:c.productCount}))
  const mismatch = rows.find(r => r.before !== r.after)
  function change(i:number,delta:number) {
    setAnswers(old => old.map((a,j) => j===index ? a.map((n,k) => k===i ? Math.max(1,Math.min(6,n+delta)) : n) : a))
  }
  function side(formulas:readonly string[],offset:number) {
    return formulas.map((f,j) => {
      const i = offset+j
      const atoms = formulaBalls(f)
      return <div key={f} style={{flex:'1 1 130px',textAlign:'center'}}>
        <strong style={{fontSize:21}}>{values[i] > 1 && values[i]}{display(f)}</strong>
        <div className="m7row" style={{justifyContent:'center',margin:'6px 0'}}>
          <button aria-label={'減少 '+f} disabled={values[i]===1} onClick={()=>change(i,-1)}>−</button>
          <b>{values[i]}</b>
          <button aria-label={'增加 '+f} disabled={values[i]===6} onClick={()=>change(i,1)}>＋</button>
        </div>
        <div style={{display:'flex',flexWrap:'wrap',gap:5,justifyContent:'center'}}>
          {Array.from({length:values[i]},(_,k) => <span key={k} style={{display:'flex'}}>
            {atoms.map((a,l) => <b key={l} style={{borderRadius:'50%',background:colors[a],color:'white',width:22,lineHeight:'22px',fontSize:12,boxShadow:'inset 2px 3px 4px #ffffff55'}}>{a}</b>)}
          </span>)}
        </div>
      </div>
    })
  }
  const expression = [...q.left,...q.right].map((f,i) => (values[i]===1?'':values[i])+display(f))
  return <div className="flex flex-1 min-h-0 flex-col gap-2 overflow-hidden">
    <div className="m7row shrink-0">{equations.map((item,i) =>
      <button key={item.name} aria-pressed={index===i} onClick={()=>setIndex(i)}>{item.name}{checks[i].isBalanced && checks[i].isSimplestRatio && ' ✓'}</button>)}</div>
    {mission && <b className="shrink-0 rounded-lg bg-amber-50 px-3 py-1 text-xs text-amber-950">用最簡整數比平衡三道反應式 · 已完成 {solved} 道{solved>=3 && '，過關！'}</b>}
    <h3 className="shrink-0 rounded-xl border border-slate-200 bg-white py-2 text-center font-mono text-2xl sm:text-3xl font-extrabold text-teal-900">
      {expression.slice(0,q.left.length).join(' + ')} → {expression.slice(q.left.length).join(' + ')}
    </h3>
    <div className="m7grid flex-1 min-h-0 overflow-y-auto">
      <section className="m7box flex flex-col justify-center"><h4>反應物 · 相對質量 {result.reactantTotalMassGPerMol?.toFixed(2)}</h4><div className="m7row">{side(q.left,0)}</div></section>
      <section className="m7box flex flex-col justify-center"><h4>生成物 · 相對質量 {result.productTotalMassGPerMol?.toFixed(2)}</h4><div className="m7row">{side(q.right,q.left.length)}</div></section>
    </div>
    <section className="m7box shrink-0">
      <h4 style={{textAlign:'center'}}>反應物　←　各元素原子數　→　生成物</h4>
      <AtomComparison rows={rows}/>
      <div role="status" className="mt-1 text-center text-base font-extrabold" style={{color:result.isBalanced?'#046453':'#923808'}}>
        {result.isBalanced ? result.isSimplestRatio ? '✓ 平衡完成，已是最簡整數比！' : '已平衡，請將係數約分至最簡整數比。'
          : mismatch && `尚未平衡 · ${mismatch.symbol} 原子在${mismatch.before<mismatch.after?'左':'右'}側較少。`}
      </div>
    </section>
  </div>
}
