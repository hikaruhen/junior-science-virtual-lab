import { useEffect, useRef, useState } from 'react'
import type { DataPoint, PlayIntentState } from '../../types/simulation'
import { massExperiment, phenomena, reactions, type ReactionId } from './m07Engine'
import { AtomComparison } from './SubExpEquationBalance'

export interface MassProps {
  playIntent?: PlayIntentState
  onRecordDataPoint?: (point:DataPoint)=>void
  active?: boolean
  mission?: boolean
}

function Vessel({gas,closed,p,reading}:{gas:boolean;closed:boolean;p:number;reading:number}) {
  const r = 9+30*p
  return <svg viewBox="0 0 230 240" preserveAspectRatio="xMidYMid meet" className="h-full w-full max-h-full select-none" role="img" aria-label={'天平讀數 '+reading.toFixed(2)+' g'}>
    <rect x="65" y="130" width="100" height="51" fill="#7dd3fc"/>
    {!gas && <g opacity={p}><rect x="65" y="130" width="100" height="51" fill="#e2e8f0"/>
      <path d="M65 181v-12q25 -10 50 0t50 -3v15Z" fill="white" stroke="#94a3b8"/></g>}
    {gas && p>0 && p<1 && Array.from({length:16},(_,i)=>
      <circle key={i} cx={78+(i*23)%75} cy={175-((p*420+i*31)%(closed?72:150))} r={3+i%3} fill="white" stroke="#0369a1"/>)}
    <path d={closed?'M99 91v10L65 124v57h100v-57l-34-23V91':'M55 96h10v85h100V96h10'} stroke="#164e63" strokeWidth="3" fill="none" strokeLinejoin="round"/>
    <path d="M65 142h16m-16 12h10m-10 12h16" stroke="#164e63" strokeWidth="2"/>
    {closed && (gas ? <g fill="#fda4af" stroke="#9f1239" strokeWidth="2"><rect x="98" y="85" width="34" height="9" rx="3"/><circle cx="115" cy={88-r} r={r}/></g>
      : <rect x="97" y="78" width="36" height="17" rx="3" fill="#475569"/>)}
    <rect x="24" y="182" width="182" height="9" rx="4" fill="#475569"/>
    <rect x="36" y="191" width="158" height="46" rx="9" fill="#164e63"/>
    <text x="115" y="222" textAnchor="middle" fill="white" fontSize="25" fontFamily="monospace">{reading.toFixed(2)} g</text>
  </svg>
}

export function SubExpMassConservation({playIntent,onRecordDataPoint,active=true,mission}:MassProps) {
  const [id,setId] = useState<ReactionId>('gas')
  const [closed,setClosed] = useState(true)
  const [tick,setTick] = useState(0)
  const [playing,setPlaying] = useState(false)
  const [slow,setSlow] = useState(false)
  const [records,setRecords] = useState<string[]>([])
  const [stage,setStage] = useState(0)
  const [showPhenomena,setShowPhenomena] = useState(false)
  const previous = useRef(playIntent)
  const running = playIntent?.isPlaying ?? playing
  const speed = playIntent?.speed ?? (slow ? 0.5 : 1)
  const gas = id==='gas'
  const sample = massExperiment(id,closed,tick/100)
  function reset() {
    setPlaying(false)
    setTick(0)
  }
  useEffect(()=>{
    const old = previous.current
    previous.current = playIntent
    if (!old || !playIntent) return
    if (old.resetCounter!==playIntent.resetCounter) {
      reset()
      setRecords([])
      setStage(0)
    } else if (active && old.stepCounter!==playIntent.stepCounter)
      setTick(t=>Math.min(100,t+5))
  },[playIntent,active])
  const done = tick===100
  useEffect(()=>{
    if (done || !active) { setPlaying(false); return }
    if (!running) return
    const timer = window.setInterval(()=>setTick(t=>Math.min(100,t+1)),60/speed)
    return ()=>window.clearInterval(timer)
  },[active,done,running,speed])
  if (sample.kind==='invalid') return <p>{sample.reason}</p>
  const {readingG,generatedG,escapedG,atoms,conserved} = sample.value
  const note = reactions[id].name+' · '+(closed?'密閉':'開放')
  function record() {
    onRecordDataPoint?.({id:crypto.randomUUID(),t:tick*0.06,note,series:{progress:tick/100,readingG,generatedG,escapedG}})
    setRecords(old=>[`${note} · ${tick}% · ${readingG.toFixed(2)} g`,...old].slice(0,4))
    if (gas && closed) setStage(s=>s===2 ? s : tick===0 ? 1 : done && s===1 ? 2 : s)
  }
  return <div className="relative flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden">
    <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1">
      <div className="m7row">
        {(['gas','solid'] as const).map(key=><button key={key} aria-pressed={key===id} onClick={()=>{if(key!==id){reset();setId(key)}}}>{reactions[key].name}</button>)}
        <button aria-pressed={closed} onClick={()=>setClosed(true)}>密閉容器</button>
        <button aria-pressed={!closed} onClick={()=>setClosed(false)}>開放燒杯</button>
      </div>
      <div className="m7row">
        <button type="button" aria-expanded={showPhenomena} onClick={()=>setShowPhenomena(v=>!v)}>四大反應現象</button>
        <button type="button" onClick={record}>記錄數據</button>
      </div>
    </div>
    {mission && <b className="shrink-0 rounded-lg bg-amber-50 px-3 py-1 text-xs text-amber-950">{['選擇密閉產氣實驗，先記錄反應前的質量。','反應完成後再記錄一次密閉產氣實驗的質量。','過關！氣球留住了二氧化碳，兩次讀數相同。'][stage]}</b>}

    {/* 全幅質量守恆主舞台 */}
    <div className="relative grid flex-1 min-h-0 grid-cols-1 gap-2 overflow-hidden md:grid-cols-12">
      <section className="m7box flex min-h-0 flex-col overflow-hidden md:col-span-7">
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-1.5">
          <div className="flex flex-wrap items-baseline gap-3">
            <span className="text-xs font-bold text-slate-600">天平讀數 <strong className="font-mono text-xl font-extrabold text-teal-900">{readingG.toFixed(2)} g</strong></span>
            <span className="text-xs font-bold text-slate-600">生成 CO₂ <strong className="font-mono text-base text-sky-800">{generatedG.toFixed(2)} g</strong></span>
            <span className="text-xs font-bold text-slate-600">逸散 <strong className="font-mono text-base text-rose-700">{escapedG.toFixed(2)} g</strong></span>
          </div>
          <span className="font-mono text-sm font-extrabold text-slate-700">{done?'完成':running?'反應中':'待命'} {tick}%</span>
        </div>
        <div className="flex flex-1 min-h-0 w-full items-center justify-center overflow-hidden p-1">
          <Vessel gas={gas} closed={closed} p={tick/100} reading={readingG}/>
        </div>
        <progress aria-label="反應進度" value={tick} max={100} className="shrink-0 h-2.5 w-full" style={{accentColor:'#0e7490'}}/>
      </section>

      <section className="m7box flex min-h-0 flex-col justify-between overflow-y-auto md:col-span-5">
        <div>
          <h4 style={{textAlign:'center'}}>反應前　←　每組原子數　→　反應後</h4>
          <AtomComparison rows={atoms.filter((row) => row.before > 0 || row.after > 0)}/>
          <div className="mt-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-center text-sm font-extrabold text-emerald-900">
            {conserved?'✓ 各元素原子數守恆':'原子數不符'}
          </div>
        </div>
        {records.length > 0 ? (
          <div className="mt-2 space-y-1 rounded-xl border border-slate-200 bg-slate-50 p-2 font-mono text-xs">
            {records.map((line,i)=><div key={i}>{line}</div>)}
          </div>
        ) : (
          <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50 p-2 text-xs font-semibold text-slate-700">
            {gas ? closed?'氣球留住 CO₂，密閉系統總質量不變。':'開放系統 CO₂ 逸散，天平讀數變小但總原子數守恆。':'白色碳酸鈣留於杯內，開放或密閉讀數皆不變。'}
          </div>
        )}
      </section>

      {showPhenomena ? (
        <div className="absolute right-3 top-2 z-20 w-[min(94%,480px)] rounded-2xl border border-slate-300 bg-white/95 p-3 shadow-xl backdrop-blur">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-bold text-slate-900">化學反應四大常見現象</span>
            <button type="button" onClick={()=>setShowPhenomena(false)}>收合</button>
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            {phenomena.map(([label,name,detail],i)=><article className="rounded-xl border border-slate-200 bg-slate-50 p-2" key={label} style={{borderTop:'4px solid '+['#0284c7','#ea580c','#9333ea','#64748b'][i]}}>
              <div className="font-bold text-slate-900">{label} · {name}</div><p className="mt-0.5 text-slate-700">{detail}</p></article>)}
          </div>
        </div>
      ) : null}
    </div>

    {!playIntent ? (
      <div className="shrink-0 m7row rounded-xl border border-slate-200 bg-white px-2.5 py-1">
        <button aria-pressed={playing} onClick={()=>{if(done)setTick(0);setPlaying(!playing)}}>{done?'重播':playing?'暫停':'播放'}</button>
        <button disabled={done} onClick={()=>{setPlaying(false);setTick(t=>Math.min(100,t+5))}}>單步</button>
        <button aria-pressed={slow} onClick={()=>setSlow(!slow)}>慢速</button>
        <button onClick={reset}>重設</button>
      </div>
    ) : null}
  </div>
}

