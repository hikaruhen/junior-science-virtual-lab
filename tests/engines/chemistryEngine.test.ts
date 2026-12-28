import { describe, expect, it } from 'vitest';
import {
  ELEMENTS_FIRST_20,
  OXYGEN_ACTIVITY_SERIES,
  analyzeAtom,
  compareIsotopes,
  compareOxygenActivity,
  computeStrongAcidBaseTitrationPH,
  distributeElectrons2882,
  evaluatePHAndIndicators,
  getElementByAtomicNumber,
  getElementBySymbol,
  parseChemicalFormula,
  predictOxygenRedox,
  sortByOxygenActivity,
  verifyChemicalEquationBalance,
} from '../../src/engines/chemistryEngine';

describe('chemistryEngine: 前 20 號元素週期表與 2-8-8-2 電子層', () => {
  it('contains all 20 elements in order with consistent 2-8-8-2 shells and valence electrons', () => {
    expect(ELEMENTS_FIRST_20).toHaveLength(20);
    for (let z = 1; z <= 20; z++) {
      const el = getElementByAtomicNumber(z);
      expect(el).not.toBeNull();
      expect(el!.atomicNumber).toBe(z);
      expect(el!.electronShells.reduce((a, b) => a + b, 0)).toBe(z);
      expect(el!.valenceElectrons).toBe(el!.electronShells[el!.electronShells.length - 1]);
    }

    expect(getElementBySymbol('C')!.electronShells).toEqual([2, 4]);
    expect(getElementBySymbol('Cl')!.electronShells).toEqual([2, 8, 7]);
    expect(getElementBySymbol('Ca')!.electronShells).toEqual([2, 8, 8, 2]);
  });

  it('handles 0 electrons (H+), 20 electrons (Ca), >20 unmodeled, and negative invalid', () => {
    const bareProton = distributeElectrons2882(0);
    expect(bareProton.state.kind).toBe('value');
    expect(bareProton.shells).toEqual([]);
    expect(bareProton.paddedShells).toEqual([0, 0, 0, 0]);
    expect(bareProton.valenceElectrons).toBe(0);

    const kShellFull = distributeElectrons2882(2);
    expect(kShellFull.isNobleGasConfiguration).toBe(true);

    const over20 = distributeElectrons2882(21);
    expect(over20.state.kind).toBe('unmodeled');
    if (over20.state.kind === 'unmodeled') {
      expect(over20.state.display).toBe('—');
    }

    expect(distributeElectrons2882(-1).state.kind).toBe('invalid');
  });
});

describe('chemistryEngine: 原子序、質量數、淨電荷與同位素判定', () => {
  it('analyzes neutral atoms, cations (Mg2+), anions (Cl-), and octet stability', () => {
    const na = analyzeAtom({ protons: 11, neutrons: 12, electrons: 11 });
    expect(na.element!.symbol).toBe('Na');
    expect(na.atomicNumber).toBe(11);
    expect(na.massNumber).toBe(23);
    expect(na.netCharge).toBe(0);
    expect(na.chargeKind).toBe('neutral');
    expect(na.ionNotation).toBe('Na');
    expect(na.isStableOctet).toBe(false);

    const mg2Plus = analyzeAtom({ protons: 12, neutrons: 12, electrons: 10 });
    expect(mg2Plus.netCharge).toBe(2);
    expect(mg2Plus.chargeKind).toBe('cation');
    expect(mg2Plus.ionNotation).toBe('Mg2+');
    expect(mg2Plus.isStableOctet).toBe(true);
    expect(mg2Plus.electronDistribution!.shells).toEqual([2, 8]);

    const clMinus = analyzeAtom({ protons: 17, neutrons: 18, electrons: 18 });
    expect(clMinus.netCharge).toBe(-1);
    expect(clMinus.chargeKind).toBe('anion');
    expect(clMinus.ionNotation).toBe('Cl-');
    expect(clMinus.isStableOctet).toBe(true);
  });

  it('distinguishes isotopes, same nuclide, isobars, and invalid/unmodeled particle counts', () => {
    const c12 = { protons: 6, neutrons: 6, electrons: 6 };
    const c14 = { protons: 6, neutrons: 8, electrons: 6 };
    const n14 = { protons: 7, neutrons: 7, electrons: 7 };

    const iso = compareIsotopes(c12, c14);
    expect(iso.areIsotopes).toBe(true);
    expect(iso.isSameElement).toBe(true);
    expect(iso.isSameNuclide).toBe(false);

    // 對稱性：A 與 B 互換應維持相同同位素判定
    expect(compareIsotopes(c14, c12).areIsotopes).toBe(true);

    const same = compareIsotopes(c12, c12);
    expect(same.areIsotopes).toBe(false);
    expect(same.isSameNuclide).toBe(true);

    const isobar = compareIsotopes(c14, n14);
    expect(isobar.areIsotopes).toBe(false);
    expect(isobar.isSameElement).toBe(false);
    expect(isobar.isIsobar).toBe(true);

    expect(analyzeAtom({ protons: 0, neutrons: 1, electrons: 0 }).state.kind).toBe('invalid');
    const fe = analyzeAtom({ protons: 26, neutrons: 30, electrons: 26 });
    expect(fe.state.kind).toBe('unmodeled');
    if (fe.state.kind === 'unmodeled') {
      expect(fe.state.display).toBe('—');
    }
  });
});

describe('chemistryEngine: 化學式解析與化學反應式原子／質量守恆驗證', () => {
  it('parses complex parenthesized and ionic formulas accurately', () => {
    const caoh2 = parseChemicalFormula('Ca(OH)2');
    expect(caoh2.ok).toBe(true);
    if (caoh2.ok) {
      expect(caoh2.data.atomCounts).toEqual({ Ca: 1, O: 2, H: 2 });
    }

    const al2so43 = parseChemicalFormula('Al2(SO4)3');
    expect(al2so43.ok).toBe(true);
    if (al2so43.ok) {
      expect(al2so43.data.atomCounts).toEqual({ Al: 2, S: 3, O: 12 });
    }

    const dichromate = parseChemicalFormula('Cr2O7^2-');
    expect(dichromate.ok).toBe(true);
    if (dichromate.ok) {
      expect(dichromate.data.atomCounts).toEqual({ Cr: 2, O: 7 });
      expect(dichromate.data.charge).toBe(-2);
    }

    const ammonium = parseChemicalFormula('NH4+');
    expect(ammonium.ok).toBe(true);
    if (ammonium.ok) {
      expect(ammonium.data.atomCounts).toEqual({ N: 1, H: 4 });
      expect(ammonium.data.charge).toBe(1);
    }

    const aceticAcid = parseChemicalFormula('CH3COOH');
    expect(aceticAcid.ok).toBe(true);
    if (aceticAcid.ok) {
      expect(aceticAcid.data.atomCounts).toEqual({ C: 2, H: 4, O: 2 });
    }

    expect(parseChemicalFormula('Ca(OH2').ok).toBe(false);
    expect(parseChemicalFormula('Zz2O').ok).toBe(false);
  });

  it('verifies atom conservation, mass conservation, and simplest ratio on balanced & unbalanced equations', () => {
    // 2 Mg + CO2 -> 2 MgO + C
    const mgBurn = verifyChemicalEquationBalance({
      reactants: [
        { formula: 'Mg', coefficient: 2 },
        { formula: 'CO2', coefficient: 1 },
      ],
      products: [
        { formula: 'MgO', coefficient: 2 },
        { formula: 'C', coefficient: 1 },
      ],
    });
    expect(mgBurn.isBalanced).toBe(true);
    expect(mgBurn.isAtomConserved).toBe(true);
    expect(mgBurn.isMassConserved).toBe(true);
    expect(mgBurn.isSimplestRatio).toBe(true);
    expect(mgBurn.reactantTotalMassGPerMol!).toBeCloseTo(mgBurn.productTotalMassGPerMol!, 6);

    // CaCO3 + 2 HCl -> CaCl2 + H2O + CO2
    const gasGen = verifyChemicalEquationBalance({
      reactants: [
        { formula: 'CaCO3', coefficient: 1 },
        { formula: 'HCl', coefficient: 2 },
      ],
      products: [
        { formula: 'CaCl2', coefficient: 1 },
        { formula: 'H2O', coefficient: 1 },
        { formula: 'CO2', coefficient: 1 },
      ],
    });
    expect(gasGen.isBalanced).toBe(true);

    // 係數整體乘 2 仍守恆，但非最簡整數比
    const scaled = verifyChemicalEquationBalance({
      reactants: [
        { formula: 'H2', coefficient: 4 },
        { formula: 'O2', coefficient: 2 },
      ],
      products: [{ formula: 'H2O', coefficient: 4 }],
    });
    expect(scaled.isBalanced).toBe(true);
    expect(scaled.isSimplestRatio).toBe(false);

    // 未平衡反應式：H2 + O2 -> H2O
    const unbalanced = verifyChemicalEquationBalance({
      reactants: [
        { formula: 'H2', coefficient: 1 },
        { formula: 'O2', coefficient: 1 },
      ],
      products: [{ formula: 'H2O', coefficient: 1 }],
    });
    expect(unbalanced.isBalanced).toBe(false);
    expect(unbalanced.elementChecks.O.difference).toBe(-1);

    // 係數為 0 或小數物理不成立
    const zeroCoeff = verifyChemicalEquationBalance({
      reactants: [{ formula: 'H2', coefficient: 0 }],
      products: [{ formula: 'H2', coefficient: 1 }],
    });
    expect(zeroCoeff.balanceState.kind).toBe('invalid');
  });
});

describe('chemistryEngine: 常見金屬對氧活性排序與氧化還原', () => {
  it('orders oxygen activity strictly and predicts Mg/C/Zn/Cu redox reactions', () => {
    for (let i = 1; i < OXYGEN_ACTIVITY_SERIES.length; i++) {
      expect(OXYGEN_ACTIVITY_SERIES[i - 1].activityRank).toBeGreaterThan(
        OXYGEN_ACTIVITY_SERIES[i].activityRank,
      );
    }

    const sorted = sortByOxygenActivity(['Cu', 'Mg', 'Zn', 'C']);
    expect(sorted.sorted).toEqual(['Mg', 'C', 'Zn', 'Cu']);

    // 鎂帶在二氧化碳中燃燒：Mg > C -> 會反應
    expect(predictOxygenRedox('Mg', 'C').willReact).toBe(true);
    // 碳粉還原氧化銅：C > Cu -> 會反應
    expect(predictOxygenRedox('C', 'Cu').willReact).toBe(true);
    // 銅無法還原氧化鋅：Cu < Zn -> 不反應
    expect(predictOxygenRedox('Cu', 'Zn').willReact).toBe(false);

    // 對稱比較：compare(A, B) 與 compare(B, A) 差值互為相反數，高活性者相同
    const c1 = compareOxygenActivity('Fe', 'Cu');
    const c2 = compareOxygenActivity('Cu', 'Fe');
    expect(c1.higherSymbol).toBe('Fe');
    expect(c2.higherSymbol).toBe('Fe');
    if (c1.state.kind === 'value' && c2.state.kind === 'value') {
      expect(c1.state.value).toBe(-c2.state.value);
    }

    // 未收錄元素返回 unmodeled
    const unknown = predictOxygenRedox('U', 'Cu');
    expect(unknown.state.kind).toBe('unmodeled');
  });
});

describe('chemistryEngine: 酸鹼 pH 與石蕊／酚酞／廣用指示劑色澤', () => {
  it('maps acidic, neutral, and basic pH values across all three indicators', () => {
    const acid = evaluatePHAndIndicators(2);
    expect(acid.classification).toBe('acidic');
    expect(acid.litmus!.colorZh).toBe('紅色');
    expect(acid.phenolphthalein!.colorZh).toBe('無色');
    expect(acid.universal!.colorZh).toBe('紅色');

    const neutral = evaluatePHAndIndicators(7);
    expect(neutral.classification).toBe('neutral');
    expect(neutral.pOH).toBe(7);
    expect(neutral.hydrogenIonMolarity).toBeCloseTo(1e-7, 14);
    expect(neutral.litmus!.colorZh).toBe('紫色');
    expect(neutral.phenolphthalein!.colorZh).toBe('無色');
    expect(neutral.universal!.colorZh).toBe('綠色');

    const weakBase = evaluatePHAndIndicators(9);
    expect(weakBase.classification).toBe('basic');
    expect(weakBase.litmus!.colorZh).toBe('藍色');
    expect(weakBase.phenolphthalein!.colorZh).toBe('粉紅色');
    expect(weakBase.universal!.colorZh).toBe('藍色');

    const strongBase = evaluatePHAndIndicators(13);
    expect(strongBase.phenolphthalein!.colorZh).toBe('桃紅色');
    expect(strongBase.universal!.colorZh).toBe('紫色');
  });

  it('computes strong acid-base titration equivalence point and flags out-of-range/invalid pH', () => {
    const eq = computeStrongAcidBaseTitrationPH({
      acidVolumeMl: 25,
      acidMolarity: 0.1,
      baseVolumeMl: 25,
      baseMolarity: 0.1,
    });
    expect(eq.classification).toBe('neutral');
    expect(eq.pH).toBe(7);

    const excessAcid = computeStrongAcidBaseTitrationPH({
      acidVolumeMl: 30,
      acidMolarity: 0.1,
      baseVolumeMl: 10,
      baseMolarity: 0.1,
    });
    // (3 - 1) mmol / 40 mL = 0.05 M -> pH = -log10(0.05) ≈ 1.301
    expect(excessAcid.pH).toBeCloseTo(-Math.log10(0.05), 4);

    const outOfRange = evaluatePHAndIndicators(15);
    expect(outOfRange.state.kind).toBe('unmodeled');
    if (outOfRange.state.kind === 'unmodeled') {
      expect(outOfRange.state.display).toBe('—');
    }

    expect(evaluatePHAndIndicators(Number.NaN).state.kind).toBe('invalid');
  });
});
