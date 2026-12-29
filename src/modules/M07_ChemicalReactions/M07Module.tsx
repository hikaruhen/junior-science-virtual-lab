import { useState, type ReactNode } from 'react';
import type { SimulationMode } from '../../types/simulation';
import { Scale, FlaskConical, Flame } from 'lucide-react';
import { SubExpMassConservation, type MassProps } from './SubExpMassConservation';
import { SubExpEquationBalance } from './SubExpEquationBalance';
import { SubExpRedoxActivity, type SubExpRedoxObservation } from './SubExpRedoxActivity';

const tabs = {
  sub1_mass: '質量守恆',
  sub2_balance: '方程式平衡',
  sub3_redox: '氧化與還原',
};
export type M07SubExperimentId = keyof typeof tabs;
export interface M07ModuleProps extends Pick<MassProps, 'playIntent' | 'onRecordDataPoint' | 'onSetPlaying'> {
  initialSubExperiment?: M07SubExperimentId;
  activeSubExperiment?: M07SubExperimentId;
  onSubExperimentChange?: (id: M07SubExperimentId) => void;
  resetCounter?: number;
  mode?: SimulationMode;
  subExp3Slot?: ReactNode;
  onBalancedEquationsChange?: (balancedNames: string[]) => void;
  onRedoxObservationChange?: (obs: SubExpRedoxObservation) => void;
}

export function M07Module(props: M07ModuleProps) {
  const [local, setLocal] = useState<M07SubExperimentId>(props.initialSubExperiment ?? 'sub1_mass');
  const current = props.activeSubExperiment ?? local;
  const mission = props.mode === 'mission';
  const icons = { sub1_mass: FlaskConical, sub2_balance: Scale, sub3_redox: Flame };
  return (
    <section
      className="m7lab flex flex-1 min-h-0 flex-col overflow-hidden border border-slate-300 shadow-sm"
      data-testid="macro-canvas-stage"
      data-canvas-theme="light"
    >
      <style>{`
      .m7lab{background:#f5f9fb;color:#142f46;padding:8px;border-radius:16px;font:15px/1.45 system-ui,sans-serif;font-variant-numeric:tabular-nums}
      .m7lab .m7row{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
      .m7lab nav{margin-bottom:6px;flex-shrink:0}
      .m7lab .m7grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(340px,100%),1fr));gap:8px}
      .m7lab .m7box{background:white;border:1px solid #bfd2df;padding:10px;border-radius:14px;min-width:0}
      .m7lab h3,.m7lab h4{color:#07576a;margin:2px 0 6px;font-weight:750;font-size:16px}
      .m7lab h3{font-size:24px;margin:8px 0}
      .m7lab button{font:inherit;font-weight:650;min-width:44px;min-height:44px;background:white;color:#163e59;border:1px solid #c5d4de;border-radius:10px;padding:6px 11px;cursor:pointer;touch-action:manipulation}
      .m7lab button:hover:enabled{border-color:#075985;box-shadow:0 0 0 2px #7dd3fc}
      .m7lab button[aria-pressed=true]{background:#0f766e;color:white;border-color:#075e71}
      .m7lab button:disabled{opacity:.5;cursor:default}
      .m7lab nav button{flex:1 1 0;display:flex;align-items:center;justify-content:center;gap:7px;white-space:nowrap}
      @media(max-width:560px){.m7lab nav button{padding:4px;font-size:14px}.m7lab nav svg{display:none}}
    `}</style>
      <nav className="m7row" aria-label="化學實驗">
        {(Object.keys(tabs) as M07SubExperimentId[]).map((key) => {
          const Icon = icons[key];
          return (
            <button
              key={key}
              type="button"
              data-testid={`m07-subtab-${key}`}
              aria-pressed={current === key}
              onClick={() => {
                setLocal(key);
                props.onSubExperimentChange?.(key);
              }}
            >
              <Icon size={18} aria-hidden="true" />
              {tabs[key]}
            </button>
          );
        })}
      </nav>
      <div key={props.resetCounter ?? 0} className="flex flex-1 min-h-0 flex-col overflow-hidden">
        <div className={current === 'sub1_mass' ? 'flex flex-1 min-h-0 flex-col overflow-hidden' : 'hidden'}>
          <SubExpMassConservation
            active={current === 'sub1_mass'}
            mission={mission}
            playIntent={props.playIntent}
            onSetPlaying={props.onSetPlaying}
            onRecordDataPoint={props.onRecordDataPoint}
          />
        </div>
        <div
          className={current === 'sub2_balance' ? 'flex flex-1 min-h-0 flex-col overflow-hidden' : 'hidden'}
        >
          <SubExpEquationBalance
            mission={mission}
            onBalancedEquationsChange={props.onBalancedEquationsChange}
          />
        </div>
        <div className={current === 'sub3_redox' ? 'flex flex-1 min-h-0 flex-col overflow-hidden' : 'hidden'}>
          {props.subExp3Slot ?? (
            <SubExpRedoxActivity
              active={current === 'sub3_redox'}
              resetCounter={props.resetCounter}
              onRecordDataPoint={props.onRecordDataPoint}
              onObservationChange={props.onRedoxObservationChange}
            />
          )}
        </div>
      </div>
    </section>
  );
}
