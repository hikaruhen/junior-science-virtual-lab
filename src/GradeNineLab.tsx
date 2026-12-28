import { useRef, useState } from 'react'
import { ArrowLeft, QrCode, X } from 'lucide-react'
import { generateQrMatrix } from './utils/qrCode'
import { currentTopic, enterTopic, labLink, type Lab } from './gradeNine'

export function GradeNineLab({lab, sub}: {lab: Lab, sub:number}) {
  const frame = useRef<HTMLIFrameElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const index = Number.isInteger(sub) && lab.topics[sub-1] ? sub-1 : 0
  const [active,setActive] = useState({lab,index})
  const [ready,setReady] = useState(false)
  const [failed,setFailed] = useState(false)
  const [copied,setCopied] = useState(false)
  const [sharing,setSharing] = useState(false)
  const link = new URL(labLink(active.lab,active.index), location.href).href
  const label = active.lab.topics[active.index][0]
  function load() {
    const doc = frame.current!.contentDocument!
    function sync() {
      const topic = currentTopic(doc,lab)
      if (!topic) return
      setActive(topic)
      const next = labLink(topic.lab,topic.index)
      if (location.search !== next) history.replaceState(null,'',next)
    }
    try {
      enterTopic(doc,lab,index)
      sync()
      setReady(true)
      const update = () => requestAnimationFrame(sync)
      doc.addEventListener('click',update)
      doc.addEventListener('change',update)
    } catch { setFailed(true) }
  }
  return <main className="flex h-dvh flex-col bg-white text-slate-900">
    <header className="flex items-center gap-2 border-b border-slate-300 px-2 py-1 text-sm font-bold">
      <a className="flex items-center min-h-[44px] shrink-0 rounded-xl bg-slate-900 text-white px-3 gap-1" href={'?catalog='+active.lab.id}>
        <ArrowLeft size={18}/>單元目錄</a>
      <span className="truncate flex-1">{active.lab.chapter}　{label}</span>
      <button disabled={!ready} className="flex min-h-[44px] items-center rounded-xl px-3 gap-2 bg-teal-700 text-white shrink-0"
        onClick={()=>{setSharing(true);setCopied(false);dialog.current?.showModal()}}><QrCode size={20}/>分享</button>
    </header>
    {failed && <p role="alert">無法自動切換實驗，請使用下方教具分頁。</p>}
    {!ready && !failed && <p role="status" className="py-3 text-center text-teal-800">正在開啟實驗…</p>}
    <iframe ref={frame} title={lab.title} allowFullScreen onLoad={load}
      className="w-full flex-1 min-h-0 border-0" src={'./labs/'+lab.folder+'/index.html'}/>
    <dialog ref={dialog} onClose={()=>setSharing(false)} className="m-auto rounded-2xl p-5 shadow-xl backdrop:bg-slate-900/50 w-[min(94vw,400px)]">
      <div className="flex items-center justify-between"><strong>{active.lab.chapter} · {label}</strong>
        <button aria-label="關閉" className="grid place-items-center h-11 w-11" onClick={()=>dialog.current?.close()}><X/></button></div>
      {sharing && <ShareCode link={link}/>}
      <input className="w-full border rounded-lg p-2 h-11" aria-label="實驗連結" value={link} readOnly onFocus={e=>e.target.select()}/>
      <button className="mt-3 w-full rounded-xl h-11 bg-teal-700 text-white font-bold" onClick={async()=>{
        try { await navigator.clipboard.writeText(link); setCopied(true) }
        catch { dialog.current?.querySelector('input')?.select() }
      }}>{copied?'已複製':'複製連結'}</button>
    </dialog>
  </main>
}

function ShareCode({link}:{link:string}) {
  try {
    const {size, modules} = generateQrMatrix(link)
    return <svg aria-label="實驗 QR Code" viewBox={[-4,-4,size+8,size+8].join(' ')} className="mx-auto w-full max-h-[52vh]" shapeRendering="crispEdges">
      {modules.map((row,y)=>row.map((dark,x)=>dark && <rect key={x} x={x} y={y} width="1" height="1"/>))}
    </svg>
  } catch { return <p>網址過長，請複製連結。</p> }
}
