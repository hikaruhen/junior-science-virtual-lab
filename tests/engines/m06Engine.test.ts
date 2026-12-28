import { describe, expect, it } from 'vitest';
import {
  M06_ELEMENT_SAMPLES,
  M06_MOLECULE_TARGETS,
  advanceElectrolysis,
  analyzeAtom,
  classifyParticleContainer,
  compareIsotopes,
  computeHgODecomposition,
  computeShellElectronPositions,
  computeWaterElectrolysis,
  evaluateAlkaliMetalWaterReaction,
  evaluateAtomIonChallenge,
  evaluateElementSampleClassification,
  evaluateSampleCircuitTest,
  getAtomStabilityHintZh,
  getElementSampleById,
  sortAlkaliMetalsByWaterReactivity,
  validateMoleculeAssembly,
} from '../../src/modules/M06_AtomicPeriodicTable/m06Engine';

describe('m06Engine: 六種常見元素樣本分類測試（含石墨特例）', () => {
  it('models 6 samples accurately and highlights graphite as conductive nonmetal exception', () => {
    expect(M06_ELEMENT_SAMPLES).toHaveLength(6);

    for (const id of ['copper', 'iron', 'aluminum'] as const) {
      const metal = getElementSampleById(id);
      expect(metal.metallicity).toBe('metal');
      expect(metal.expectedCategory).toBe('metal');
      expect(metal.hasMetallicLuster).toBe(true);
      expect(metal.conductsElectricity).toBe(true);
      expect(metal.hammerBehavior).toBe('malleable');
      expect(metal.bulbBrightnessRatio).toBeGreaterThan(0.7);
    }

    const sulfur = getElementSampleById('sulfur');
    expect(sulfur.metallicity).toBe('nonmetal');
    expect(sulfur.expectedCategory).toBe('nonmetal');
    expect(sulfur.hasMetallicLuster).toBe(false);
    expect(sulfur.conductsElectricity).toBe(false);
    expect(sulfur.bulbBrightnessRatio).toBe(0);
    expect(sulfur.hammerBehavior).toBe('brittle');

    const graphite = getElementSampleById('graphite');
    expect(graphite.symbol).toBe('C');
    expect(graphite.metallicity).toBe('nonmetal');
    expect(graphite.isConductiveNonmetalException).toBe(true);
    expect(graphite.expectedCategory).toBe('nonmetal_conductive_exception');
    expect(graphite.conductsElectricity).toBe(true);
    expect(graphite.bulbBrightnessRatio).toBeGreaterThan(0.4);
    expect(graphite.hammerBehavior).toBe('brittle');

    const silicon = getElementSampleById('silicon');
    expect(silicon.metallicity).toBe('metalloid');
    expect(silicon.expectedCategory).toBe('metalloid');
    expect(silicon.conductivityLevel).toBe('semiconductor');
    expect(silicon.hammerBehavior).toBe('brittle');
  });

  it('distinguishes open-circuit paused_condition from insulator observable 0% and grades graphite exception', () => {
    const openCircuit = evaluateSampleCircuitTest('copper', false);
    expect(openCircuit.bulbBrightnessPercentState.kind).toBe('paused_condition');
    expect(openCircuit.isConducting).toBe(false);

    const sulfurClosed = evaluateSampleCircuitTest('sulfur', true);
    expect(sulfurClosed.bulbBrightnessPercentState.kind).toBe('value');
    if (sulfurClosed.bulbBrightnessPercentState.kind === 'value') {
      expect(sulfurClosed.bulbBrightnessPercentState.value).toBe(0);
    }
    expect(sulfurClosed.isConducting).toBe(false);

    const graphiteClosed = evaluateSampleCircuitTest('graphite', true);
    expect(graphiteClosed.isConducting).toBe(true);
    expect(graphiteClosed.bulbBrightnessPercentState.kind).toBe('value');

    const wrongMetalGuess = evaluateElementSampleClassification('graphite', 'metal');
    expect(wrongMetalGuess.isCorrect).toBe(false);
    expect(wrongMetalGuess.feedbackZh).toContain('特例');

    const rightExceptionGuess = evaluateElementSampleClassification(
      'graphite',
      'nonmetal_conductive_exception',
    );
    expect(rightExceptionGuess.isCorrect).toBe(true);
  });
});

describe('m06Engine: 化合物分解（氧化汞加熱與水電解 2:1 體積比／質量守恆）', () => {
  it('conserves mass and maintains 2:1 Hg:O2 molar stoichiometry in HgO thermal decomposition', () => {
    const paused = computeHgODecomposition({
      initialHgOMassG: 21.6591,
      heaterOn: false,
      elapsedSec: 0,
    });
    expect(paused.state.kind).toBe('paused_condition');
    expect(paused.reactionFraction).toBe(0);
    expect(paused.producedO2VolumeMl).toBe(0);

    const half = computeHgODecomposition({
      initialHgOMassG: 21.6591,
      heaterOn: true,
      elapsedSec: 15,
    });
    expect(half.state.kind).toBe('running');
    expect(half.reactionFraction).toBeCloseTo(0.5, 9);
    expect(half.massConservationErrorG).toBeLessThan(1e-9);

    const full = computeHgODecomposition({
      initialHgOMassG: 21.6591, // 恰好 0.1 mol HgO -> 0.1 mol Hg + 0.05 mol O2
      heaterOn: true,
      elapsedSec: 30,
    });
    expect(full.state.kind).toBe('value');
    expect(full.remainingHgOMassG).toBeCloseTo(0, 9);
    expect(full.producedHgMassG).toBeCloseTo(20.0592, 4);
    expect(full.producedO2MassG).toBeCloseTo(1.5999, 4);
    expect(full.massConservationErrorG).toBeLessThan(1e-9);
    expect(full.producedO2VolumeMl).toBeCloseTo(0.05 * 24500, 6);
    expect(full.canTestOxygenSplint).toBe(true);

    expect(
      computeHgODecomposition({ initialHgOMassG: 0, heaterOn: true, elapsedSec: 10 }).state.kind,
    ).toBe('invalid');
    expect(
      computeHgODecomposition({ initialHgOMassG: 10, heaterOn: true, elapsedSec: -1 }).state.kind,
    ).toBe('invalid');
  });

  it('enforces 2:1 cathode(H2):anode(O2) gas volume ratio and mass conservation in water electrolysis', () => {
    const noVoltage = computeWaterElectrolysis({
      initialWaterMassG: 18.015,
      voltageV: 0,
      electrolyteAdded: true,
      elapsedSec: 20,
    });
    expect(noVoltage.state.kind).toBe('paused_condition');
    expect(noVoltage.cathodeVolumeMl).toBe(0);
    expect(noVoltage.anodeVolumeMl).toBe(0);

    const pureWater = computeWaterElectrolysis({
      initialWaterMassG: 18.015,
      voltageV: 9,
      electrolyteAdded: false,
      elapsedSec: 20,
    });
    expect(pureWater.state.kind).toBe('paused_condition');
    expect(pureWater.cathodeVolumeMl).toBe(0);

    for (const voltageV of [6, 9, 12]) {
      const running = computeWaterElectrolysis({
        initialWaterMassG: 18.015,
        voltageV,
        electrolyteAdded: true,
        elapsedSec: 24,
      });
      expect(running.cathodeGasFormula).toBe('H2');
      expect(running.anodeGasFormula).toBe('O2');
      expect(running.cathodeVolumeMl).toBeGreaterThan(0);
      expect(running.anodeVolumeMl).toBeGreaterThan(0);
      expect(running.cathodeVolumeMl / running.anodeVolumeMl).toBeCloseTo(2, 9);
      expect(running.volumeRatioH2ToO2State.kind).toBe('value');
      if (running.volumeRatioH2ToO2State.kind === 'value') {
        expect(running.volumeRatioH2ToO2State.value).toBeCloseTo(2, 9);
      }
      // 質量守恆且 O2:H2 質量比約為 7.94 (約 8:1)，不同於體積比 2:1
      expect(running.massConservationErrorG).toBeLessThan(1e-9);
      expect(running.producedH2MassG + running.producedO2MassG).toBeCloseTo(
        running.reactedWaterMassG,
        9,
      );
      expect(running.producedO2MassG / running.producedH2MassG).toBeCloseTo(31.998 / 4.032, 6);
    }

    // 超過完全反應時間時，反應水質量應截斷在初始質量且維持總質量守恆
    const overTime = computeWaterElectrolysis({
      initialWaterMassG: 18.015,
      voltageV: 12,
      electrolyteAdded: true,
      elapsedSec: 5000,
    });
    expect(overTime.reactedWaterMassG).toBeCloseTo(18.015, 9);
    expect(overTime.remainingWaterMassG).toBeCloseTo(0, 9);
    expect(overTime.massConservationErrorG).toBeLessThan(1e-9);
    expect(overTime.cathodeVolumeMl / overTime.anodeVolumeMl).toBeCloseTo(2, 9);

    expect(
      computeWaterElectrolysis({
        initialWaterMassG: -5,
        voltageV: 9,
        electrolyteAdded: true,
        elapsedSec: 10,
      }).state.kind,
    ).toBe('invalid');
  });
});

describe('m06Engine: 鹼金屬 (Li, Na, K) 投入水中活性遞增與分子／晶格組裝驗證器', () => {
  it('shows strictly increasing reactivity Li < Na < K with shared IA valence = 1', () => {
    const li = evaluateAlkaliMetalWaterReaction('Li');
    const na = evaluateAlkaliMetalWaterReaction('Na');
    const k = evaluateAlkaliMetalWaterReaction('K');

    expect(li.valenceElectrons).toBe(1);
    expect(na.valenceElectrons).toBe(1);
    expect(k.valenceElectrons).toBe(1);

    expect(li.shellCount).toBe(2);
    expect(na.shellCount).toBe(3);
    expect(k.shellCount).toBe(4);

    expect(li.reactivityIndex!).toBeLessThan(na.reactivityIndex!);
    expect(na.reactivityIndex!).toBeLessThan(k.reactivityIndex!);
    expect(li.hydrogenRateMlPerSec!).toBeLessThan(na.hydrogenRateMlPerSec!);
    expect(na.hydrogenRateMlPerSec!).toBeLessThan(k.hydrogenRateMlPerSec!);

    expect(k.ignitesSpontaneously).toBe(true);
    expect(k.flameColorZh).toContain('紫');
    expect(li.gasProducedFormula).toBe('H2');
    expect(na.phenolphthaleinColorZh).toContain('紅');

    expect(sortAlkaliMetalsByWaterReactivity(['K', 'Li', 'Na'])).toEqual(['Li', 'Na', 'K']);

    const nonAlkali = evaluateAlkaliMetalWaterReaction('Cu');
    expect(nonAlkali.state.kind).toBe('unmodeled');
    if (nonAlkali.state.kind === 'unmodeled') {
      expect(nonAlkali.state.display).toBe('—');
    }

    expect(evaluateAlkaliMetalWaterReaction('Na', { waterTempC: 110 }).state.kind).toBe('invalid');
  });

  it('validates all 5 molecule and lattice targets (H2O, CO2, O2, CH4, NaCl) and rejects wrong ratios', () => {
    expect(M06_MOLECULE_TARGETS).toHaveLength(5);

    // 正確組裝驗證
    const h2oOk = validateMoleculeAssembly('H2O', { H: 2, O: 1 });
    expect(h2oOk.isValid).toBe(true);
    expect(h2oOk.substanceClass).toBe('compound');

    const co2Ok = validateMoleculeAssembly('CO2', { C: 1, O: 2 });
    expect(co2Ok.isValid).toBe(true);
    expect(co2Ok.substanceClass).toBe('compound');

    const o2Ok = validateMoleculeAssembly('O2', { O: 2 });
    expect(o2Ok.isValid).toBe(true);
    expect(o2Ok.substanceClass).toBe('element');

    const ch4Ok = validateMoleculeAssembly('CH4', { C: 1, H: 4 });
    expect(ch4Ok.isValid).toBe(true);
    expect(ch4Ok.substanceClass).toBe('compound');

    const naclUnitOk = validateMoleculeAssembly('NaCl', { Na: 1, Cl: 1 });
    expect(naclUnitOk.isValid).toBe(true);
    expect(naclUnitOk.structureKind).toBe('ionic_lattice');

    const naclCrystalOk = validateMoleculeAssembly('NaCl', { Na: 4, Cl: 4 });
    expect(naclCrystalOk.isValid).toBe(true);
    expect(naclCrystalOk.unitCount).toBe(4);

    // 錯誤比例／多餘元素／倍數／空盤判定
    expect(validateMoleculeAssembly('H2O', { H: 1, O: 1 }).isValid).toBe(false);
    expect(validateMoleculeAssembly('H2O', { H: 2, O: 2 }).isValid).toBe(false);
    expect(validateMoleculeAssembly('H2O', { H: 4, O: 2 }).status).toBe('multiple_units');
    expect(validateMoleculeAssembly('CO2', { C: 1, O: 1 }).status).toBe('wrong_ratio');
    expect(validateMoleculeAssembly('CO2', { C: 1, O: 2, H: 1 }).status).toBe('extra_element');
    expect(validateMoleculeAssembly('O2', { O: 3 }).isValid).toBe(false);
    expect(validateMoleculeAssembly('CH4', { C: 1, H: 3 }).isValid).toBe(false);
    expect(validateMoleculeAssembly('NaCl', { Na: 2, Cl: 1 }).isValid).toBe(false);
    expect(validateMoleculeAssembly('NaCl', { Na: 1, Cl: 2 }).isValid).toBe(false);
    expect(validateMoleculeAssembly('H2O', {}).status).toBe('empty');
    expect(validateMoleculeAssembly('H2O', { H: -1, O: 1 }).state.kind).toBe('invalid');

    // 純物質（元素／化合物）與混合物判定
    expect(classifyParticleContainer(['O2']).category).toBe('pure_element');
    expect(classifyParticleContainer(['H2O']).category).toBe('pure_compound');
    expect(classifyParticleContainer(['H2O', 'CO2']).category).toBe('mixture');
  });
});

describe('m06Engine: 原子建構器 2-8-8-2 幾何配置、穩定性提示與同位素挑戰輔助', () => {
  it('computes 2-8-8-2 concentric shell coordinates and evaluates atom/ion/isotope challenges', () => {
    const coords = computeShellElectronPositions([2, 8, 8, 2], 190, 190, [62, 92, 122, 152]);
    expect(coords).toHaveLength(20);
    expect(coords.filter((c) => c.shellIndex === 0)).toHaveLength(2);
    expect(coords.filter((c) => c.shellIndex === 1)).toHaveLength(8);
    expect(coords.filter((c) => c.shellIndex === 2)).toHaveLength(8);
    expect(coords.filter((c) => c.shellIndex === 3)).toHaveLength(2);

    for (const c of coords) {
      expect(Math.hypot(c.x - 190, c.y - 190)).toBeCloseTo(c.radius, 9);
    }

    const mg2Plus = { protons: 12, neutrons: 12, electrons: 10 };
    const mgAnalysis = analyzeAtom(mg2Plus);
    expect(mgAnalysis.ionNotation).toBe('Mg2+');
    expect(getAtomStabilityHintZh(mgAnalysis).isOctetOrFullOuterShell).toBe(true);

    const mgCheck = evaluateAtomIonChallenge(mg2Plus, {
      id: 'mg2',
      titleZh: '鎂離子',
      protons: 12,
      expectedCharge: 2,
    });
    expect(mgCheck.isCompleted).toBe(true);

    const c12 = { protons: 6, neutrons: 6, electrons: 6 };
    const c14 = { protons: 6, neutrons: 8, electrons: 6 };
    expect(compareIsotopes(c12, c14).areIsotopes).toBe(true);

    const zeroProtons = analyzeAtom({ protons: 0, neutrons: 1, electrons: 0 });
    expect(zeroProtons.state.kind).toBe('invalid');
    expect(getAtomStabilityHintZh(zeroProtons).isOctetOrFullOuterShell).toBe(false);
  });
});

it('changing voltage and pausing never rescale previously collected gas', () => {
  const first = advanceElectrolysis({elapsedSec:0,voltSeconds:0},4,6,true);
  const mixed = advanceElectrolysis(first,2,12,true);
  expect(advanceElectrolysis(mixed,2,0,true)).toEqual(mixed);
  expect(advanceElectrolysis(mixed,2,9,false)).toEqual(mixed);
  const gas = computeWaterElectrolysis({...mixed,initialWaterMassG:18.015,voltageV:0,electrolyteAdded:false});
  expect(gas.cathodeVolumeMl).toBeCloseTo(48*0.0025/18.015*24500,1);
  expect(gas.anodeVolumeMl).toBeCloseTo(gas.cathodeVolumeMl/2);
});
