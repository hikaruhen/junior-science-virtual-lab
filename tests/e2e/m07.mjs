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

async function inspect(page, name) {
  const size = page.viewportSize();
  const file = 'm07-' + size.width + 'x' + size.height + '-' + name + '.png';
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

async function verify(browser, url, width, height) {
  const touch = width !== 1280;
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: touch });
  page.setDefaultTimeout(10000);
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

  const tab = (name) => 'm07-subtab-' + name;
  const shot = async (name) => inspect(page, name);
  const waitDone = async (key) => page.locator('[data-testid="' + key + '"][aria-busy="false"]').waitFor();
  async function submit(n, passed) {
    await press('drawer-tab-mission', 'mission-card-M07-T' + n, 'm07-mission-check-M07-T' + n);
    const feedback = await id('m07-mission-feedback').innerText();
    assert.equal(feedback.startsWith('過關'), passed, feedback);
    await check('m07-mission-progress-badge', new RegExp((passed ? n : n - 1) + ' / 3'));
    const box = await id('m07-mission-check-M07-T' + n).boundingBox();
    assert.ok(box && box.y >= 0 && box.y + box.height <= height, 'mission check visible');
    if (n === 3 && passed) await shot('mission');
    await press('right-drawer-close');
    await id('mission-panel').waitFor({ state: 'hidden' });
  }
  if (touch) await page.goto(url + '?unit=M07&sub=1');
  else {
    await page.goto(url);
    await press('unit-catalog-toggle', 'module-tab-M07');
  }
  await id('m07-mass-root').waitFor();
  assert.equal(await id('macro-canvas-stage').getAttribute('data-canvas-theme'), 'light');
  const mass = async (value) =>
    assert.equal((await id('m07-mass-reading').textContent()).trim(), value + ' g');
  await press('m07-mass-gas', 'm07-mass-closed');
  await mass('100.00');
  await shot('start');
  await press('m07-mass-open', 'm07-mass-record');
  await submit(1, false);
  await press('m07-mass-closed', 'm07-mass-record', 'playback-step');
  await page.locator('progress[value="5"]').waitFor();
  await press('m07-mass-open');
  await mass('99.90');
  await press('playback-toggle');
  await page.waitForFunction(() => document.querySelector('progress')?.value > 30);
  await shot('gas');
  await page.locator('progress[value="100"]').waitFor();
  await mass('98.00');
  await check('m07-mass-escaped', /2\.00 g/);
  await press('m07-mass-record');
  await submit(1, false);
  await press('m07-mass-closed');
  await mass('100.00');
  await press('m07-mass-record');
  await shot('closed');
  await submit(1, true);
  await press('m07-mass-atoms');
  await shot('atoms');
  await press('m07-mass-close', 'm07-mass-phenomena');
  await shot('phenomena');
  await press('m07-mass-close', 'm07-mass-solid', 'm07-mass-open', 'playback-step');
  await page.locator('progress[value="5"]').waitFor();
  await mass('100.00');
  await press('playback-toggle');
  await page.waitForFunction(() => document.querySelector('progress')?.value > 60);
  await mass('100.00');
  await shot('solid');
  await press('playback-reset', 'drawer-tab-mission');
  await check('m07-mission-progress-badge', /1 \/ 3/);
  await press('mission-card-M07-T2', 'm07-mission-jump-M07-T2', 'right-drawer-close');
  await id('m07-equation-0').waitFor();
  await shot('balance');
  const adjust = async (formula, n = 1) => {
    for (let i = 0; i < Math.abs(n); i++)
      await page
        .getByRole('button', { name: (n > 0 ? '增加 ' : '減少 ') + formula, exact: true })
        [touch ? 'tap' : 'click']();
  };
  await adjust('H2');
  await adjust('H2O');
  await check('m07-balance-status', /已是最簡/);
  await shot('water');
  await adjust('H2', 2);
  await adjust('O2');
  await adjust('H2O', 2);
  await check('m07-balance-status', /約分/);
  await adjust('H2', -2);
  await adjust('O2', -1);
  await adjust('H2O', -2);
  await submit(2, false);
  await press('m07-equation-1');
  await adjust('O2');
  await adjust('H2O');
  await check('m07-balance-status', /已是最簡/);
  await submit(2, true);
  await press('m07-equation-2');
  await adjust('H2', 2);
  await adjust('NH3');
  await check('m07-balance-status', /已是最簡/);
  await press('m07-equation-3');
  await adjust('Mg');
  await adjust('MgO');
  await check('m07-balance-status', /已是最簡/);
  await press('m07-equation-4');
  await adjust('HCl');
  await check('m07-balance-status', /已是最簡/);
  await shot('carbonate');
  await press(tab('sub3_redox'), 'm07-redox-tab-a');
  assert.ok(await id('m07-litmus-btn').isDisabled());
  await shot('heat');
  await press('m07-burn-btn', tab('sub2_balance'), tab('sub3_redox'));
  await waitDone('m07-burn-btn');
  assert.ok(await id('m07-litmus-btn').isDisabled());
  for (const symbol of ['Mg', 'Zn', 'Cu', 'S']) {
    await press('m07-sample-' + symbol);
    if (symbol === 'Mg') await page.getByRole('button', { name: '點燈芯加熱' })[touch ? 'tap' : 'click']();
    else await press('m07-burn-btn');
    if (symbol === 'Mg') {
      await page.waitForTimeout(950);
      await shot('burn');
    }
    await waitDone('m07-burn-btn');
    await press('m07-litmus-btn');
    await check('m07-redox-section-a', symbol === 'Mg' ? /變藍/ : symbol === 'S' ? /變紅/ : /難溶/);
  }
  await shot('litmus');
  await press('m07-redox-tab-b');
  for (const demo of ['mg_co2', 'c_cuo', 'c_fe2o3']) {
    await press('m07-redox-demo-' + demo, 'm07-run-redox-btn');
    await waitDone('m07-run-redox-btn');
    await shot(demo);
  }
  await press('m07-redox-tab-c');
  for (const sym of ['Zn', 'C', 'Mg', 'Cu']) await press('m07-order-chip-' + sym);
  assert.doesNotMatch(await id('m07-order-status').innerText(), /排序正確/);
  await submit(3, false);
  await press('m07-clear-order-btn');
  for (const sym of ['Mg', 'C', 'Zn', 'Cu']) await press('m07-order-chip-' + sym);
  await check('m07-order-status', /排序正確/);
  await shot('order');
  await submit(3, true);
  await page.close();
  console.log('M07', width, height, 'complete', JSON.stringify(errors.slice(0, 3)));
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
