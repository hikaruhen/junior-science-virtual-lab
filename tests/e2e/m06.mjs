import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const projectRoot = fileURLToPath(new URL('../../', import.meta.url));
const screenshotDir = path.join(projectRoot, 'tests/e2e/screenshots');
const screenshots = [];
const errors = [];
const forbidden =
  /(翰林|康軒|南一|龍騰|部編|課本|習作|頁碼|p\.\d+|CH\d|第[一二三四五六七八九十\d]+章|2上|2下|3上|3下)/i;
const atom = 'm06-subtab-sub2_atom_builder';
const periodic = 'm06-subtab-sub3_periodic_molecules';

async function inspect(page, name) {
  const size = page.viewportSize();
  const file = 'm06-' + size.width + 'x' + size.height + '-' + name + '.png';
  const audit = await page.evaluate(() => {
    const violations = [];
    for (const el of document.querySelectorAll('button,[role=button],input,select,a[href]')) {
      const { width, height } = el.getBoundingClientRect();
      if (!el.getClientRects().length || getComputedStyle(el).visibility === 'hidden') continue;
      if (width < 43.9 || height < 43.9) {
        violations.push([el.getAttribute('data-testid') || el.textContent.slice(0, 25), width, height]);
      }
    }
    return {
      violations,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      body: document.body.innerText,
    };
  });
  await page.screenshot({ path: path.join(screenshotDir, file), animations: 'disabled' });
  screenshots.push(file);
  if (audit.violations.length) errors.push([file, 'touch targets', audit.violations]);
  if (audit.overflow > 1) errors.push([file, 'overflow', audit.overflow]);
  assert.doesNotMatch(audit.body, forbidden, file);
}

async function drag(page, touch, tray, nucleus) {
  if (!touch) {
    await tray.dragTo(nucleus);
    return;
  }
  const center = async (locator) => {
    const { x, y, width, height } = await locator.boundingBox();
    return { x: x + width / 2, y: y + height / 2 };
  };
  const from = await center(tray);
  const to = await center(nucleus);
  const session = await page.context().newCDPSession(page);
  const dispatch = (type, ...touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints });
  await dispatch('touchStart', from);
  // A two-frame fling makes Chromium suppress the following tap. Simulate a deliberate drag.
  for (let i = 1; i <= 10; i++) {
    await dispatch('touchMove', {
      x: from.x + ((to.x - from.x) * i) / 10,
      y: from.y + ((to.y - from.y) * i) / 10,
    });
    await page.waitForTimeout(32);
  }
  await page.waitForTimeout(120);
  await dispatch('touchEnd');
  await session.detach();
}

async function verify(browser, url, width, height) {
  const touch = width !== 1280;
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: touch });
  page.setDefaultTimeout(4500);
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push([width, msg.text()]);
  });
  page.on('pageerror', (err) => errors.push([width, err.message]));
  page.on('response', (res) => {
    if (res.status() >= 400) errors.push([width, res.status(), res.url()]);
  });
  const id = (key) => page.getByTestId(key);
  async function press(...keys) {
    for (const key of keys) await id(key)[touch ? 'tap' : 'click']();
  }
  const check = async (key, pattern) => assert.match(await id(key).innerText(), pattern, key);
  async function submit(n, passed) {
    await press('drawer-tab-mission', 'mission-card-M06-T' + n, 'm06-mission-check-M06-T' + n);
    const feedback = await id('m06-mission-feedback').innerText();
    assert.equal(feedback.includes('過關'), passed, feedback);
    const completed = passed ? n : n - 1;
    await check('m06-mission-progress-badge', new RegExp(completed + ' / 3'));
    if (n === 3 && passed) await inspect(page, 'mission');
    await press('right-drawer-close');
    await id('mission-panel').waitFor({ state: 'hidden' });
  }

  if (touch) {
    await page.goto(url + '?unit=M06&sub=1');
  } else {
    await page.goto(url);
    await press('unit-catalog-toggle', 'module-tab-M06');
  }
  await id('m06-sub1-root').waitFor();
  assert.equal(await id('macro-canvas-stage').getAttribute('data-canvas-theme'), 'light');
  await inspect(page, 'samples');
  await press('m06-sub1-tab-decomposition', 'm06-decomp-water');
  assert.equal(await id('playback-toggle').getAttribute('aria-pressed'), 'false');
  await press('playback-toggle');
  for (const [pole, direction] of [['positive', 'normal'], ['negative', 'reverse']]) {
    const lead = id('m06-flow-' + pole).locator('.m6-charge-flow');
    assert.equal(await lead.evaluate((line) => line.style.animationDirection), direction);
  }
  await inspect(page, 'electrolysis');
  await press('playback-toggle');
  const water = page.locator('svg[aria-label^="水電解"]');
  await id('m06-water-test-cathode').and(page.locator(':enabled')).waitFor();
  const volumes = async () => (await water.textContent()).match(/[0-9.]+ mL/g);
  const beforeStep = parseFloat((await volumes())[0]);
  await press('playback-step');
  await page.waitForFunction((before) => {
    const svg = document.querySelector('[data-testid="m06-flow-positive"]');
    const gas = [...document.querySelectorAll('svg text')].find((t) => t.textContent.includes(' mL'));
    return !svg && gas && parseFloat(gas.textContent.match(/[0-9.]+ mL/)[0]) > before;
  }, beforeStep);
  const collected = await volumes();
  assert.ok(collected && parseFloat(collected[0]) > 0);
  assert.equal(await page.locator('[data-testid^="m06-water-voltage-"]').count(), 0);
  assert.match(await water.textContent(), /9 V/);
  await press('m06-water-test-cathode', 'm06-water-test-anode');
  assert.deepEqual(await volumes(), collected);
  await inspect(page, 'water');
  await press('m06-decomp-hgo', 'playback-step');
  assert.ok(await id('m06-hgo-splint-test').isDisabled());
  await press('m06-hgo-heater-toggle', 'playback-step', 'm06-hgo-splint-test');
  const wick = await page.locator('.m6-oxide-stage svg').evaluate(svg => {
    const point = new DOMPoint(181, 205).matrixTransform(svg.getScreenCTM());
    return document.elementFromPoint(point.x, point.y)?.closest('button')?.dataset.testid;
  });
  assert.equal(wick, 'm06-hgo-heater-toggle');
  await inspect(page, 'hgo');
  await press('m06-hgo-heater-toggle');
  assert.equal(await id('m06-hgo-heater-toggle').getAttribute('aria-pressed'), 'false');
  await press('m06-subtab-sub1_element_classification');
  if (!touch) await submit(1, false);
  const samples = [
    ['copper', 'metal'],
    ['iron', 'metal'],
    ['aluminum', 'metal'],
    ['silicon', 'metalloid'],
    ['sulfur', 'nonmetal'],
    ['graphite', 'nonmetal_conductive_exception'],
  ];

  // Use one instrument at a time. Each station has a fresh physical specimen.
  for (const view of ['luster', 'circuit', 'hammer']) {
    await press('m06-view-' + view);
    for (const [sample] of samples) {
      await press('m06-sample-' + sample);
      const control = 'm06-btn-' + view;
      if (view === 'circuit') assert.equal(await id(control).getAttribute('aria-pressed'), 'false');
      await press(control);
      if (view !== 'circuit') {
        await page.locator('[data-testid="' + control + '"][aria-busy="false"]').waitFor();
        if (sample === 'copper') await inspect(page, view + '-copper');
      }
      if (view === 'circuit') {
        assert.equal(await id(control).getAttribute('aria-pressed'), 'true');
        assert.equal(await id('m06-current').count(), sample === 'sulfur' ? 0 : 1);
        assert.equal(await id('m06-electrons').count(), 0);
      }
    }
    await inspect(page, view);
  }
  await press('m06-stretch-mode');
  for (const [sample, category] of samples) {
    await press('m06-sample-' + sample, 'm06-btn-stretch');
    assert.match(await page.locator('.m6-guide').innerText(), category === 'metal' ? /延性/ : /斷裂/);
  }
  await inspect(page, 'stretch');
  // Leaving the circuit opens it. Breaking graphite on the hammer bench must not
  // prevent testing a fresh graphite sample on the circuit bench.
  await press('m06-view-circuit');
  assert.equal(await id('m06-btn-circuit').getAttribute('aria-pressed'), 'false');
  await press('m06-sample-graphite', 'm06-btn-circuit');
  assert.equal(await id('m06-btn-circuit').getAttribute('aria-pressed'), 'true');
  await press('m06-electron-toggle');
  assert.equal(await id('m06-electrons').count(), 1);
  assert.equal(await id('m06-current').count(), 1);
  await inspect(page, 'electrons');
  await press('m06-clip-toggle');
  assert.equal(await id('m06-current').count(), 0);
  assert.equal(await id('m06-electrons').count(), 0);
  assert.equal(await id('m06-btn-circuit').getAttribute('aria-pressed'), 'false');
  await page.waitForTimeout(300);
  await inspect(page, 'clips');
  await press('m06-clip-toggle', 'm06-btn-circuit');
  assert.equal(await id('m06-current').count(), 1);
  await press('m06-view-classify');
  assert.equal(await page.locator('.m6-log .m6-fill').count(), 0);
  await press(atom, 'm06-subtab-sub1_element_classification');
  assert.equal(await page.locator('.m6-log tbody tr').count(), 6);
  assert.equal(await page.locator('.m6-log .m6-fill').count(), 0);
  if (!touch) await submit(1, false);
  for (const [sample, answer] of samples) {
    await press('m06-sample-' + sample);
    if (sample === 'graphite') {
      await press('m06-classify-metal');
      await check('m06-classification-feedback', /迷思|再想|不正確|再試/);
    }
    await press('m06-classify-' + answer);
    await check('m06-classification-feedback', /正確/);
  }
  await inspect(page, 'classify');
  await submit(1, true);
  await press(atom, 'm06-preset-Na', 'm06-proton-plus', 'm06-electron-minus');
  await check('m06-display-symbol', /^Mg$/);
  await check('m06-display-atomic-number', /^12$/);
  await check('m06-display-mass-number', /^24$/);
  await check('m06-net-charge-value', /\+2/);
  await inspect(page, 'atom');
  await press('m06-toggle-scale');
  assert.equal(await id('m06-toggle-scale').getAttribute('aria-pressed'), 'true');
  const wholeAtom = page.locator('svg[viewBox="0 0 520 350"]');
  const box = await wholeAtom.boundingBox();
  assert.ok(box.y + box.height <= height, 'whole atom fits the viewport');
  await inspect(page, 'scale');
  await page.getByRole('button', { name: '放大原子核', exact: true }).click();
  await page.getByRole('button', {name: '略過放大動畫'}).waitFor();
  await page.waitForTimeout(1800);
  await inspect(page, 'zoom');
  await wholeAtom.waitFor({state:'detached'});
  await check('m06-net-charge-value', /\+2/);
  await press('m06-toggle-history');
  for (const model of ['dalton', 'thomson', 'rutherford', 'chadwick']) {
    await press('m06-history-' + model);
    await press('m06-history-act');
    await inspect(page, model);
  }
  await press('m06-toggle-history');
  await check('m06-net-charge-value', /\+2/);
  if (!touch) await submit(2, false);
  await press('m06-preset-C12', 'm06-atom-compare-tab', 'm06-pin-snapshot-a');
  await press('m06-neutron-plus');
  await check('m06-display-mass-number', /^13$/);
  await drag(page, touch, id('m06-drag-neutron'), id('m06-nucleus-hit-zone'));
  await check('m06-display-mass-number', /^14$/);
  await press('m06-pin-snapshot-b');
  await check('m06-isotope-result', /互為同位素/);
  await inspect(page, 'isotopes');
  await submit(2, true);

  await press(periodic);
  for (const [symbol, count] of [
    ['Cl', 7],
    ['Ne', 8],
    ['Li', 1],
  ]) {
    await press('m06-ptable-el-' + symbol);
    await check('m06-ptable-valence-value', new RegExp(count + ' 個'));
  }
  await inspect(page, 'periodic');
  await press('m06-assign-group-1');
  await check('m06-unknown-assign-feedback', /正確/);
  await press('m06-sub3-view-alkali');
  for (const [symbol, rate] of [
    ['Li', 12],
    ['Na', 38],
    ['K', 85],
  ]) {
    await press('m06-alkali-select-' + symbol, 'm06-sub3-drop-metal');
    await check('m06-alkali-phenomenon-box', new RegExp(rate + '(?:[.]00)? mL/s'));
    if (symbol !== 'Li') {
      await page.waitForTimeout(1700);
      await inspect(page, 'alkali-' + symbol);
    }
  }
  await inspect(page, 'alkali');
  if (!touch) await submit(3, false);
  await press('m06-sub3-view-molecules');
  for (const target of ['H2O', 'CO2', 'O2', 'CH4', 'NaCl']) {
    await press('m06-mol-target-' + target);
    await id('m06-mol-model').waitFor();
    assert.equal(await id('m06-mol-target-' + target).getAttribute('aria-pressed'), 'true');
    if (target === 'H2O') {
      await drag(page, touch, id('m06-mol-model'), id('m06-container-drop'));
      await check('m06-container-panel', /2 份/);
      await page.waitForTimeout(300);
      await press('m06-container-guess-mixture');
      await check('m06-container-classification-result', /判斷正確.*混合物/);
    }
  }
  await inspect(page, 'molecules');
  await submit(3, true);
  await press('drawer-tab-mission');
  await check('m06-mission-progress-badge', /3 \/ 3/);
  await page.close();
  console.log('M06', width, height, 'complete', JSON.stringify(errors.slice(0, 3)));
}

const server = await preview({ root: projectRoot, preview: { host: '127.0.0.1', port: 0 } });
const browser = await chromium.launch({ channel: 'msedge' });
try {
  for (const [width, height] of [
    [1280, 720],
    [1024, 768],
    [768, 1024],
  ]) {
    await verify(browser, server.resolvedUrls.local[0], width, height);
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ status: 'PASS', screenshots }, null, 2));
} finally {
  await browser.close();
  server.httpServer.close();
}
