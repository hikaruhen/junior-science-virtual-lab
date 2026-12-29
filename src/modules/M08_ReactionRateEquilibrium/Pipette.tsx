import { useEffect, useRef, useState } from 'react'

// Anchor coordinates refer to the tip, in the parent SVG viewBox.
export function Pipette({id,x,y,targetX,targetY,color,label,dispense,disabled=false,long=false}:{
  id:string;x:number;y:number;targetX:number;targetY:number;color:string;label:string
  dispense:()=>void;disabled?:boolean;long?:boolean
}){
  const [tip,setTip]=useState({x,y})
  const [phase,setPhase]=useState<'idle'|'drag'|'pour'>('idle')
  const handle=useRef<SVGGElement>(null)
  useEffect(()=>{
    const el=handle.current
    if(!el||disabled)return
    // Keep a fast drag from starting an inertial gesture that eats the next tap.
    const drag=(event:TouchEvent)=>{
      if(event.cancelable&&event.touches.length===1)event.preventDefault()
    }
    el.addEventListener('touchmove',drag,{passive:false})
    return ()=>el.removeEventListener('touchmove',drag)
  },[disabled])
  const origin=useRef({x:0,y:0})
  const action=useRef(dispense)
  action.current=dispense
  const height=long?115:68
  useEffect(()=>{
    if(phase!=='pour')return
    const timer=window.setTimeout(()=>{
      action.current()
      setTip({x,y})
      setPhase('idle')
    },680)
    return ()=>window.clearTimeout(timer)
  },[phase,x,y])
  function point(e:React.PointerEvent<SVGGElement>){
    return new DOMPoint(e.clientX,e.clientY).matrixTransform(e.currentTarget.ownerSVGElement!.getScreenCTM()!.inverse())
  }
  function release(pour:boolean){
    setTip(pour?{x:targetX,y:targetY}:{x,y})
    setPhase(pour?'pour':'idle')
  }
  return <>
    {phase==='drag'&&<circle cx={targetX} cy={targetY} r="26" stroke="#08786d" strokeDasharray="5 3" fill="#14b8a630"/>}
    <g ref={handle} data-testid={id} aria-label={label} style={{touchAction:'none',cursor:disabled?'default':phase==='drag'?'grabbing':'grab',
      transform:`translate(${tip.x}px,${tip.y}px)`,transition:phase==='drag'?'none':'transform .32s ease-in-out'}}
      onPointerDown={e=>{
        if(disabled||phase!=='idle'||!e.isPrimary)return
        e.currentTarget.setPointerCapture(e.pointerId)
        origin.current=point(e)
        setPhase('drag')
      }}
      onPointerMove={e=>{
        if(phase!=='drag'||!e.isPrimary)return
        const p=point(e)
        setTip({x:x+p.x-origin.current.x,y:y+p.y-origin.current.y})
      }}
      onPointerCancel={()=>release(false)}
      onPointerUp={e=>{
        if(phase!=='drag'||!e.isPrimary)return
        const p=point(e),dx=p.x-origin.current.x,dy=p.y-origin.current.y
        release(Math.hypot(dx,dy)<7||Math.hypot(x+dx-targetX,y+dy-targetY)<42)
      }}>
      <rect x="-26" y={-height-5} width="52" height={height+10} fill="transparent"/>
      <path d={`M-5 ${20-height}V-15L0 0L5 -15V${20-height}Z`} stroke="#476a82" fill={disabled?'#f1f5f9':'#a8def4'}/>
      {long&&<ellipse cy="-52" rx="12" ry="24" fill={disabled?'white':'#b3dffa'} stroke="#335767"/>}
      <rect x="-19" y={-height} width="38" height="28" rx="12" fill={color}/>
      <text y={19-height} textAnchor="middle" fill="white" fontSize="14">{label}</text>
      {phase==='pour'&&<circle r="4" fill="#289ece" opacity="0" ref={node=>{
        if(node)node.animate([{transform:'translateY(0)',opacity:1},{transform:`translateY(${long?72:28}px)`,opacity:.2}],{delay:325,duration:330})
      }}/>}
    </g>
  </>
}
