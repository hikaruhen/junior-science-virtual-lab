import { describe, expect, it } from 'vitest';
import {
  GRADE_BANDS,
  MODULE_REGISTRY,
  createDefaultEphemeralState,
  createDefaultPlayIntentState,
  createDefaultProgressState,
  formatPhysicalState,
  getModuleById,
  getModulesByGradeBand,
  physicalInvalid,
  physicalPausedCondition,
  physicalRunning,
  physicalUnmodeled,
  physicalValue,
  type DataPoint,
  type FourLayerSimulationState,
  type MissionDefinition,
  type ModuleId,
  type SimulationConfigBase,
} from '../../src/types/simulation';

describe('Four-layer simulation state defaults', () => {
  it('defaults playIntent to paused (isPlaying: false) and neutral progress/ephemeral', () => {
    const playIntent = createDefaultPlayIntentState();
    const progress = createDefaultProgressState('M01-T1');
    const ephemeral = createDefaultEphemeralState();
    const config: SimulationConfigBase = {
      subExperimentId: 'M01-default',
      showMicroLens: true,
      showDataChart: true,
    };

    const state: FourLayerSimulationState<SimulationConfigBase> = {
      config,
      progress,
      playIntent,
      ephemeral,
    };

    expect(state.playIntent.isPlaying).toBe(false);
    expect(state.playIntent.speed).toBe(1);
    expect(state.playIntent.stepCounter).toBe(0);
    expect(state.playIntent.resetCounter).toBe(0);

    expect(state.progress.elapsedTime).toBe(0);
    expect(state.progress.stepCount).toBe(0);
    expect(state.progress.dataPoints).toEqual([]);
    expect(state.progress.completedMissionIds).toEqual([]);
    expect(state.progress.activeMissionId).toBe('M01-T1');

    expect(state.ephemeral.draggingTargetId).toBeNull();
    expect(state.ephemeral.hoverCoordinate).toBeNull();
    expect(state.ephemeral.openPanelId).toBeNull();
  });
});

describe('Five physical state variants & formatting', () => {
  it('preserves observable zero in value state and never masks it as unmodeled', () => {
    const zeroMass = physicalValue(0, { unit: 'g', precision: 2 });
    const formattedZero = formatPhysicalState(zeroMass);
    expect(formattedZero.kind).toBe('value');
    expect(formattedZero.text).toBe('0.00 g');

    const negativeZero = physicalValue(-0, { unit: 'm/s', precision: 1 });
    expect(formatPhysicalState(negativeZero).text).toBe('0.0 m/s');
  });

  it('formats paused_condition and invalid states with distinct labels and reasons', () => {
    const paused = physicalPausedCondition('尚未放入待測樣本');
    const formattedPaused = formatPhysicalState(paused);
    expect(formattedPaused.kind).toBe('paused_condition');
    expect(formattedPaused.text).toBe('暫停待命');
    expect(formattedPaused.reason).toBe('尚未放入待測樣本');

    const invalid = physicalInvalid('體積不得小於或等於 0');
    const formattedInvalid = formatPhysicalState(invalid);
    expect(formattedInvalid.kind).toBe('invalid');
    expect(formattedInvalid.text).toBe('物理不成立');
    expect(formattedInvalid.reason).toBe('體積不得小於或等於 0');
  });

  it('always displays unmodeled state as "—" with a short reason and never fakes 0', () => {
    const unmodeled = physicalUnmodeled('空氣阻力未納入本模型', { unit: 'N' });
    expect(unmodeled.display).toBe('—');

    const formatted = formatPhysicalState(unmodeled);
    expect(formatted.kind).toBe('unmodeled');
    expect(formatted.text).toBe('—');
    expect(formatted.text).not.toBe('0');
    expect(formatted.reason).toBe('空氣阻力未納入本模型');

    const fallback = formatPhysicalState(physicalUnmodeled('   '));
    expect(fallback.text).toBe('—');
    expect(fallback.reason).toBe('此效應未納入本模型');
  });

  it('formats running state with or without live numeric preview', () => {
    const waiting = formatPhysicalState(physicalRunning('等待觸發'));
    expect(waiting.kind).toBe('running');
    expect(waiting.text).toBe('等待觸發');

    const live = formatPhysicalState(
      physicalRunning('即時積分中', { previewValue: 4.5, unit: 'm/s', precision: 2 }),
    );
    expect(live.kind).toBe('running');
    expect(live.text).toBe('4.50 m/s');
    expect(live.reason).toBe('即時積分中');
  });
});

describe('DataPoint and MissionDefinition contracts', () => {
  it('supports mixed numeric and PhysicalState series values in DataPoint and evaluates missions', () => {
    const pt: DataPoint = {
      id: 'dp-1',
      t: 1.5,
      series: {
        mass: 24.5,
        airDrag: physicalUnmodeled('空氣阻力未納入本模型'),
      },
    };

    const mission: MissionDefinition<{ mass: number }> = {
      id: 'M01-TEST',
      moduleId: 'M01',
      order: 1,
      title: '質量檢查',
      prompt: '確認待測質量大於 20 g',
      targetSummary: 'M > 20 g',
      hints: ['使用上皿天平讀取總質量'],
      evaluate: (s) => ({
        passed: s.mass > 20,
        feedback: s.mass > 20 ? '達標' : '未達標',
      }),
    };

    expect(typeof pt.series.mass).toBe('number');
    expect((pt.series.airDrag as { kind: string }).kind).toBe('unmodeled');
    expect(mission.evaluate?.({ mass: 24.5 }).passed).toBe(true);
    expect(mission.evaluate?.({ mass: 10 }).passed).toBe(false);
  });
});

describe('M01–M13 module registry & pure science content guard', () => {
  it('contains all 13 modules partitioned cleanly into 8A (M01-M06), 8B (M07-M10), 9A (M11-M13)', () => {
    const expectedIds: ModuleId[] = [
      'M01',
      'M02',
      'M03',
      'M04',
      'M05',
      'M06',
      'M07',
      'M08',
      'M09',
      'M10',
      'M11',
      'M12',
      'M13',
    ];

    expect(MODULE_REGISTRY.map((m) => m.id)).toEqual(expectedIds);
    expect(GRADE_BANDS.map((b) => b.id)).toEqual(['8A', '8B', '9A']);

    expect(getModulesByGradeBand('8A').map((m) => m.id)).toEqual([
      'M01',
      'M02',
      'M03',
      'M04',
      'M05',
      'M06',
    ]);
    expect(getModulesByGradeBand('8B').map((m) => m.id)).toEqual([
      'M07',
      'M08',
      'M09',
      'M10',
    ]);
    expect(getModulesByGradeBand('9A').map((m) => m.id)).toEqual([
      'M11',
      'M12',
      'M13',
    ]);

    for (const id of expectedIds) {
      expect(getModuleById(id).id).toBe(id);
    }
  });

  it('restricts dark canvas exception strictly to M03, M04, and M13', () => {
    const darkModules = MODULE_REGISTRY.filter((m) => m.canvasTheme === 'dark-exception').map(
      (m) => m.id,
    );
    expect(darkModules).toEqual(['M03', 'M04', 'M13']);
  });

  it('contains zero textbook page numbers, chapter codes, or publisher names', () => {
    const forbiddenPattern =
      /(翰林|康軒|南一|龍騰|部編|課本|習作|頁碼|P\.\d+|p\.\d+|CH\d|第[一二三四五六七八九十\d]+章|2上|2下|3上|3下)/i;

    for (const entry of MODULE_REGISTRY) {
      const textsToCheck = [
        entry.title,
        entry.shortTitle,
        entry.summary,
        entry.macroSlotTitle,
        entry.macroSlotSummary,
        entry.microSlotTitle,
        entry.microSlotSummary,
        entry.dataSlotTitle,
        entry.dataSlotSummary,
        entry.canvasThemeNote ?? '',
        ...entry.sharedInstruments,
        ...entry.missionPreviews.flatMap((m) => [m.title, m.prompt]),
      ];

      for (const text of textsToCheck) {
        expect(text).not.toMatch(forbiddenPattern);
      }
    }
  });
});
