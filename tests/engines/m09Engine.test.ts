import { describe, expect, it } from 'vitest';
import {
  DRY_DISTILLATION_SAMPLES,
  ESTER_MATRIX,
  MICELLE_MIN_AGITATION,
  MICELLE_THRESHOLD_PCT,
  SALTING_OUT_THRESHOLD_ML,
  computeDryDistillationState,
  computeEsterificationState,
  computeMicelleCleaningState,
  computeOrganicWaterMixing,
  computePolymerHeatingState,
  computeSaltingOutState,
  computeSaponificationState,
  evaluateDryDistillationClassification,
  getEsterProduct,
} from '../../src/modules/M09_OrganicChemistry/m09Engine';

describe('M09 有機化學、聚合物與清潔劑純模型 (m09Engine)', () => {
  describe('1. 乾餾鑑別有機物與無機物', () => {
    it('竹筷、糖粉與麵粉在鋁箔包覆乾餾後應產生可燃白煙、酸性液體（藍試紙變紅）與黑色炭渣', () => {
      const organicIds = ['bamboo_chopstick', 'powdered_sugar', 'flour'] as const;

      for (const sampleId of organicIds) {
        const res = computeDryDistillationState({
          sampleId,
          isFoilWrapped: true,
          temperatureC: 300,
          igniteSmoke: true,
          testLitmus: true,
        });

        expect(res.reactionState.kind).toBe('value');
        expect(res.isDecomposed).toBe(true);
        expect(res.whiteSmokeProduced).toBe(true);
        expect(res.smokeCombustible).toBe(true);
        expect(res.smokeFlameLit).toBe(true);
        expect(res.liquidProduct).toBe('tar_and_acetic_acid');
        expect(res.blueLitmusColor).toBe('red');
        expect(res.litmusState.kind).toBe('value');
        expect(res.liquidPh).not.toBeNull();
        expect(res.liquidPh!).toBeLessThan(7);
        expect(res.solidResidue).toBe('black_carbon');
        expect(res.carbonized).toBe(true);
        expect(res.organicConclusion).toBe('organic');
      }
    });

    it('食鹽在鋁箔乾餾後應無白煙、無焦油酸性液體且外觀不變（無機物）', () => {
      const saltRes = computeDryDistillationState({
        sampleId: 'table_salt',
        isFoilWrapped: true,
        temperatureC: 320,
        igniteSmoke: true,
        testLitmus: true,
      });

      expect(saltRes.isDecomposed).toBe(false);
      expect(saltRes.whiteSmokeProduced).toBe(false);
      expect(saltRes.smokeCombustible).toBe(false);
      expect(saltRes.smokeFlameLit).toBe(false);
      expect(saltRes.liquidProduct).toBe('none');
      expect(saltRes.blueLitmusColor).toBe('blue');
      expect(saltRes.litmusState.kind).toBe('paused_condition');
      expect(saltRes.solidResidue).toBe('unchanged');
      expect(saltRes.carbonized).toBe(false);
      expect(saltRes.organicConclusion).toBe('inorganic');
    });

    it('加熱溫度不足應回傳 paused_condition，未包鋁箔直接燃燒應區別於隔絕空氣乾餾', () => {
      const roomTemp = computeDryDistillationState({
        sampleId: 'bamboo_chopstick',
        isFoilWrapped: true,
        temperatureC: 25,
      });
      expect(roomTemp.reactionState.kind).toBe('paused_condition');
      expect(roomTemp.carbonized).toBe(false);

      const openFlame = computeDryDistillationState({
        sampleId: 'bamboo_chopstick',
        isFoilWrapped: false,
        temperatureC: 320,
        testLitmus: true,
      });
      expect(openFlame.processMode).toBe('open_combustion');
      expect(openFlame.liquidProduct).toBe('oxidized_vapor_escaped');
      expect(openFlame.litmusState.kind).toBe('paused_condition');
      expect(openFlame.solidResidue).toBe('gray_ash');
    });

    it('未知粉末 A/B/C 應對應正確的有機／無機分類與判分回饋', () => {
      expect(DRY_DISTILLATION_SAMPLES.filter((s) => s.isUnknown)).toHaveLength(3);

      const evalA = evaluateDryDistillationClassification('unknown_a', true);
      const evalB = evaluateDryDistillationClassification('unknown_b', false);
      const evalC = evaluateDryDistillationClassification('unknown_c', true);

      expect(evalA.isCorrect).toBe(true);
      expect(evalB.isCorrect).toBe(true);
      expect(evalC.isCorrect).toBe(true);
      expect(evaluateDryDistillationClassification('unknown_b', true).isCorrect).toBe(
        false,
      );
    });
  });

  describe('2. 常見有機物（汽油／甘油／香蕉油）水中性質對照', () => {
    it('汽油與香蕉油應難溶於水且密度小於水浮於上層；甘油應與水互溶不分層', () => {
      const gasoline = computeOrganicWaterMixing('gasoline', true);
      expect(gasoline.isMiscibleInWater).toBe(false);
      expect(gasoline.compound.densityGCm3).toBeLessThan(1);
      expect(gasoline.layering).toBe('floats_upper');

      const bananaOil = computeOrganicWaterMixing('banana_oil', true);
      expect(bananaOil.isMiscibleInWater).toBe(false);
      expect(bananaOil.compound.densityGCm3).toBeLessThan(1);
      expect(bananaOil.layering).toBe('floats_upper');

      const glycerolUnstirred = computeOrganicWaterMixing('glycerol', false);
      expect(glycerolUnstirred.isMiscibleInWater).toBe(true);
      expect(glycerolUnstirred.compound.densityGCm3).toBeGreaterThan(1);
      expect(glycerolUnstirred.layering).toBe('sinks_before_mixing');

      const glycerolStirred = computeOrganicWaterMixing('glycerol', true);
      expect(glycerolStirred.layering).toBe('miscible_single_phase');
    });
  });

  describe('3. 醇酸水浴酯化合成矩陣', () => {
    it('應完整支援 4 種醇 × 有機酸組合產物，且酯類密度小於水浮於上層', () => {
      expect(ESTER_MATRIX).toHaveLength(4);

      const expectedCases = [
        {
          alcoholId: 'ethanol' as const,
          acidId: 'acetic_acid' as const,
          nameZh: '乙酸乙酯',
          aromaKeywordZh: '甜果香',
        },
        {
          alcoholId: 'pentanol' as const,
          acidId: 'acetic_acid' as const,
          nameZh: '乙酸戊酯',
          aromaKeywordZh: '香蕉香',
        },
        {
          alcoholId: 'ethanol' as const,
          acidId: 'butyric_acid' as const,
          nameZh: '丁酸乙酯',
          aromaKeywordZh: '鳳梨香',
        },
        {
          alcoholId: 'pentanol' as const,
          acidId: 'butyric_acid' as const,
          nameZh: '丁酸戊酯',
          aromaKeywordZh: '杏桃香',
        },
      ];

      for (const item of expectedCases) {
        const esterSpec = getEsterProduct(item.alcoholId, item.acidId);
        expect(esterSpec.nameZh).toBe(item.nameZh);
        expect(esterSpec.aromaKeywordZh).toBe(item.aromaKeywordZh);
        expect(esterSpec.densityGCm3).toBeLessThan(1);

        const res = computeEsterificationState({
          alcoholId: item.alcoholId,
          acidId: item.acidId,
          hasSulfuricAcidCatalyst: true,
          waterBathTempC: 70,
          pouredIntoWater: true,
        });
        expect(res.reactionState.kind).toBe('value');
        expect(res.esterSynthesized).toBe(true);
        expect(res.isOptimalTempRange).toBe(true);
        expect(res.floatsOnWater).toBe(true);
        expect(res.upperLayerNameZh).toContain(item.nameZh);
      }
    });

    it('未加濃硫酸催化劑或水浴加熱未達 60°C 應回傳 paused_condition，溫度不合法應回傳 invalid', () => {
      const noCatalyst = computeEsterificationState({
        alcoholId: 'pentanol',
        acidId: 'acetic_acid',
        hasSulfuricAcidCatalyst: false,
        waterBathTempC: 70,
      });
      expect(noCatalyst.reactionState.kind).toBe('paused_condition');
      expect(noCatalyst.esterSynthesized).toBe(false);

      const unheated = computeEsterificationState({
        alcoholId: 'ethanol',
        acidId: 'butyric_acid',
        hasSulfuricAcidCatalyst: true,
        waterBathTempC: 25,
      });
      expect(unheated.reactionState.kind).toBe('paused_condition');
      expect(unheated.esterSynthesized).toBe(false);

      const noReactants = computeEsterificationState({
        alcoholId: null,
        acidId: 'acetic_acid',
        hasSulfuricAcidCatalyst: true,
        waterBathTempC: 70,
      });
      expect(noReactants.reactionState.kind).toBe('paused_condition');

      const invalidTemp = computeEsterificationState({
        alcoholId: 'ethanol',
        acidId: 'acetic_acid',
        hasSulfuricAcidCatalyst: true,
        waterBathTempC: -10,
      });
      expect(invalidTemp.reactionState.kind).toBe('invalid');
    });
  });

  describe('4. 聚合物鏈狀熱塑性 vs 網狀熱固性受熱行為', () => {
    it('鏈狀熱塑性塑膠（PE、PS）加熱至軟化點以上會軟化流動且可重塑', () => {
      const peCold = computePolymerHeatingState('pe', 25);
      expect(peCold.behaviorPhase).toBe('rigid_solid');
      expect(peCold.isMeltedOrSoftened).toBe(false);

      const peHot = computePolymerHeatingState('pe', 150);
      expect(peHot.behaviorPhase).toBe('softened_flowing');
      expect(peHot.isMeltedOrSoftened).toBe(true);
      expect(peHot.canSoftenAndRemold).toBe(true);
      expect(peHot.chainMobility01).toBeGreaterThan(0.5);

      const psHot = computePolymerHeatingState('ps', 140);
      expect(psHot.behaviorPhase).toBe('softened_flowing');
      expect(psHot.canSoftenAndRemold).toBe(true);
    });

    it('網狀熱固性塑膠（電木、尿素甲醛）加熱不軟化熔融，超高溫直接碳化', () => {
      const bakeliteMid = computePolymerHeatingState('bakelite', 180);
      expect(bakeliteMid.behaviorPhase).toBe('rigid_crosslinked');
      expect(bakeliteMid.isMeltedOrSoftened).toBe(false);
      expect(bakeliteMid.canSoftenAndRemold).toBe(false);
      expect(bakeliteMid.isCharred).toBe(false);
      expect(bakeliteMid.chainMobility01).toBeLessThan(0.15);

      const bakeliteChar = computePolymerHeatingState('bakelite', 310);
      expect(bakeliteChar.behaviorPhase).toBe('charred');
      expect(bakeliteChar.isMeltedOrSoftened).toBe(false);
      expect(bakeliteChar.isCharred).toBe(true);

      const ufChar = computePolymerHeatingState('urea_formaldehyde', 290);
      expect(ufChar.behaviorPhase).toBe('charred');
      expect(ufChar.canSoftenAndRemold).toBe(false);
    });
  });

  describe('5. 肥皂皂化、鹽析與微胞乳化去污門檻（供 T23 復用）', () => {
    it('皂化反應須同時滿足 NaOH 與加熱溫度 >= 55°C；酒精助溶能顯著提升轉化率', () => {
      const missingNaoh = computeSaponificationState({
        oilVolumeMl: 20,
        naohAdded: false,
        ethanolAdded: true,
        temperatureC: 75,
        stirringMinutes: 10,
      });
      expect(missingNaoh.reactionState.kind).toBe('paused_condition');

      const cold = computeSaponificationState({
        oilVolumeMl: 20,
        naohAdded: true,
        ethanolAdded: true,
        temperatureC: 30,
        stirringMinutes: 10,
      });
      expect(cold.reactionState.kind).toBe('paused_condition');

      const noEthanol = computeSaponificationState({
        oilVolumeMl: 20,
        naohAdded: true,
        ethanolAdded: false,
        temperatureC: 75,
        stirringMinutes: 10,
      });
      const withEthanol = computeSaponificationState({
        oilVolumeMl: 20,
        naohAdded: true,
        ethanolAdded: true,
        temperatureC: 75,
        stirringMinutes: 10,
      });
      expect(withEthanol.saponificationComplete).toBe(true);
      expect(withEthanol.yieldRatio01).toBeGreaterThan(noEthanol.yieldRatio01);
    });

    it('鹽析需先完成皂化且飽和食鹽水量達門檻才會析出浮於上層', () => {
      const notReady = computeSaltingOutState({
        saponifiedMixtureReady: false,
        saturatedBrineAddedMl: 40,
      });
      expect(notReady.saltingOutState.kind).toBe('paused_condition');

      const insufficientBrine = computeSaltingOutState({
        saponifiedMixtureReady: true,
        saturatedBrineAddedMl: SALTING_OUT_THRESHOLD_ML - 10,
      });
      expect(insufficientBrine.soapPrecipitated).toBe(false);

      const precipitated = computeSaltingOutState({
        saponifiedMixtureReady: true,
        saturatedBrineAddedMl: SALTING_OUT_THRESHOLD_ML,
      });
      expect(precipitated.soapPrecipitated).toBe(true);
      expect(precipitated.soapLayerPosition).toBe('upper');
      expect(precipitated.glycerolLayerPosition).toBe('lower');
    });

    it('微胞乳化去污：無肥皂為可觀察零值 0%，達濃度與攪動門檻後親油端朝油、親水端朝水完成乳化', () => {
      const zeroSoap = computeMicelleCleaningState({
        surfactantConcentrationPct: 0,
        agitationLevel01: 0.8,
      });
      expect(zeroSoap.cleaningState.kind).toBe('value');
      if (zeroSoap.cleaningState.kind === 'value') {
        expect(zeroSoap.cleaningState.value).toBe(0);
      }
      expect(zeroSoap.emulsificationPhase).toBe('oil_water_separated');

      const belowCmc = computeMicelleCleaningState({
        surfactantConcentrationPct: MICELLE_THRESHOLD_PCT - 5,
        agitationLevel01: 0.6,
      });
      expect(belowCmc.emulsificationPhase).toBe('partial_adsorption');
      expect(belowCmc.oilRemovedRatio01).toBeLessThan(0.5);

      const lowAgitation = computeMicelleCleaningState({
        surfactantConcentrationPct: 50,
        agitationLevel01: MICELLE_MIN_AGITATION - 0.1,
      });
      expect(lowAgitation.emulsificationPhase).toBe('partial_adsorption');

      const emulsified = computeMicelleCleaningState({
        surfactantConcentrationPct: 60,
        agitationLevel01: 0.8,
      });
      expect(emulsified.emulsificationPhase).toBe('emulsified_micelles');
      expect(emulsified.oilRemovedRatio01).toBeGreaterThan(0.8);
      expect(emulsified.hydrophobicTailTarget).toBe('oil_droplet');
      expect(emulsified.hydrophilicHeadTarget).toBe('water');
    });
  });
});
