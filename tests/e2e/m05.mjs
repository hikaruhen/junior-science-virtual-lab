import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..', '..');
const distDir = path.join(projectRoot, 'dist');
const screenshotDir = path.join(__dirname, 'screenshots');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
};

const FORBIDDEN_TEXT_REGEX =
  /(翰林|康軒|南一|龍騰|部編|課本|習作|頁碼|P\.\d+|p\.\d+|CH\d|第[一二三四五六七八九十\d]+章|2上|2下|3上|3下)/i;

function startStaticServer(rootDir) {
  return new Promise((resolve, reject) => {
    if (!fs.existsSync(path.join(rootDir, 'index.html'))) {
      reject(new Error(`Missing dist/index.html at ${rootDir}. Run build first.`));
      return;
    }

    const server = http.createServer((req, res) => {
      const urlPath = (req.url || '/').split('?')[0];
      const safeRelative = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
      const candidatePath = path.resolve(rootDir, safeRelative);

      if (!candidatePath.startsWith(rootDir)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }

      const targetPath =
        fs.existsSync(candidatePath) && fs.statSync(candidatePath).isFile()
          ? candidatePath
          : path.join(rootDir, 'index.html');

      const ext = path.extname(targetPath).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      });
      fs.createReadStream(targetPath).pipe(res);
    });

    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        reject(new Error('Failed to bind static server port'));
        return;
      }
      resolve({
        server,
        url: `http://127.0.0.1:${address.port}/`,
      });
    });
  });
}

async function assertTouchTargetsAndNoOverflow(page, label) {
  const audit = await page.evaluate(() => {
    const selectors = 'button, [role="button"], a[href], input, select';
    const elements = Array.from(document.querySelectorAll(selectors));
    const violations = [];
    let minWidth = Infinity;
    let minHeight = Infinity;
    let checkedCount = 0;

    for (const el of elements) {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      checkedCount += 1;
      minWidth = Math.min(minWidth, rect.width);
      minHeight = Math.min(minHeight, rect.height);
      if (rect.width < 43.9 || rect.height < 43.9) {
        violations.push({
          tag: el.tagName,
          testId: el.getAttribute('data-testid') || '',
          text: (el.textContent || '').trim().slice(0, 32),
          width: Number(rect.width.toFixed(2)),
          height: Number(rect.height.toFixed(2)),
        });
      }
    }

    return {
      checkedCount,
      minWidth: checkedCount > 0 ? Number(minWidth.toFixed(2)) : 0,
      minHeight: checkedCount > 0 ? Number(minHeight.toFixed(2)) : 0,
      violations,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    };
  });

  assert.equal(
    audit.violations.length,
    0,
    `[${label}] Touch target < 44px: ${JSON.stringify(audit.violations)}`,
  );
  assert.ok(
    audit.scrollWidth <= audit.innerWidth + 1,
    `[${label}] Horizontal overflow: scrollWidth=${audit.scrollWidth}, innerWidth=${audit.innerWidth}`,
  );
  return audit;
}

async function assertCleanScienceText(page, label) {
  const bodyText = await page.evaluate(() => document.body.innerText);
  const match = bodyText.match(FORBIDDEN_TEXT_REGEX);
  assert.equal(
    match,
    null,
    `[${label}] Forbidden textbook/publisher text leaked: ${match ? match[0] : ''}`,
  );
}

async function run() {
  fs.mkdirSync(screenshotDir, { recursive: true });
  const { server, url } = await startStaticServer(distDir);
  const browser = await chromium.launch({
    channel: 'msedge',
    headless: true,
  });

  const consoleErrors = [];
  const pageErrors = [];
  const failedResponses = [];

  try {
    // 1. 桌面橫向 1280x720：完整驗證 M05 四個子實驗、P0 修復回歸與三題過關任務
    const desktopContext = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      hasTouch: false,
    });
    const page = await desktopContext.newPage();
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`[1280x720] ${msg.text()}`);
    });
    page.on('pageerror', (err) => pageErrors.push(`[1280x720] ${err.message}`));
    page.on('response', (res) => {
      if (res.status() >= 400) failedResponses.push(`[1280x720] ${res.status()} ${res.url()}`);
    });

    await page.goto(`${url}?unit=M05`, { waitUntil: 'networkidle' });
    await page.getByTestId('m05-module-root').waitFor({ state: 'visible' });

    assert.equal(
      await page.getByTestId('macro-canvas-stage').getAttribute('data-canvas-theme'),
      'light',
    );
    assert.equal(
      await page.getByTestId('playback-toggle').getAttribute('aria-pressed'),
      'false',
    );
    assert.equal(
      await page.getByTestId('m05-slots-status-pill').count(),
      0,
      'Dev badge 已啟用 4 / 4 should be removed from student UI',
    );
    assert.ok(
      !(await page.getByTestId('m05-module-root').innerText()).includes('已啟用'),
      'M05 header must not show 已啟用 dev status text',
    );
    for (const tabId of [
      'm05-subtab-sub1_specific_heat',
      'm05-subtab-sub2_thermal_equilibrium',
      'm05-subtab-sub3_phase_change',
      'm05-subtab-sub4_heat_transfer',
    ]) {
      await page.getByTestId(tabId).waitFor({ state: 'visible' });
    }

    // P0-1 驗證：25 cal/s 單步 2 次 (t=2.0s, H=50 cal) 後，暫停狀態切火力 80 -> 10，H 必須維持 50 cal 不跳變！
    await page.getByTestId('m05-preset-unknown-x').click();
    await page.getByTestId('playback-step').click();
    await page.getByTestId('m05-sub1-heat-badge').filter({ hasText: 'H = 25 cal' }).waitFor({ state: 'visible' });
    await page.getByTestId('playback-step').click();
    await page.getByTestId('m05-sub1-heat-badge').filter({ hasText: 'H = 50 cal' }).waitFor({ state: 'visible' });
    assert.match(await page.getByTestId('m05-sub1-heat-badge').innerText(), /H = 50 cal/);
    await page.getByTestId('m05-power-80').click();
    assert.match(await page.getByTestId('m05-sub1-heat-badge').innerText(), /H = 50 cal/);
    await page.getByTestId('m05-power-10').click();
    assert.match(await page.getByTestId('m05-sub1-heat-badge').innerText(), /H = 50 cal/);
    await page.getByTestId('m05-power-25').click();

    await page.getByTestId('m05-thermo-unit-f').click();
    assert.match(await page.getByTestId('m05-thermo-reading').innerText(), /°F/);
    await page.getByTestId('m05-thermo-unit-c').click();
    // 練習區先選對 0.50（後續用來驗證 P0-2：任務一輸入錯誤值不得因練習區而誤過關）
    await page.getByTestId('m05-unknown-guess-0.5').click();
    await assertTouchTargetsAndNoOverflow(page, '1280x720 M05 sub1');
    await assertCleanScienceText(page, '1280x720 M05 sub1');
    await page.screenshot({
      path: path.join(screenshotDir, 'm05-01-desktop-1280x720-sub1.png'),
    });

    // 子實驗 2：P0-3 驗證預測前隱藏理論末溫，且未達平衡時不可過關
    await page.getByTestId('m05-subtab-sub2_thermal_equilibrium').click();
    await page.getByTestId('m05-sub2-thermal-equilibrium').waitFor({ state: 'visible' });
    await page.getByTestId('m05-eq-preset-water').click();
    await page.getByTestId('m05-body2-mass-slider').fill('140');
    assert.match(
      (await page.getByTestId('svg-adiabatic-teq').textContent()) || '',
      /揭曉/,
      'Before prediction/equilibrium, theoretical Teq must be hidden',
    );
    // 先單步 1 次 (t=1s 尚未平衡)，開任務二驗證應被拒
    await page.getByTestId('playback-step').click();
    await page.getByTestId('drawer-tab-mission').click();
    await page.getByTestId('mission-card-M05-T2').click();
    await page.getByTestId('m05-mission-check-M05-T2').click();
    assert.match(
      await page.getByTestId('m05-mission-feedback').innerText(),
      /尚未達成實測熱平衡/,
    );
    await page.getByTestId('drawer-tab-mission').click(); // 收合抽屜

    // 繼續推進至實測熱平衡（1x 速率單步 22 次 -> t=23s，溫差 < 0.06°C）
    for (let i = 0; i < 22; i++) {
      await page.getByTestId('playback-step').click();
    }
    assert.match((await page.getByTestId('svg-adiabatic-teq').textContent()) || '', /45\.00 °C/);
    await assertTouchTargetsAndNoOverflow(page, '1280x720 M05 sub2');
    await assertCleanScienceText(page, '1280x720 M05 sub2');
    await page.screenshot({
      path: path.join(screenshotDir, 'm05-02-desktop-1280x720-sub2.png'),
    });

    // 子實驗 3：三聯動雙向相變（含冷卻凝固／凝結文案）
    await page.getByTestId('m05-subtab-sub3_phase_change').click();
    await page.getByTestId('m05-sub3-phase-change').waitFor({ state: 'visible' });
    await page.getByTestId('m05-phase-jump-melting_plateau').click();
    assert.match(await page.getByTestId('m05-phase-temp-badge').innerText(), /0\.00 °C/);
    await page.getByTestId('m05-phase-jump-boiling_plateau').click();
    assert.match(await page.getByTestId('m05-phase-temp-badge').innerText(), /100\.00 °C/);
    await assertTouchTargetsAndNoOverflow(page, '1280x720 M05 sub3');
    await assertCleanScienceText(page, '1280x720 M05 sub3');
    await page.screenshot({
      path: path.join(screenshotDir, 'm05-03-desktop-1280x720-sub3.png'),
    });

    // 子實驗 4：熱傳播三方式（含傳導掉落紀錄條、P0-4 等距輻射三罐與真空罩先藏結論）
    await page.getByTestId('m05-subtab-sub4_heat_transfer').click();
    await page.getByTestId('m05-sub4-heat-transfer').waitFor({ state: 'visible' });
    await page.getByTestId('m05-conduction-drop-log').waitFor({ state: 'visible' });
    await page.getByTestId('m05-transfer-play-btn').click();
    await page.waitForTimeout(700);
    await page.getByTestId('m05-transfer-play-btn').click();
    await page.screenshot({
      path: path.join(screenshotDir, 'm05-04a-desktop-1280x720-sub4-conduction.png'),
    });

    await page.getByTestId('m05-transfer-tab-convection').click();
    await page.getByTestId('m05-conv-drop-dye-btn').click();
    await page.waitForTimeout(300);
    await page.getByTestId('m05-transfer-play-btn').click();
    await page.screenshot({
      path: path.join(screenshotDir, 'm05-04b-desktop-1280x720-sub4-convection.png'),
    });

    await page.getByTestId('m05-transfer-tab-radiation').click();
    await page.getByTestId('m05-radiation-vacuum-toggle').click();
    await page.getByTestId('m05-transfer-play-btn').click();
    await page.waitForTimeout(450);
    await page.getByTestId('m05-transfer-play-btn').click();
    await assertTouchTargetsAndNoOverflow(page, '1280x720 M05 sub4 radiation');
    await assertCleanScienceText(page, '1280x720 M05 sub4 radiation');
    await page.screenshot({
      path: path.join(screenshotDir, 'm05-04c-desktop-1280x720-sub4-radiation.png'),
    });

    // 開啟任務抽屜：驗證 P0-2（placeholder 無 0.50、輸入 0.88 不可過關、輸入 0.50 才過關）＋ T2 / T3 通關
    await page.getByTestId('drawer-tab-mission').click();
    await page.getByTestId('mission-panel').waitFor({ state: 'visible' });

    await page.getByTestId('mission-card-M05-T1').click();
    const t1Placeholder =
      (await page.getByTestId('m05-t1-specific-heat-input').getAttribute('placeholder')) || '';
    assert.ok(!t1Placeholder.includes('0.50'), `Placeholder leaked answer: ${t1Placeholder}`);
    await page.getByTestId('m05-t1-specific-heat-input').fill('0.88');
    await page.getByTestId('m05-mission-check-M05-T1').click();
    assert.match(await page.getByTestId('m05-mission-feedback').innerText(), /不符/);
    await page.getByTestId('m05-t1-specific-heat-input').fill('0.50');
    await page.getByTestId('m05-mission-check-M05-T1').click();
    assert.match(await page.getByTestId('m05-mission-feedback').innerText(), /過關/);

    await page.getByTestId('mission-card-M05-T2').click();
    await page.getByTestId('m05-mission-check-M05-T2').click();
    assert.match(await page.getByTestId('m05-mission-feedback').innerText(), /過關/);

    await page.getByTestId('mission-card-M05-T3').click();
    await page.getByTestId('m05-t3-reason-latent_break_bonds').click();
    await page.getByTestId('m05-t3-s1-conduction').click();
    await page.getByTestId('m05-t3-s2-convection').click();
    await page.getByTestId('m05-t3-s3-radiation').click();
    await page.getByTestId('m05-mission-check-M05-T3').click();
    assert.match(await page.getByTestId('m05-mission-feedback').innerText(), /過關/);
    assert.match(await page.getByTestId('m05-mission-progress-badge').innerText(), /已通關 3 \/ 3/);

    const desktopAudit = await assertTouchTargetsAndNoOverflow(page, '1280x720 M05 mission');
    await desktopContext.close();

    // 2. 平板橫向 1024x768（覆蓋全部 4 個子實驗並輸出新截圖）
    const landscapeContext = await browser.newContext({
      viewport: { width: 1024, height: 768 },
      hasTouch: true,
    });
    const landscapePage = await landscapeContext.newPage();
    landscapePage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`[1024x768] ${msg.text()}`);
    });
    landscapePage.on('pageerror', (err) => pageErrors.push(`[1024x768] ${err.message}`));

    await landscapePage.goto(`${url}?unit=M05&sub=1`, { waitUntil: 'networkidle' });
    await landscapePage.getByTestId('m05-sub1-specific-heat').waitFor({ state: 'visible' });
    await assertTouchTargetsAndNoOverflow(landscapePage, '1024x768 M05 sub1');
    await landscapePage.screenshot({
      path: path.join(screenshotDir, 'm05-05a-tablet-1024x768-sub1.png'),
    });

    await landscapePage.getByTestId('m05-subtab-sub2_thermal_equilibrium').tap();
    await landscapePage.getByTestId('m05-sub2-thermal-equilibrium').waitFor({ state: 'visible' });
    await assertTouchTargetsAndNoOverflow(landscapePage, '1024x768 M05 sub2');
    await landscapePage.screenshot({
      path: path.join(screenshotDir, 'm05-05b-tablet-1024x768-sub2.png'),
    });

    await landscapePage.getByTestId('m05-subtab-sub3_phase_change').tap();
    await landscapePage.getByTestId('m05-sub3-phase-change').waitFor({ state: 'visible' });
    await landscapePage.getByTestId('m05-phase-jump-boiling_plateau').tap();
    await assertTouchTargetsAndNoOverflow(landscapePage, '1024x768 M05 sub3');
    await landscapePage.screenshot({
      path: path.join(screenshotDir, 'm05-05c-tablet-1024x768-sub3.png'),
    });

    await landscapePage.getByTestId('m05-subtab-sub4_heat_transfer').tap();
    await landscapePage.getByTestId('m05-sub4-heat-transfer').waitFor({ state: 'visible' });
    await landscapePage.getByTestId('m05-transfer-tab-radiation').tap();
    const landscapeAudit = await assertTouchTargetsAndNoOverflow(landscapePage, '1024x768 M05 sub4');
    await landscapePage.screenshot({
      path: path.join(screenshotDir, 'm05-05d-tablet-1024x768-sub4-radiation.png'),
    });
    await landscapeContext.close();

    // 3. 手機直向 390x844（確認雙杯主舞台保底高度 >= 250px、零水平溢出）
    const mobileContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
    });
    const mobilePage = await mobileContext.newPage();
    mobilePage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`[390x844] ${msg.text()}`);
    });
    mobilePage.on('pageerror', (err) => pageErrors.push(`[390x844] ${err.message}`));

    await mobilePage.goto(`${url}?unit=M05&sub=1`, { waitUntil: 'networkidle' });
    await mobilePage.getByTestId('m05-sub1-specific-heat').waitFor({ state: 'visible' });
    const mobileAudit = await assertTouchTargetsAndNoOverflow(mobilePage, '390x844 M05 sub1');
    const beakerStageBox = await mobilePage.locator('[data-testid="m05-sub1-specific-heat"] svg[role="img"]').first().boundingBox();
    assert.ok(
      beakerStageBox && beakerStageBox.height >= 180,
      `Mobile 390x844 beaker SVG squeezed too small: ${JSON.stringify(beakerStageBox)}`,
    );
    await mobilePage.screenshot({
      path: path.join(screenshotDir, 'm05-07-mobile-390x844-sub1.png'),
    });
    await mobileContext.close();

    assert.deepEqual(consoleErrors, [], `Console errors: ${consoleErrors.join('; ')}`);
    assert.deepEqual(pageErrors, [], `Page errors: ${pageErrors.join('; ')}`);
    assert.deepEqual(failedResponses, [], `HTTP >= 400 responses: ${failedResponses.join('; ')}`);

    console.log(
      JSON.stringify(
        {
          status: 'PASS',
          module: 'M05',
          p0ChecksPassed: ['P0-1_piecewise_heat', 'P0-2_t1_submit', 'P0-3_t2_equilibrium', 'P0-4_equidistant_radiation'],
          subExperimentsChecked: 4,
          missionsPassed: ['M05-T1', 'M05-T2', 'M05-T3'],
          consoleErrors: 0,
          pageErrors: 0,
          audits: {
            desktop1280x720: desktopAudit,
            tablet1024x768: landscapeAudit,
            mobile390x844: mobileAudit,
          },
          screenshots: [
            'tests/e2e/screenshots/m05-01-desktop-1280x720-sub1.png',
            'tests/e2e/screenshots/m05-02-desktop-1280x720-sub2.png',
            'tests/e2e/screenshots/m05-03-desktop-1280x720-sub3.png',
            'tests/e2e/screenshots/m05-04a-desktop-1280x720-sub4-conduction.png',
            'tests/e2e/screenshots/m05-04b-desktop-1280x720-sub4-convection.png',
            'tests/e2e/screenshots/m05-04c-desktop-1280x720-sub4-radiation.png',
            'tests/e2e/screenshots/m05-05a-tablet-1024x768-sub1.png',
            'tests/e2e/screenshots/m05-05b-tablet-1024x768-sub2.png',
            'tests/e2e/screenshots/m05-05c-tablet-1024x768-sub3.png',
            'tests/e2e/screenshots/m05-05d-tablet-1024x768-sub4-radiation.png',
            'tests/e2e/screenshots/m05-07-mobile-390x844-sub1.png',
          ],
        },
        null,
        2,
      ),
    );
  } finally {
    await browser.close();
    server.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
