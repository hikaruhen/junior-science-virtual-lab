import { describe,it,expect } from 'vitest'
import { massExperiment, checkEquation, equations, metalCombustion, oxygenTransfer, type ReactionId } from '../../src/modules/M07_ChemicalReactions/m07Engine'

function read(id:ReactionId, closed:boolean, p:number) {
  const state = massExperiment(id,closed,p)
  if (state.kind!=='value') throw Error(state.reason)
  return state.value
}

describe('M07 質量守恆',()=>{
  it.each([0,0.01,0.25,0.5,0.79,1])('產氣進度 %s',p=>{
    for (const closed of [true,false]) {
      const s = read('gas',closed,p)
      expect(s.generatedG).toBe(2*p)
      expect(100-s.readingG).toBe(s.escapedG)
      expect(s.escapedG).toBeCloseTo(closed?0:2*p,12)
      if (closed) expect(s.readingG).toBe(100)
      expect(s.conserved).toBe(true)
      expect(s.atoms.map(a=>a.after)).toEqual([1,2,3,1,1,0])
    }
  })
  it.each([true,false])('沉澱密閉狀態 %s',closed=>{
    for (const p of [0,0.3,1]) {
      const s = read('solid',closed,p)
      expect(s).toMatchObject({readingG:100,generatedG:0,escapedG:0,conserved:true})
      expect(s.atoms.map(a=>a.before)).toEqual([1,0,3,2,2,1])
    }
  })
  it('拒絕非法輸入',()=>{
    for(const n of [-1,NaN,Infinity]) expect(massExperiment('solid',true,0,n).kind).toBe('invalid')
    for(const n of [-0.01,1.01,NaN,Infinity]) expect(massExperiment('gas',false,n).kind).toBe('invalid')
  })
})
describe('M07 係數',()=>{
  const solutions = [[2,1,2],[1,2,1,2],[1,3,2],[2,1,2],[1,2,1,1,1]]
  equations.forEach((q,i)=>it(q.name,()=>{
    const c = solutions[i]
    const r = checkEquation(q,c)
    expect(r.isBalanced && r.isSimplestRatio).toBe(true)
    expect(r.reactantAtoms).toEqual(r.productAtoms)
    expect(r.reactantTotalMassGPerMol).toBeGreaterThan(0)
    expect(r.productTotalMassGPerMol).toBeCloseTo(r.reactantTotalMassGPerMol!)
    expect(checkEquation(q,c.map(()=>1)).isBalanced).toBe(false)
    expect(checkEquation(q,c.map(n=>n*2))).toMatchObject({isBalanced:true,isSimplestRatio:false})
    expect(checkEquation(q,c.map(()=>7)).balanceState.kind).toBe('invalid')
  }))
  it('氧化與得氧能力',()=>{
    for(const s of ['Mg','Zn','Cu'] as const) expect(metalCombustion(s).balance.isBalanced).toBe(true)
    expect(oxygenTransfer('Mg','C').willReact).toBe(true)
    expect(oxygenTransfer('C','Cu').willReact).toBe(true)
  })
})
