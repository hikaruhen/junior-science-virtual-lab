/**
 * 化學運算引擎（零 React / DOM 依賴）
 * 涵蓋：前 20 號元素週期表資料與 2-8-8-2 電子層排布、原子序／質量數／淨電荷／同位素判定、
 * 化學式解析與反應式原子守恆平衡驗證器、常見金屬對氧活性排序、酸鹼 pH 與指示劑色澤對照。
 */
import {
  physicalInvalid,
  physicalUnmodeled,
  physicalValue,
  type PhysicalState,
} from '../types/simulation';

const EPSILON = 1e-9;

// ==================== 1. 前 20 號元素週期表與 2-8-8-2 電子層 ====================

export type ElementCategory =
  | 'alkali_metal'
  | 'alkaline_earth'
  | 'metal'
  | 'metalloid'
  | 'nonmetal'
  | 'halogen'
  | 'noble_gas';

export type Metallicity = 'metal' | 'metalloid' | 'nonmetal';

export interface ElementRecord {
  atomicNumber: number;
  symbol: string;
  nameZh: string;
  nameEn: string;
  standardAtomicMass: number;
  defaultMassNumber: number;
  period: 1 | 2 | 3 | 4;
  group: number;
  groupLabel: string;
  category: ElementCategory;
  metallicity: Metallicity;
  electronShells: readonly number[];
  valenceElectrons: number;
}

export const SHELL_CAPACITIES_2882 = [2, 8, 8, 2] as const;

export const ELEMENTS_FIRST_20: readonly ElementRecord[] = [
  { atomicNumber: 1, symbol: 'H', nameZh: '氫', nameEn: 'Hydrogen', standardAtomicMass: 1.008, defaultMassNumber: 1, period: 1, group: 1, groupLabel: 'IA', category: 'nonmetal', metallicity: 'nonmetal', electronShells: [1], valenceElectrons: 1 },
  { atomicNumber: 2, symbol: 'He', nameZh: '氦', nameEn: 'Helium', standardAtomicMass: 4.003, defaultMassNumber: 4, period: 1, group: 18, groupLabel: 'VIIIA', category: 'noble_gas', metallicity: 'nonmetal', electronShells: [2], valenceElectrons: 2 },
  { atomicNumber: 3, symbol: 'Li', nameZh: '鋰', nameEn: 'Lithium', standardAtomicMass: 6.94, defaultMassNumber: 7, period: 2, group: 1, groupLabel: 'IA', category: 'alkali_metal', metallicity: 'metal', electronShells: [2, 1], valenceElectrons: 1 },
  { atomicNumber: 4, symbol: 'Be', nameZh: '鈹', nameEn: 'Beryllium', standardAtomicMass: 9.012, defaultMassNumber: 9, period: 2, group: 2, groupLabel: 'IIA', category: 'alkaline_earth', metallicity: 'metal', electronShells: [2, 2], valenceElectrons: 2 },
  { atomicNumber: 5, symbol: 'B', nameZh: '硼', nameEn: 'Boron', standardAtomicMass: 10.81, defaultMassNumber: 11, period: 2, group: 13, groupLabel: 'IIIA', category: 'metalloid', metallicity: 'metalloid', electronShells: [2, 3], valenceElectrons: 3 },
  { atomicNumber: 6, symbol: 'C', nameZh: '碳', nameEn: 'Carbon', standardAtomicMass: 12.011, defaultMassNumber: 12, period: 2, group: 14, groupLabel: 'IVA', category: 'nonmetal', metallicity: 'nonmetal', electronShells: [2, 4], valenceElectrons: 4 },
  { atomicNumber: 7, symbol: 'N', nameZh: '氮', nameEn: 'Nitrogen', standardAtomicMass: 14.007, defaultMassNumber: 14, period: 2, group: 15, groupLabel: 'VA', category: 'nonmetal', metallicity: 'nonmetal', electronShells: [2, 5], valenceElectrons: 5 },
  { atomicNumber: 8, symbol: 'O', nameZh: '氧', nameEn: 'Oxygen', standardAtomicMass: 15.999, defaultMassNumber: 16, period: 2, group: 16, groupLabel: 'VIA', category: 'nonmetal', metallicity: 'nonmetal', electronShells: [2, 6], valenceElectrons: 6 },
  { atomicNumber: 9, symbol: 'F', nameZh: '氟', nameEn: 'Fluorine', standardAtomicMass: 18.998, defaultMassNumber: 19, period: 2, group: 17, groupLabel: 'VIIA', category: 'halogen', metallicity: 'nonmetal', electronShells: [2, 7], valenceElectrons: 7 },
  { atomicNumber: 10, symbol: 'Ne', nameZh: '氖', nameEn: 'Neon', standardAtomicMass: 20.18, defaultMassNumber: 20, period: 2, group: 18, groupLabel: 'VIIIA', category: 'noble_gas', metallicity: 'nonmetal', electronShells: [2, 8], valenceElectrons: 8 },
  { atomicNumber: 11, symbol: 'Na', nameZh: '鈉', nameEn: 'Sodium', standardAtomicMass: 22.99, defaultMassNumber: 23, period: 3, group: 1, groupLabel: 'IA', category: 'alkali_metal', metallicity: 'metal', electronShells: [2, 8, 1], valenceElectrons: 1 },
  { atomicNumber: 12, symbol: 'Mg', nameZh: '鎂', nameEn: 'Magnesium', standardAtomicMass: 24.305, defaultMassNumber: 24, period: 3, group: 2, groupLabel: 'IIA', category: 'alkaline_earth', metallicity: 'metal', electronShells: [2, 8, 2], valenceElectrons: 2 },
  { atomicNumber: 13, symbol: 'Al', nameZh: '鋁', nameEn: 'Aluminum', standardAtomicMass: 26.982, defaultMassNumber: 27, period: 3, group: 13, groupLabel: 'IIIA', category: 'metal', metallicity: 'metal', electronShells: [2, 8, 3], valenceElectrons: 3 },
  { atomicNumber: 14, symbol: 'Si', nameZh: '矽', nameEn: 'Silicon', standardAtomicMass: 28.085, defaultMassNumber: 28, period: 3, group: 14, groupLabel: 'IVA', category: 'metalloid', metallicity: 'metalloid', electronShells: [2, 8, 4], valenceElectrons: 4 },
  { atomicNumber: 15, symbol: 'P', nameZh: '磷', nameEn: 'Phosphorus', standardAtomicMass: 30.974, defaultMassNumber: 31, period: 3, group: 15, groupLabel: 'VA', category: 'nonmetal', metallicity: 'nonmetal', electronShells: [2, 8, 5], valenceElectrons: 5 },
  { atomicNumber: 16, symbol: 'S', nameZh: '硫', nameEn: 'Sulfur', standardAtomicMass: 32.06, defaultMassNumber: 32, period: 3, group: 16, groupLabel: 'VIA', category: 'nonmetal', metallicity: 'nonmetal', electronShells: [2, 8, 6], valenceElectrons: 6 },
  { atomicNumber: 17, symbol: 'Cl', nameZh: '氯', nameEn: 'Chlorine', standardAtomicMass: 35.45, defaultMassNumber: 35, period: 3, group: 17, groupLabel: 'VIIA', category: 'halogen', metallicity: 'nonmetal', electronShells: [2, 8, 7], valenceElectrons: 7 },
  { atomicNumber: 18, symbol: 'Ar', nameZh: '氬', nameEn: 'Argon', standardAtomicMass: 39.948, defaultMassNumber: 40, period: 3, group: 18, groupLabel: 'VIIIA', category: 'noble_gas', metallicity: 'nonmetal', electronShells: [2, 8, 8], valenceElectrons: 8 },
  { atomicNumber: 19, symbol: 'K', nameZh: '鉀', nameEn: 'Potassium', standardAtomicMass: 39.098, defaultMassNumber: 39, period: 4, group: 1, groupLabel: 'IA', category: 'alkali_metal', metallicity: 'metal', electronShells: [2, 8, 8, 1], valenceElectrons: 1 },
  { atomicNumber: 20, symbol: 'Ca', nameZh: '鈣', nameEn: 'Calcium', standardAtomicMass: 40.078, defaultMassNumber: 40, period: 4, group: 2, groupLabel: 'IIA', category: 'alkaline_earth', metallicity: 'metal', electronShells: [2, 8, 8, 2], valenceElectrons: 2 },
] as const;

/** 常見反應式用額外元素標準原子量（原子序 > 20） */
const EXTRA_ATOMIC_MASSES: Readonly<Record<string, number>> = {
  Cr: 51.996,
  Mn: 54.938,
  Fe: 55.845,
  Cu: 63.546,
  Zn: 65.38,
  Br: 79.904,
  Ag: 107.868,
  Sn: 118.71,
  I: 126.904,
  Ba: 137.327,
  Pt: 195.084,
  Au: 196.967,
  Hg: 200.592,
  Pb: 207.2,
};

const ATOMIC_MASS_MAP: Readonly<Record<string, number>> = (() => {
  const map: Record<string, number> = { ...EXTRA_ATOMIC_MASSES };
  for (const el of ELEMENTS_FIRST_20) {
    map[el.symbol] = el.standardAtomicMass;
  }
  return map;
})();

export function getElementByAtomicNumber(z: number): ElementRecord | null {
  if (!Number.isInteger(z) || z < 1 || z > 20) {
    return null;
  }
  return ELEMENTS_FIRST_20[z - 1];
}

export function getElementBySymbol(symbol: string): ElementRecord | null {
  return ELEMENTS_FIRST_20.find((el) => el.symbol === symbol) ?? null;
}

export interface ElectronDistributionResult {
  electronCount: number;
  shells: number[];
  paddedShells: [number, number, number, number];
  valenceElectrons: number;
  isNobleGasConfiguration: boolean;
  state: PhysicalState<number[]>;
}

/**
 * 依 2-8-8-2 規則分配電子層（適用於電子數 0–20）
 */
export function distributeElectrons2882(electronCount: number): ElectronDistributionResult {
  if (!Number.isInteger(electronCount) || electronCount < 0) {
    return {
      electronCount,
      shells: [],
      paddedShells: [0, 0, 0, 0],
      valenceElectrons: 0,
      isNobleGasConfiguration: false,
      state: physicalInvalid('電子數須為大於或等於 0 的整數'),
    };
  }
  if (electronCount > 20) {
    return {
      electronCount,
      shells: [],
      paddedShells: [0, 0, 0, 0],
      valenceElectrons: 0,
      isNobleGasConfiguration: false,
      state: physicalUnmodeled('超出 2-8-8-2 前 20 號元素電子層模型上限'),
    };
  }

  let remaining = electronCount;
  const padded: [number, number, number, number] = [0, 0, 0, 0];
  const shells: number[] = [];

  for (let i = 0; i < SHELL_CAPACITIES_2882.length; i++) {
    if (remaining <= 0) break;
    const fill = Math.min(remaining, SHELL_CAPACITIES_2882[i]);
    padded[i] = fill;
    shells.push(fill);
    remaining -= fill;
  }

  const valenceElectrons = shells.length > 0 ? shells[shells.length - 1] : 0;
  const isNobleGasConfiguration =
    electronCount === 2 || electronCount === 10 || electronCount === 18;

  return {
    electronCount,
    shells,
    paddedShells: padded,
    valenceElectrons,
    isNobleGasConfiguration,
    state: physicalValue(shells),
  };
}

// ==================== 2. 原子結構、質量數、淨電荷與同位素判定 ====================

export interface AtomComposition {
  protons: number;
  neutrons: number;
  electrons: number;
}

export interface AtomAnalysisResult {
  element: ElementRecord | null;
  atomicNumber: number | null;
  massNumber: number | null;
  netCharge: number | null;
  chargeKind: 'neutral' | 'cation' | 'anion' | null;
  ionNotation: string | null;
  electronDistribution: ElectronDistributionResult | null;
  isStableOctet: boolean;
  state: PhysicalState<number>;
}

function formatIonChargeSuffix(netCharge: number): string {
  if (netCharge === 0) return '';
  const absCharge = Math.abs(netCharge);
  const sign = netCharge > 0 ? '+' : '-';
  return absCharge === 1 ? sign : `${absCharge}${sign}`;
}

/**
 * 分析原子／離子之原子序、質量數、淨電荷與 2-8-8-2 電子組態
 */
export function analyzeAtom(comp: AtomComposition): AtomAnalysisResult {
  const { protons, neutrons, electrons } = comp;
  const fail = (state: PhysicalState<number>): AtomAnalysisResult => ({
    element: null,
    atomicNumber: null,
    massNumber: null,
    netCharge: null,
    chargeKind: null,
    ionNotation: null,
    electronDistribution: null,
    isStableOctet: false,
    state,
  });

  if (
    !Number.isInteger(protons) ||
    !Number.isInteger(neutrons) ||
    !Number.isInteger(electrons) ||
    protons < 0 ||
    neutrons < 0 ||
    electrons < 0
  ) {
    return fail(physicalInvalid('質子、中子與電子數皆須為非負整數'));
  }

  if (protons === 0) {
    return fail(physicalInvalid('原子核至少須含有 1 個質子'));
  }

  if (protons > 20) {
    return fail(physicalUnmodeled('目前週期表結構模型僅支援原子序 1–20 元素'));
  }

  const element = getElementByAtomicNumber(protons)!;
  const massNumber = protons + neutrons;
  const netCharge = protons - electrons;
  const chargeKind = netCharge === 0 ? 'neutral' : netCharge > 0 ? 'cation' : 'anion';
  const ionNotation = `${element.symbol}${formatIonChargeSuffix(netCharge)}`;
  const electronDistribution = distributeElectrons2882(electrons);

  return {
    element,
    atomicNumber: protons,
    massNumber,
    netCharge,
    chargeKind,
    ionNotation,
    electronDistribution,
    isStableOctet: electronDistribution.isNobleGasConfiguration,
    state: physicalValue(protons),
  };
}

export interface IsotopeComparisonResult {
  areIsotopes: boolean;
  isSameElement: boolean;
  isSameNuclide: boolean;
  isIsobar: boolean;
  reasonZh: string;
  state: PhysicalState<boolean>;
}

/**
 * 判定兩組原子是否互為同位素（質子數相同、中子數／質量數不同）
 */
export function compareIsotopes(
  atomA: AtomComposition,
  atomB: AtomComposition,
): IsotopeComparisonResult {
  const validAtom = (a: AtomComposition) =>
    Number.isInteger(a.protons) &&
    Number.isInteger(a.neutrons) &&
    Number.isInteger(a.electrons) &&
    a.protons >= 1 &&
    a.neutrons >= 0 &&
    a.electrons >= 0;

  if (!validAtom(atomA) || !validAtom(atomB)) {
    return {
      areIsotopes: false,
      isSameElement: false,
      isSameNuclide: false,
      isIsobar: false,
      reasonZh: '原子粒子數無效',
      state: physicalInvalid('質子數須為正整數且中子／電子數須為非負整數'),
    };
  }

  const isSameElement = atomA.protons === atomB.protons;
  const isSameNuclide = isSameElement && atomA.neutrons === atomB.neutrons;
  const areIsotopes = isSameElement && atomA.neutrons !== atomB.neutrons;
  const massA = atomA.protons + atomA.neutrons;
  const massB = atomB.protons + atomB.neutrons;
  const isIsobar = !isSameElement && massA === massB;

  let reasonZh: string;
  if (areIsotopes) {
    reasonZh = '兩者質子數相同屬於同一元素，但中子數與質量數不同，互為同位素';
  } else if (isSameNuclide) {
    reasonZh = '兩者質子數與中子數皆相同，為同一核種（非不同同位素）';
  } else if (isIsobar) {
    reasonZh = '兩者質量數相同但質子數不同，屬於不同元素（同量素）';
  } else {
    reasonZh = '兩者質子數不同，屬於不同元素';
  }

  return {
    areIsotopes,
    isSameElement,
    isSameNuclide,
    isIsobar,
    reasonZh,
    state: physicalValue(areIsotopes),
  };
}

// ==================== 3. 化學式解析與化學反應式原子守恆平衡驗證器 ====================

export interface ParsedFormula {
  formula: string;
  atomCounts: Record<string, number>;
  charge: number;
  molarMassGPerMol: number | null;
}

/**
 * 解析化學式（支援括號與多層次下標，如 Ca(OH)2、Al2(SO4)3、H2O、SO4^2-、H+）
 */
export function parseChemicalFormula(
  rawFormula: string,
): { ok: true; data: ParsedFormula } | { ok: false; error: string } {
  const trimmed = rawFormula.trim();
  if (!trimmed) {
    return { ok: false, error: '化學式不可為空' };
  }

  // 分離可選尾部離子電荷（如 ^2-、^2+、^-、^+ 或單尾 +/-）
  let body = trimmed;
  let charge = 0;
  const caretMatch = trimmed.match(/^(.*)\^(\d*)([+-])$/);
  if (caretMatch) {
    body = caretMatch[1];
    const mag = caretMatch[2] ? Number(caretMatch[2]) : 1;
    charge = caretMatch[3] === '+' ? mag : -mag;
  } else if (/[+-]$/.test(trimmed) && !trimmed.includes('^')) {
    body = trimmed.slice(0, -1);
    charge = trimmed.endsWith('+') ? 1 : -1;
  }

  if (!body) {
    return { ok: false, error: '化學式缺乏元素符號' };
  }

  const stack: Array<Record<string, number>> = [{}];
  let i = 0;

  const readNumber = (): number => {
    const start = i;
    while (i < body.length && body[i] >= '0' && body[i] <= '9') {
      i++;
    }
    return start === i ? 1 : Number(body.slice(start, i));
  };

  while (i < body.length) {
    const ch = body[i];
    if (ch === '(') {
      stack.push({});
      i++;
    } else if (ch === ')') {
      if (stack.length <= 1) {
        return { ok: false, error: `化學式括號未對齊: ${rawFormula}` };
      }
      i++;
      const startNum = i;
      const mult = readNumber();
      if (startNum !== i && mult <= 0) {
        return { ok: false, error: `化學式下標須為正整數: ${rawFormula}` };
      }
      const group = stack.pop()!;
      const top = stack[stack.length - 1];
      for (const [el, count] of Object.entries(group)) {
        top[el] = (top[el] ?? 0) + count * mult;
      }
    } else if (ch >= 'A' && ch <= 'Z') {
      const start = i;
      i++;
      while (i < body.length && body[i] >= 'a' && body[i] <= 'z') {
        i++;
      }
      const symbol = body.slice(start, i);
      if (!(symbol in ATOMIC_MASS_MAP)) {
        return { ok: false, error: `未知或未收錄的元素符號: ${symbol}` };
      }
      const startNum = i;
      const count = readNumber();
      if (startNum !== i && count <= 0) {
        return { ok: false, error: `元素下標須為正整數: ${rawFormula}` };
      }
      const top = stack[stack.length - 1];
      top[symbol] = (top[symbol] ?? 0) + count;
    } else {
      return { ok: false, error: `化學式含無效字元 '${ch}': ${rawFormula}` };
    }
  }

  if (stack.length !== 1) {
    return { ok: false, error: `化學式括號未閉合: ${rawFormula}` };
  }

  const atomCounts = stack[0];
  if (Object.keys(atomCounts).length === 0) {
    return { ok: false, error: `化學式無有效原子: ${rawFormula}` };
  }

  let molarMass = 0;
  for (const [symbol, count] of Object.entries(atomCounts)) {
    const mass = ATOMIC_MASS_MAP[symbol];
    if (mass === undefined) {
      return { ok: false, error: `缺少元素原子量: ${symbol}` };
    }
    molarMass += mass * count;
  }

  return {
    ok: true,
    data: {
      formula: trimmed,
      atomCounts,
      charge,
      molarMassGPerMol: molarMass,
    },
  };
}

export interface EquationTerm {
  formula: string;
  coefficient: number;
}

export interface ElementBalanceDiff {
  reactantCount: number;
  productCount: number;
  difference: number;
  isEqual: boolean;
}

export interface EquationBalanceResult {
  reactantAtoms: Record<string, number>;
  productAtoms: Record<string, number>;
  reactantCharge: number;
  productCharge: number;
  elementChecks: Record<string, ElementBalanceDiff>;
  isAtomConserved: boolean;
  isChargeConserved: boolean;
  isBalanced: boolean;
  isSimplestRatio: boolean;
  reactantTotalMassGPerMol: number | null;
  productTotalMassGPerMol: number | null;
  isMassConserved: boolean;
  balanceState: PhysicalState<boolean>;
}

function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x;
}

/**
 * 驗證化學反應式是否滿足原子不滅（種類與數目相等）、電荷守恆與總質量守恆
 */
export function verifyChemicalEquationBalance(input: {
  reactants: readonly EquationTerm[];
  products: readonly EquationTerm[];
}): EquationBalanceResult {
  const { reactants, products } = input;
  const invalid = (reason: string): EquationBalanceResult => ({
    reactantAtoms: {},
    productAtoms: {},
    reactantCharge: 0,
    productCharge: 0,
    elementChecks: {},
    isAtomConserved: false,
    isChargeConserved: false,
    isBalanced: false,
    isSimplestRatio: false,
    reactantTotalMassGPerMol: null,
    productTotalMassGPerMol: null,
    isMassConserved: false,
    balanceState: physicalInvalid(reason),
  });

  if (reactants.length === 0 || products.length === 0) {
    return invalid('反應物與生成物皆不可為空');
  }

  const accumulateSide = (
    terms: readonly EquationTerm[],
  ):
    | {
        ok: true;
        atoms: Record<string, number>;
        charge: number;
        totalMass: number;
        coeffs: number[];
      }
    | { ok: false; error: string } => {
    const atoms: Record<string, number> = {};
    let charge = 0;
    let totalMass = 0;
    const coeffs: number[] = [];

    for (const term of terms) {
      if (!Number.isInteger(term.coefficient) || term.coefficient <= 0) {
        return { ok: false, error: '反應式係數必須為正整數' };
      }
      const parsed = parseChemicalFormula(term.formula);
      if (!parsed.ok) {
        return { ok: false, error: parsed.error };
      }
      coeffs.push(term.coefficient);
      charge += term.coefficient * parsed.data.charge;
      totalMass += term.coefficient * (parsed.data.molarMassGPerMol ?? 0);
      for (const [el, count] of Object.entries(parsed.data.atomCounts)) {
        atoms[el] = (atoms[el] ?? 0) + term.coefficient * count;
      }
    }

    return { ok: true, atoms, charge, totalMass, coeffs };
  };

  const left = accumulateSide(reactants);
  if (!left.ok) return invalid(left.error);
  const right = accumulateSide(products);
  if (!right.ok) return invalid(right.error);

  const allElements = new Set([
    ...Object.keys(left.atoms),
    ...Object.keys(right.atoms),
  ]);
  const elementChecks: Record<string, ElementBalanceDiff> = {};
  let isAtomConserved = true;

  for (const el of allElements) {
    const rCount = left.atoms[el] ?? 0;
    const pCount = right.atoms[el] ?? 0;
    const isEqual = rCount === pCount;
    if (!isEqual) isAtomConserved = false;
    elementChecks[el] = {
      reactantCount: rCount,
      productCount: pCount,
      difference: pCount - rCount,
      isEqual,
    };
  }

  const isChargeConserved = left.charge === right.charge;
  const isBalanced = isAtomConserved && isChargeConserved;
  const isMassConserved =
    isAtomConserved && Math.abs(left.totalMass - right.totalMass) <= 1e-6;

  const allCoeffs = [...left.coeffs, ...right.coeffs];
  const overallGcd = allCoeffs.reduce((acc, c) => gcd(acc, c));
  const isSimplestRatio = overallGcd === 1;

  return {
    reactantAtoms: left.atoms,
    productAtoms: right.atoms,
    reactantCharge: left.charge,
    productCharge: right.charge,
    elementChecks,
    isAtomConserved,
    isChargeConserved,
    isBalanced,
    isSimplestRatio,
    reactantTotalMassGPerMol: left.totalMass,
    productTotalMassGPerMol: right.totalMass,
    isMassConserved,
    balanceState: physicalValue(isBalanced),
  };
}

// ==================== 4. 常見金屬對氧活性排序與氧化還原判定 ====================

export interface OxygenActivityEntry {
  symbol: string;
  nameZh: string;
  /** 活性排名（數值越大代表對氧活性越高） */
  activityRank: number;
  isNonMetalReference: boolean;
  oxideFormula: string;
  oxideAqueousNature: 'basic' | 'acidic' | 'neutral' | 'insoluble';
}

/**
 * 常見元素對氧活性由大到小排序：
 * K > Na > Ca > Mg > Al > C > Zn > Fe > Sn > Pb > (H) > Cu > Hg > Ag > Pt > Au
 */
export const OXYGEN_ACTIVITY_SERIES: readonly OxygenActivityEntry[] = [
  { symbol: 'K', nameZh: '鉀', activityRank: 16, isNonMetalReference: false, oxideFormula: 'K2O', oxideAqueousNature: 'basic' },
  { symbol: 'Na', nameZh: '鈉', activityRank: 15, isNonMetalReference: false, oxideFormula: 'Na2O', oxideAqueousNature: 'basic' },
  { symbol: 'Ca', nameZh: '鈣', activityRank: 14, isNonMetalReference: false, oxideFormula: 'CaO', oxideAqueousNature: 'basic' },
  { symbol: 'Mg', nameZh: '鎂', activityRank: 13, isNonMetalReference: false, oxideFormula: 'MgO', oxideAqueousNature: 'basic' },
  { symbol: 'Al', nameZh: '鋁', activityRank: 12, isNonMetalReference: false, oxideFormula: 'Al2O3', oxideAqueousNature: 'insoluble' },
  { symbol: 'C', nameZh: '碳', activityRank: 11, isNonMetalReference: true, oxideFormula: 'CO2', oxideAqueousNature: 'acidic' },
  { symbol: 'Zn', nameZh: '鋅', activityRank: 10, isNonMetalReference: false, oxideFormula: 'ZnO', oxideAqueousNature: 'insoluble' },
  { symbol: 'Fe', nameZh: '鐵', activityRank: 9, isNonMetalReference: false, oxideFormula: 'Fe2O3', oxideAqueousNature: 'insoluble' },
  { symbol: 'Sn', nameZh: '錫', activityRank: 8, isNonMetalReference: false, oxideFormula: 'SnO2', oxideAqueousNature: 'insoluble' },
  { symbol: 'Pb', nameZh: '鉛', activityRank: 7, isNonMetalReference: false, oxideFormula: 'PbO', oxideAqueousNature: 'insoluble' },
  { symbol: 'H', nameZh: '氫', activityRank: 6, isNonMetalReference: true, oxideFormula: 'H2O', oxideAqueousNature: 'neutral' },
  { symbol: 'Cu', nameZh: '銅', activityRank: 5, isNonMetalReference: false, oxideFormula: 'CuO', oxideAqueousNature: 'insoluble' },
  { symbol: 'Hg', nameZh: '汞', activityRank: 4, isNonMetalReference: false, oxideFormula: 'HgO', oxideAqueousNature: 'insoluble' },
  { symbol: 'Ag', nameZh: '銀', activityRank: 3, isNonMetalReference: false, oxideFormula: 'Ag2O', oxideAqueousNature: 'insoluble' },
  { symbol: 'Pt', nameZh: '鉑', activityRank: 2, isNonMetalReference: false, oxideFormula: 'PtO2', oxideAqueousNature: 'insoluble' },
  { symbol: 'Au', nameZh: '金', activityRank: 1, isNonMetalReference: false, oxideFormula: 'Au2O3', oxideAqueousNature: 'insoluble' },
] as const;

export function getOxygenActivityEntry(symbol: string): OxygenActivityEntry | null {
  return OXYGEN_ACTIVITY_SERIES.find((e) => e.symbol === symbol) ?? null;
}

/**
 * 比較兩種元素對氧的活性大小，並推論何者氧化物更安定
 */
export function compareOxygenActivity(
  symbolA: string,
  symbolB: string,
): {
  higherSymbol: string | null;
  lowerSymbol: string | null;
  isEqual: boolean;
  moreStableOxideSymbol: string | null;
  state: PhysicalState<number>;
} {
  const entryA = getOxygenActivityEntry(symbolA);
  const entryB = getOxygenActivityEntry(symbolB);
  if (!entryA || !entryB) {
    return {
      higherSymbol: null,
      lowerSymbol: null,
      isEqual: false,
      moreStableOxideSymbol: null,
      state: physicalUnmodeled('元素未收錄於對氧活性序列表'),
    };
  }

  const diff = entryA.activityRank - entryB.activityRank;
  if (diff === 0) {
    return {
      higherSymbol: entryA.symbol,
      lowerSymbol: entryB.symbol,
      isEqual: true,
      moreStableOxideSymbol: entryA.oxideFormula,
      state: physicalValue(0),
    };
  }

  const higher = diff > 0 ? entryA : entryB;
  const lower = diff > 0 ? entryB : entryA;
  return {
    higherSymbol: higher.symbol,
    lowerSymbol: lower.symbol,
    isEqual: false,
    moreStableOxideSymbol: higher.oxideFormula,
    state: physicalValue(diff),
  };
}

/**
 * 依對氧活性由大到小排序元素符號清單
 */
export function sortByOxygenActivity(symbols: readonly string[]): {
  sorted: string[];
  state: PhysicalState<string[]>;
} {
  const entries: OxygenActivityEntry[] = [];
  for (const sym of symbols) {
    const entry = getOxygenActivityEntry(sym);
    if (!entry) {
      return {
        sorted: [],
        state: physicalUnmodeled(`未知或不支援排序的元素: ${sym}`),
      };
    }
    entries.push(entry);
  }
  const sorted = [...entries]
    .sort((a, b) => b.activityRank - a.activityRank)
    .map((e) => e.symbol);
  return {
    sorted,
    state: physicalValue(sorted),
  };
}

/**
 * 預測高溫氧化還原置換反應（A + B 的氧化物 -> A 的氧化物 + B）是否能進行
 */
export function predictOxygenRedox(
  reducerSymbol: string,
  oxideElementSymbol: string,
): {
  willReact: boolean;
  oxidizedAgent: string | null;
  reducedAgent: string | null;
  explanationZh: string;
  state: PhysicalState<boolean>;
} {
  const reducer = getOxygenActivityEntry(reducerSymbol);
  const target = getOxygenActivityEntry(oxideElementSymbol);

  if (!reducer || !target) {
    return {
      willReact: false,
      oxidizedAgent: null,
      reducedAgent: null,
      explanationZh: '元素未收錄於活性比較表',
      state: physicalUnmodeled('元素未收錄於活性比較表'),
    };
  }

  if (reducer.symbol === target.symbol) {
    return {
      willReact: false,
      oxidizedAgent: null,
      reducedAgent: null,
      explanationZh: '相同元素之間不會發生淨氧化還原置換',
      state: physicalValue(false),
    };
  }

  const willReact = reducer.activityRank > target.activityRank;
  return {
    willReact,
    oxidizedAgent: willReact ? reducer.symbol : null,
    reducedAgent: willReact ? target.symbol : null,
    explanationZh: willReact
      ? `${reducer.nameZh}對氧活性大於${target.nameZh}，可奪取${target.oxideFormula}中的氧，${reducer.symbol}被氧化、${target.oxideFormula}被還原`
      : `${reducer.nameZh}對氧活性小於${target.nameZh}，無法還原更安定的${target.oxideFormula}`,
    state: physicalValue(willReact),
  };
}

// ==================== 5. 酸鹼 pH 與石蕊 / 酚酞 / 廣用指示劑色澤對照 ====================

export type AcidityClassification = 'acidic' | 'neutral' | 'basic';

export interface IndicatorColorMatch {
  indicatorNameZh: string;
  colorKey: string;
  colorZh: string;
  hex: string;
}

export interface PHIndicatorAnalysis {
  pH: number;
  pOH: number | null;
  hydrogenIonMolarity: number | null;
  hydroxideIonMolarity: number | null;
  classification: AcidityClassification | null;
  classificationZh: string;
  litmus: IndicatorColorMatch | null;
  phenolphthalein: IndicatorColorMatch | null;
  universal: IndicatorColorMatch | null;
  state: PhysicalState<number>;
}

function getLitmusColor(pH: number): IndicatorColorMatch {
  if (pH < 6.8) {
    return { indicatorNameZh: '石蕊指示劑', colorKey: 'red', colorZh: '紅色', hex: '#ef4444' };
  }
  if (pH <= 7.2) {
    return { indicatorNameZh: '石蕊指示劑', colorKey: 'purple', colorZh: '紫色', hex: '#8b5cf6' };
  }
  return { indicatorNameZh: '石蕊指示劑', colorKey: 'blue', colorZh: '藍色', hex: '#3b82f6' };
}

function getPhenolphthaleinColor(pH: number): IndicatorColorMatch {
  if (pH < 8.2) {
    return { indicatorNameZh: '酚酞指示劑', colorKey: 'colorless', colorZh: '無色', hex: '#f8fafc' };
  }
  if (pH < 10.0) {
    return { indicatorNameZh: '酚酞指示劑', colorKey: 'pink', colorZh: '粉紅色', hex: '#f472b6' };
  }
  return { indicatorNameZh: '酚酞指示劑', colorKey: 'magenta', colorZh: '桃紅色', hex: '#db2777' };
}

function getUniversalIndicatorColor(pH: number): IndicatorColorMatch {
  if (pH < 3) {
    return { indicatorNameZh: '廣用指示劑', colorKey: 'red', colorZh: '紅色', hex: '#dc2626' };
  }
  if (pH < 5) {
    return { indicatorNameZh: '廣用指示劑', colorKey: 'orange', colorZh: '橙色', hex: '#f97316' };
  }
  if (pH < 6.5) {
    return { indicatorNameZh: '廣用指示劑', colorKey: 'yellow', colorZh: '黃色', hex: '#eab308' };
  }
  if (pH <= 7.5) {
    return { indicatorNameZh: '廣用指示劑', colorKey: 'green', colorZh: '綠色', hex: '#22c55e' };
  }
  if (pH <= 9.5) {
    return { indicatorNameZh: '廣用指示劑', colorKey: 'blue', colorZh: '藍色', hex: '#2563eb' };
  }
  if (pH <= 11.5) {
    return { indicatorNameZh: '廣用指示劑', colorKey: 'indigo', colorZh: '靛色', hex: '#4f46e5' };
  }
  return { indicatorNameZh: '廣用指示劑', colorKey: 'violet', colorZh: '紫色', hex: '#7c3aed' };
}

/**
 * 依據 25 °C 水溶液 pH 值判定酸鹼性並對照石蕊、酚酞、廣用指示劑色澤
 */
export function evaluatePHAndIndicators(pH: number): PHIndicatorAnalysis {
  if (!Number.isFinite(pH)) {
    return {
      pH,
      pOH: null,
      hydrogenIonMolarity: null,
      hydroxideIonMolarity: null,
      classification: null,
      classificationZh: '無效數值',
      litmus: null,
      phenolphthalein: null,
      universal: null,
      state: physicalInvalid('pH 值須為有限數值'),
    };
  }

  if (pH < 0 || pH > 14) {
    return {
      pH,
      pOH: null,
      hydrogenIonMolarity: null,
      hydroxideIonMolarity: null,
      classification: null,
      classificationZh: '超出一般指示劑刻度',
      litmus: null,
      phenolphthalein: null,
      universal: null,
      state: physicalUnmodeled('超出一般水溶液 pH 0～14 標準指示劑範圍'),
    };
  }

  const classification: AcidityClassification =
    Math.abs(pH - 7) <= EPSILON ? 'neutral' : pH < 7 ? 'acidic' : 'basic';
  const classificationZh =
    classification === 'acidic' ? '酸性' : classification === 'neutral' ? '中性' : '鹼性';

  const pOH = 14 - pH;
  const hydrogenIonMolarity = Math.pow(10, -pH);
  const hydroxideIonMolarity = Math.pow(10, -pOH);

  return {
    pH,
    pOH,
    hydrogenIonMolarity,
    hydroxideIonMolarity,
    classification,
    classificationZh,
    litmus: getLitmusColor(pH),
    phenolphthalein: getPhenolphthaleinColor(pH),
    universal: getUniversalIndicatorColor(pH),
    state: physicalValue(pH, { precision: 2 }),
  };
}

/**
 * 計算強酸 (HCl) 與強鹼 (NaOH) 混合中和反應後溶液 pH（25 °C，含體積可加性近似）
 */
export function computeStrongAcidBaseTitrationPH(input: {
  acidVolumeMl: number;
  acidMolarity: number;
  baseVolumeMl: number;
  baseMolarity: number;
}): PHIndicatorAnalysis {
  const { acidVolumeMl, acidMolarity, baseVolumeMl, baseMolarity } = input;
  if (
    !Number.isFinite(acidVolumeMl) ||
    !Number.isFinite(acidMolarity) ||
    !Number.isFinite(baseVolumeMl) ||
    !Number.isFinite(baseMolarity) ||
    acidVolumeMl < 0 ||
    acidMolarity < 0 ||
    baseVolumeMl < 0 ||
    baseMolarity < 0 ||
    acidVolumeMl + baseVolumeMl <= 0
  ) {
    return {
      pH: NaN,
      pOH: null,
      hydrogenIonMolarity: null,
      hydroxideIonMolarity: null,
      classification: null,
      classificationZh: '無效滴定參數',
      litmus: null,
      phenolphthalein: null,
      universal: null,
      state: physicalInvalid('溶液體積與莫耳濃度不可為負，且總體積須大於 0'),
    };
  }

  const totalVolMl = acidVolumeMl + baseVolumeMl;
  const acidMillimoles = acidVolumeMl * acidMolarity;
  const baseMillimoles = baseVolumeMl * baseMolarity;
  const diff = acidMillimoles - baseMillimoles;

  let pH: number;
  if (Math.abs(diff) <= 1e-12) {
    pH = 7;
  } else if (diff > 0) {
    const concH = diff / totalVolMl;
    // 考慮水自解離 10^-7 M，避免極稀溶液超過 pH 7
    const effectiveH = 0.5 * (concH + Math.sqrt(concH * concH + 4e-14));
    pH = Math.max(0, Math.min(14, -Math.log10(effectiveH)));
  } else {
    const concOH = -diff / totalVolMl;
    const effectiveOH = 0.5 * (concOH + Math.sqrt(concOH * concOH + 4e-14));
    pH = Math.max(0, Math.min(14, 14 + Math.log10(effectiveOH)));
  }

  return evaluatePHAndIndicators(pH);
}

export interface NeutralizationThermalInput {
  acidVolumeMl: number;
  acidMolarity: number;
  baseVolumeMl: number;
  baseMolarity: number;
  ambientTempC?: number;
}

export interface NeutralizationThermalResult {
  isValid: boolean;
  phAnalysis: PHIndicatorAnalysis;
  totalVolumeMl: number;
  reactedMillimoles: number;
  heatReleasedJ: number;
  temperatureRiseC: number;
  solutionTempC: number;
  equivalenceBaseVolumeMl: number | null;
  neutralizationProgress01: number;
  isAtEquivalence: boolean;
  temperatureState: PhysicalState<number>;
}

const NEUTRALIZATION_ENTHALPY_J_PER_MMOL = 57.3;
const WATER_HEAT_CAPACITY_J_PER_ML_K = 4.184;

/**
 * 計算強酸 (HCl) 與強鹼 (NaOH) 中和放熱、總體積與最高溫中和點
 */
export function computeStrongAcidBaseNeutralization(
  input: NeutralizationThermalInput,
): NeutralizationThermalResult {
  const ambientTempC = input.ambientTempC ?? 25;
  const phAnalysis = computeStrongAcidBaseTitrationPH(input);

  if (
    phAnalysis.state.kind !== 'value' ||
    !Number.isFinite(ambientTempC) ||
    ambientTempC < -273.15
  ) {
    return {
      isValid: false,
      phAnalysis,
      totalVolumeMl: 0,
      reactedMillimoles: 0,
      heatReleasedJ: 0,
      temperatureRiseC: 0,
      solutionTempC: ambientTempC,
      equivalenceBaseVolumeMl: null,
      neutralizationProgress01: 0,
      isAtEquivalence: false,
      temperatureState: physicalInvalid('酸鹼中和參數無效或溫度低於絕對零度'),
    };
  }

  const totalVolumeMl = input.acidVolumeMl + input.baseVolumeMl;
  const acidMillimoles = input.acidVolumeMl * input.acidMolarity;
  const baseMillimoles = input.baseVolumeMl * input.baseMolarity;
  const reactedMillimoles = Math.min(acidMillimoles, baseMillimoles);
  const heatReleasedJ = reactedMillimoles * NEUTRALIZATION_ENTHALPY_J_PER_MMOL;
  const temperatureRiseC =
    totalVolumeMl > 0
      ? heatReleasedJ / (totalVolumeMl * WATER_HEAT_CAPACITY_J_PER_ML_K)
      : 0;
  const solutionTempC = ambientTempC + temperatureRiseC;

  const equivalenceBaseVolumeMl =
    input.baseMolarity > 0 ? acidMillimoles / input.baseMolarity : null;
  const neutralizationProgress01 =
    acidMillimoles > 0 ? Math.min(1, reactedMillimoles / acidMillimoles) : 0;
  const isAtEquivalence =
    acidMillimoles > 0 && Math.abs(acidMillimoles - baseMillimoles) <= 1e-6;

  return {
    isValid: true,
    phAnalysis,
    totalVolumeMl,
    reactedMillimoles,
    heatReleasedJ,
    temperatureRiseC,
    solutionTempC,
    equivalenceBaseVolumeMl,
    neutralizationProgress01,
    isAtEquivalence,
    temperatureState: physicalValue(solutionTempC, { unit: '°C', precision: 2 }),
  };
}
