import { describe, expect, it } from 'vitest';
import { computeStrongAcidBaseNeutralization } from '../../src/engines/chemistryEngine';
import {
  CONDUCTIVITY_SPECIMENS,
  buildThiosulfatePlotDataPoint,
  evaluateChromateEquilibrium,
  evaluateConductivitySpecimen,
  evaluateH2O2Catalysis,
  evaluateMarbleHClReaction,
  evaluateNeutralizationExperiment,
  evaluateNo2N2o4Equilibrium,
  evaluateThiosulfateObscuration,
  simulateEquilibriumRateCurve,
} from '../../src/modules/M08_ReactionRateEquilibrium/m08Engine';

import { createInitialM08MissionState, evaluateM08Mission } from '../../src/modules/M08_ReactionRateEquilibrium/m08Missions';

describe('m08Engine', () => {
  it('preserves charge and distinguishes one mL on either side of equivalence', () => {
    for (const baseVolumeMl of [19,20,21]) {
      const {ionCounts} = evaluateNeutralizationExperiment({acidVolumeMl:20,baseVolumeMl});
      expect(ionCounts.netCharge).toBe(0);
      expect(ionCounts.hPlus - ionCounts.ohMinus).toBe(20 - baseVolumeMl);
    }
  });

  it('records the exact threshold at every slider temperature', () => {
    for(let temperatureC = 15; temperatureC <= 65; temperatureC++) {
      const {obscureTimeS} = evaluateThiosulfateObscuration({temperatureC,elapsedTimeS:0});
      expect(evaluateThiosulfateObscuration({temperatureC,elapsedTimeS:obscureTimeS}).isCrossObscured).toBe(true);
      expect(buildThiosulfatePlotDataPoint('sample',temperatureC,obscureTimeS).t).toBe(temperatureC);
    }
  });

  it('rejects a third point with inconsistent reciprocal time', () => {
    const state = createInitialM08MissionState();
    state.t2RateTrendChoice = 'higher_temp_faster';
    state.t2Trials = [20,40,60].map(temperatureC => ({
      id:String(temperatureC), temperatureC, timeS:10, reciprocalRatePerS:temperatureC === 60 ? 0 : 0.1
    }));
    expect(evaluateM08Mission('M08-T2',state).passed).toBe(false);
  });
  it('classifies electrolytes, weak electrolytes, non-electrolytes, and solid NaCl while maintaining strict electroneutrality', () => {
    for (const spec of CONDUCTIVITY_SPECIMENS) {
      const res = evaluateConductivitySpecimen(spec.id, true);
      expect(res.isElectricallyNeutral).toBe(true);
      expect(res.netCharge).toBe(0);
    }

    const hcl = evaluateConductivitySpecimen('hcl_aq', true);
    expect(hcl.conductsElectricity).toBe(true);
    expect(hcl.bulbBrightness).toBe('bright');
    expect(hcl.phAnalysis?.litmus?.colorKey).toBe('red');

    const naoh = evaluateConductivitySpecimen('naoh_aq', true);
    expect(naoh.conductsElectricity).toBe(true);
    expect(naoh.bulbBrightness).toBe('bright');
    expect(naoh.phAnalysis?.litmus?.colorKey).toBe('blue');

    const acetic = evaluateConductivitySpecimen('ch3cooh_aq', true);
    expect(acetic.conductsElectricity).toBe(true);
    expect(acetic.bulbBrightness).toBe('dim');

    const cacl2 = evaluateConductivitySpecimen('cacl2_aq', true);
    expect(cacl2.spec.cationCount).toBe(4);
    expect(cacl2.spec.anionCount).toBe(8);
    expect(cacl2.netCharge).toBe(0);

    const sugar = evaluateConductivitySpecimen('sugar_aq', true);
    expect(sugar.conductsElectricity).toBe(false);
    expect(sugar.bulbBrightness).toBe('off');

    const solidSalt = evaluateConductivitySpecimen('nacl_solid', true);
    expect(solidSalt.spec.isElectrolyte).toBe(true);
    expect(solidSalt.conductsElectricity).toBe(false);
    expect(solidSalt.bulbBrightness).toBe('off');
    expect(solidSalt.phDisplayState.kind).toBe('unmodeled');

    const powerOff = evaluateConductivitySpecimen('nacl_aq', false);
    expect(powerOff.conductsElectricity).toBe(false);
    expect(powerOff.conductivityState.kind).toBe('paused_condition');
  });

  it('models HCl + NaOH neutralization pH, indicator colors, peak exothermic temperature, charge balance, and salt crystallization', () => {
    const start = evaluateNeutralizationExperiment({
      acidVolumeMl: 20,
      baseVolumeMl: 0,
      ambientTempC: 25,
    });
    expect(start.isValid).toBe(true);
    expect(start.thermal.phAnalysis.pH).toBeLessThan(1);
    expect(start.thermal.phAnalysis.phenolphthalein?.colorKey).toBe('colorless');
    expect(start.ionCounts.netCharge).toBe(0);

    const eq = evaluateNeutralizationExperiment({
      acidVolumeMl: 20,
      baseVolumeMl: 20,
      ambientTempC: 25,
      isEvaporated: true,
    });
    expect(eq.isValid).toBe(true);
    expect(eq.thermal.isAtEquivalence).toBe(true);
    expect(eq.thermal.phAnalysis.pH).toBeCloseTo(7, 4);
    expect(eq.thermal.phAnalysis.universal?.colorKey).toBe('green');
    expect(eq.thermal.temperatureRiseC).toBeGreaterThan(5);
    expect(eq.ionCounts.hPlus).toBe(0);
    expect(eq.ionCounts.ohMinus).toBe(0);
    expect(eq.ionCounts.netCharge).toBe(0);
    expect(eq.hasSaltCrystal).toBe(true);

    // 過量加入冷的 NaOH 後，總熱量不再增加而總體積變大，溫度略低於中和最高點
    const excess = evaluateNeutralizationExperiment({
      acidVolumeMl: 20,
      baseVolumeMl: 40,
      ambientTempC: 25,
    });
    expect(excess.thermal.phAnalysis.pH).toBeGreaterThan(12);
    expect(excess.thermal.phAnalysis.phenolphthalein?.colorKey).toBe('magenta');
    expect(excess.thermal.solutionTempC).toBeLessThan(eq.thermal.solutionTempC);
    expect(excess.ionCounts.netCharge).toBe(0);

    const invalid = computeStrongAcidBaseNeutralization({
      acidVolumeMl: -5,
      acidMolarity: 1,
      baseVolumeMl: 10,
      baseMolarity: 1,
    });
    expect(invalid.isValid).toBe(false);
    expect(invalid.temperatureState.kind).toBe('invalid');
  });

  it('models marble + HCl reaction rate by surface area and concentration with conserved final gas limit', () => {
    const block = evaluateMarbleHClReaction({
      particleForm: 'block',
      hclConcentrationM: 1.0,
      temperatureC: 25,
      elapsedTimeS: 10,
    });
    const granule = evaluateMarbleHClReaction({
      particleForm: 'granule',
      hclConcentrationM: 1.0,
      temperatureC: 25,
      elapsedTimeS: 10,
    });
    const powder = evaluateMarbleHClReaction({
      particleForm: 'powder',
      hclConcentrationM: 1.0,
      temperatureC: 25,
      elapsedTimeS: 10,
    });
    const highConc = evaluateMarbleHClReaction({
      particleForm: 'block',
      hclConcentrationM: 2.0,
      temperatureC: 25,
      elapsedTimeS: 10,
    });

    expect(powder.initialRateMlPerS).toBeGreaterThan(granule.initialRateMlPerS);
    expect(granule.initialRateMlPerS).toBeGreaterThan(block.initialRateMlPerS);
    expect(highConc.initialRateMlPerS).toBeCloseTo(block.initialRateMlPerS * 2, 6);
    expect(powder.gasVolumeMl).toBeGreaterThan(block.gasVolumeMl);
    expect(powder.maxGasVolumeMl).toBe(block.maxGasVolumeMl);

    const invalid = evaluateMarbleHClReaction({
      particleForm: 'block',
      hclConcentrationM: 0,
      temperatureC: 25,
      elapsedTimeS: 5,
    });
    expect(invalid.isValid).toBe(false);
    expect(invalid.gasState.kind).toBe('invalid');
  });

  it('models H2O2 decomposition with MnO2 catalyst lowering Ea without altering catalyst mass or total O2 yield', () => {
    const uncatalyzed = evaluateH2O2Catalysis({
      hasCatalyst: false,
      concentrationPct: 6,
      elapsedTimeS: 15,
    });
    const catalyzed = evaluateH2O2Catalysis({
      hasCatalyst: true,
      catalystMassG: 1.5,
      concentrationPct: 6,
      elapsedTimeS: 15,
    });

    expect(catalyzed.activationEnergyRelative).toBeLessThan(
      uncatalyzed.activationEnergyRelative,
    );
    expect(catalyzed.effectiveCollisionPercent).toBeGreaterThan(
      uncatalyzed.effectiveCollisionPercent,
    );
    expect(catalyzed.oxygenVolumeMl).toBeGreaterThan(uncatalyzed.oxygenVolumeMl);
    expect(catalyzed.maxOxygenVolumeMl).toBe(uncatalyzed.maxOxygenVolumeMl);
    expect(catalyzed.catalystMassBeforeG).toBe(1.5);
    expect(catalyzed.catalystMassAfterG).toBe(1.5);
  });

  it('models Na2S2O3 + HCl cross obscuration and increasing 1/t rate with temperature', () => {
    const t20 = evaluateThiosulfateObscuration({ temperatureC: 20, elapsedTimeS: 0 });
    const t35 = evaluateThiosulfateObscuration({ temperatureC: 35, elapsedTimeS: 0 });
    const t50 = evaluateThiosulfateObscuration({ temperatureC: 50, elapsedTimeS: 0 });

    expect(t50.obscureTimeS).toBeLessThan(t35.obscureTimeS);
    expect(t35.obscureTimeS).toBeLessThan(t20.obscureTimeS);
    expect(t50.reciprocalRatePerS).toBeGreaterThan(t35.reciprocalRatePerS);
    expect(t35.reciprocalRatePerS).toBeGreaterThan(t20.reciprocalRatePerS);
    expect(t50.effectiveCollisionPercent).toBeGreaterThan(t20.effectiveCollisionPercent);

    const obscured = evaluateThiosulfateObscuration({
      temperatureC: 40,
      elapsedTimeS: 20,
    });
    expect(obscured.isCrossObscured).toBe(true);
    expect(obscured.crossVisibility01).toBeLessThan(0.1);

    const pt = buildThiosulfatePlotDataPoint('pt-1', 40, obscured.obscureTimeS);
    expect(pt.t).toBe(40);
    expect(pt.series.reciprocalRate).toMatchObject({
      kind: 'value',
    });

    const invalid = evaluateThiosulfateObscuration({
      temperatureC: -300,
      elapsedTimeS: 0,
    });
    expect(invalid.isValid).toBe(false);
    expect(invalid.obscureTimeState.kind).toBe('invalid');
  });

  it('models chromate/dichromate and N2O4/NO2 reversible equilibrium shifts and rate convergence', () => {
    const addAcid = evaluateChromateEquilibrium({ acidBaseShift: 3 });
    expect(addAcid.shiftDirection).toBe('forward');
    expect(addAcid.colorNameZh).toBe('橘紅色');

    const addBase = evaluateChromateEquilibrium({ acidBaseShift: -3 });
    expect(addBase.shiftDirection).toBe('reverse');
    expect(addBase.colorNameZh).toBe('黃色');

    const hotNo2 = evaluateNo2N2o4Equilibrium(60);
    const coldNo2 = evaluateNo2N2o4Equilibrium(5);
    expect(hotNo2.shiftDirection).toBe('forward');
    expect(hotNo2.forwardRatio01).toBeGreaterThan(coldNo2.forwardRatio01);

    const curve = simulateEquilibriumRateCurve('forward', 12);
    const first = curve[0];
    const perturbed = curve.find((p) => p.timeS > 2.0)!;
    const last = curve[curve.length - 1];
    expect(first.rf).toBe(first.rr);
    expect(perturbed.rf).toBeGreaterThan(perturbed.rr);
    expect(Math.abs(last.rf - last.rr)).toBeLessThan(0.02);
  });
});

it('separates the phenolphthalein endpoint from equal amounts at one-drop resolution', () => {
  for (const baseVolumeMl of [19.95,20,20.05]) {
    const {thermal} = evaluateNeutralizationExperiment({acidVolumeMl:20,baseVolumeMl})
    expect(thermal.isAtEquivalence).toBe(baseVolumeMl===20)
    expect(thermal.phAnalysis.phenolphthalein?.colorKey==='colorless').toBe(baseVolumeMl<=20)
    expect(thermal.phAnalysis.pH).toBeCloseTo(baseVolumeMl===20?7:baseVolumeMl<20?2.903:11.096,2)
  }
})
