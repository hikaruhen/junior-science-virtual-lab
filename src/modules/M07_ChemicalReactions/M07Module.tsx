import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { SimulationMode } from '../../types/simulation'
import { equations } from './m07Engine'
import { SubExpMassConservation, type MassProps } from './SubExpMassConservation'
import { SubExpEquationBalance } from './SubExpEquationBalance'
import {
  SubExpRedoxActivity,
  type SubExpRedoxObservation,
} from './SubExpRedoxActivity'

const tabs = {
  sub1_mass:'反應現象與質量守恆',
  sub2_balance:'方程式係數平衡',
  sub3_redox:'金屬氧化與還原',
}
export type M07SubExperimentId = keyof typeof tabs
export interface M07ModuleProps extends Pick<MassProps,'playIntent'|'onRecordDataPoint'> {
  initialSubExperiment?: M07SubExperimentId
  activeSubExperiment?: M07SubExperimentId
  onSubExperimentChange?: (id:M07SubExperimentId)=>void
  resetCounter?: number
  mode?: SimulationMode
  subExp3Slot?: ReactNode
  onBalancedEquationsChange?: (balancedNames: string[]) => void
  onRedoxObservationChange?: (obs: SubExpRedoxObservation) => void
}

export function M07Module(props:M07ModuleProps) {
  const [local,setLocal] = useState<M07SubExperimentId>(props.initialSubExperiment ?? 'sub1_mass')
  const current = props.activeSubExperiment ?? local
  const mission = props.mode==='mission'
  const sub2Ref = useRef<HTMLDivElement>(null)
  const lastBalancedKeyRef = useRef<string>('')
  const onBalancedRef = useRef(props.onBalancedEquationsChange)
  onBalancedRef.current = props.onBalancedEquationsChange

  useEffect(() => {
    const container = sub2Ref.current
    if (!container) return

    const syncBalanced = () => {
      const firstRow = container.querySelector('.m7row')
      if (!firstRow) return
      const buttons = Array.from(firstRow.querySelectorAll('button'))
      const balanced = equations
        .filter((_, idx) => buttons[idx]?.textContent?.includes('✓'))
        .map((eq) => eq.name)
      const key = balanced.join('|')
      if (key !== lastBalancedKeyRef.current) {
        lastBalancedKeyRef.current = key
        onBalancedRef.current?.(balanced)
      }
    }

    syncBalanced()
    const observer = new MutationObserver(syncBalanced)
    observer.observe(container, {
      childList: true,
      subtree: true,
      characterData: true,
    })
    return () => observer.disconnect()
  }, [props.resetCounter])

  return <section className="m7lab flex flex-1 min-h-0 flex-col overflow-hidden border border-slate-300 shadow-sm" data-testid="macro-canvas-stage" data-canvas-theme="light">
    <style>{`
      .m7lab{background:#f0f7fa;color:#142f46;padding:8px;border-radius:16px;font:15px/1.45 system-ui,sans-serif;font-variant-numeric:tabular-nums}
      .m7lab .m7row{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
      .m7lab nav{margin-bottom:6px;flex-shrink:0}
      .m7lab .m7grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(340px,100%),1fr));gap:8px}
      .m7lab .m7box{background:white;border:1px solid #bfd2df;padding:10px;border-radius:14px;min-width:0}
      .m7lab h3,.m7lab h4{color:#07576a;margin:2px 0 6px;font-weight:750;font-size:16px}
      .m7lab h3{font-size:24px;margin:8px 0}
      .m7lab button{font:inherit;font-weight:650;min-width:44px;min-height:44px;background:white;color:#163e59;border:1px solid #819fb6;border-radius:10px;padding:6px 11px;cursor:pointer;touch-action:manipulation}
      .m7lab button:hover:enabled{border-color:#075985;box-shadow:0 0 0 2px #7dd3fc}
      .m7lab button[aria-pressed=true]{background:#075e71;color:white;border-color:#075e71}
      .m7lab button:disabled{opacity:.5;cursor:default}
      .m7lab nav button{flex:1 1 180px}
    `}</style>
    <nav className="m7row" aria-label="化學實驗">
      {(Object.keys(tabs) as M07SubExperimentId[]).map(key=>
        <button key={key} type="button" data-testid={`m07-subtab-${key}`} aria-pressed={current===key} onClick={()=>{setLocal(key);props.onSubExperimentChange?.(key)}}>{tabs[key]}</button>)}
    </nav>
    <div key={props.resetCounter ?? 0} className="flex flex-1 min-h-0 flex-col overflow-hidden">
      <div className={current==='sub1_mass' ? 'flex flex-1 min-h-0 flex-col overflow-hidden' : 'hidden'}><SubExpMassConservation active={current==='sub1_mass'} mission={mission} playIntent={props.playIntent} onRecordDataPoint={props.onRecordDataPoint}/></div>
      <div className={current==='sub2_balance' ? 'flex flex-1 min-h-0 flex-col overflow-hidden' : 'hidden'} ref={sub2Ref}><SubExpEquationBalance mission={mission}/></div>
      <div className={current==='sub3_redox' ? 'flex flex-1 min-h-0 flex-col overflow-hidden' : 'hidden'}>
        {props.subExp3Slot ?? (
          <SubExpRedoxActivity
            resetCounter={props.resetCounter}
            onRecordDataPoint={props.onRecordDataPoint}
            onObservationChange={props.onRedoxObservationChange}
          />
        )}
      </div>
    </div>
  </section>
}
