import { parseChemicalFormula, verifyChemicalEquationBalance, OXYGEN_ACTIVITY_SERIES, predictOxygenRedox } from '../../engines/chemistryEngine'
import { physicalInvalid, physicalValue } from '../../types/simulation'

export const phenomena = [
  ['產氣', '加熱小蘇打粉', '生成的二氧化碳使澄清石灰水變混濁。'],
  ['放熱', '暖暖包', '鐵粉與空氣中的氧氣反應，溫度上升。'],
  ['變色', '蝶豆花汁', '藍色花汁遇酸偏紫紅，遇鹼偏綠。'],
  ['沉澱', '氯化鈣＋碳酸鈉', '兩種透明水溶液混合，生成白色碳酸鈣。'],
] as const

export interface Reaction {
  name: string
  left: readonly string[]
  right: readonly string[]
}
export const equations: readonly Reaction[] = [
  { name:'生成水', left:['H2','O2'], right:['H2O'] },
  { name:'甲烷燃燒', left:['CH4','O2'], right:['CO2','H2O'] },
  { name:'合成氨', left:['N2','H2'], right:['NH3'] },
  { name:'鎂燃燒', left:['Mg','O2'], right:['MgO'] },
  { name:'碳酸鈣與鹽酸', left:['CaCO3','HCl'], right:['CaCl2','H2O','CO2'] },
]

export function formulaBalls(formula: string): string[] {
  const parsed = parseChemicalFormula(formula)
  if (!parsed.ok) return []
  return Object.entries(parsed.data.atomCounts).flatMap(([symbol,n]) => Array<string>(n).fill(symbol))
}

export function checkEquation({left,right}: Reaction, coefficients: readonly number[]) {
  if (coefficients.length !== left.length + right.length ||
      coefficients.some(n => !Number.isInteger(n) || n < 1 || n > 6))
    return verifyChemicalEquationBalance({reactants:[],products:[]})
  const terms = [...left,...right].map((formula,i) => ({formula, coefficient:coefficients[i]}))
  return verifyChemicalEquationBalance({reactants:terms.slice(0,left.length), products:terms.slice(left.length)})
}

export const reactions = {
  gas: {name:'小蘇打粉＋稀鹽酸', left:['NaHCO3','HCl'], right:['NaCl','H2O','CO2']},
  solid: {name:'氯化鈣＋碳酸鈉', left:['CaCl2','Na2CO3'], right:['CaCO3','NaCl']},
} as const
export type ReactionId = keyof typeof reactions
const checks = {
  gas: checkEquation(reactions.gas,[1,1,1,1,1]),
  solid: checkEquation(reactions.solid,[1,1,1,2]),
}
export const elements = ['C','H','O','Na','Cl','Ca'] as const

// 固定配方按比例縮放，100 g 樣品可生成 2 g CO₂。忽略蒸發、溶氣與浮力。
export function massExperiment(id: ReactionId, closed: boolean, progress: number, initialG = 100) {
  if (!Number.isFinite(initialG) || initialG < 0) return physicalInvalid('質量須為非負有限值')
  if (!Number.isFinite(progress) || progress < 0 || progress > 1) return physicalInvalid('進度超出範圍')
  const result = checks[id]
  const generatedG = id === 'gas' ? initialG / 50 * progress : 0
  const readingG = closed ? initialG : initialG - generatedG
  // 以同一對讀數求差，避免兩條浮點計算路徑造成末位差異。
  const escapedG = initialG - readingG
  const atoms = elements.map(symbol => ({
    symbol, before:result.reactantAtoms[symbol] ?? 0, after:result.productAtoms[symbol] ?? 0,
  }))
  return physicalValue({initialG, readingG, generatedG, escapedG, atoms,
    conserved:result.isAtomConserved && atoms.every(a => a.before === a.after)})
}

export function metalCombustion(symbol:'Mg'|'Zn'|'Cu') {
  const metal = OXYGEN_ACTIVITY_SERIES.find(entry => entry.symbol === symbol)!
  return {...metal, balance:checkEquation({name:metal.nameZh,left:[symbol,'O2'],right:[metal.oxideFormula]},[2,1,2])}
}
export const oxygenTransfer = predictOxygenRedox
