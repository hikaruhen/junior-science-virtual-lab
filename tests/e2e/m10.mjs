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
      if (rect.width === 0 && rect.height === 0) {
        continue;
      }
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

async function setRangeValue(page, testId, value) {
  await page.getByTestId(testId).evaluate((el, val) => {
    const input = el;
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      'value',
    ).set;
    setter.call(input, String(val));
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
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
    // 1. 桌面橫向 1280x720：M10 全部 4 個子實驗與 3 題過關任務完整實測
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

    await page.goto(url, { waitUntil: 'networkidle' });
    await page.getByTestId('grade-band-8B').click();
    await page.getByTestId('module-tab-M10').click();
    await page.getByTestId('m10-module').waitFor({ state: 'visible' });

    assert.equal(
      await page.getByTestId('macro-canvas-stage').getAttribute('data-canvas-theme'),
      'light',
      'M10 macro-canvas-stage must use light canvas theme',
    );
    assert.equal(
      await page.getByTestId('playback-toggle').getAttribute('aria-pressed'),
      'false',
      'M10 must default to paused playback',
    );

    // 子實驗 1：未知彈簧甲 (k=25) 記錄 2 筆砝碼數據 + 掛未知掛物甲 (75 gf)
    await page.getByTestId('m10-sub1-hooke-equilibrium').waitFor({ state: 'visible' });
    await page.getByTestId('m10-spring-preset-unknown_a').click();
    await setRangeValue(page, 'm10-hooke-weight-slider', 50);
    await page.getByTestId('m10-hooke-record-btn').click();
    await setRangeValue(page, 'm10-hooke-weight-slider', 150);
    await page.getByTestId('m10-hooke-record-btn').click();
    await page.getByTestId('m10-load-unknown').click();
    await page.getByTestId('m10-unknown-obj-obj_x1').click();

    await page.evaluate(() => {
      const stage = document.querySelector('[data-testid="macro-canvas-stage"]');
      if (stage) stage.scrollTop = 0;
    });
    const sub1Audit = await assertTouchTargetsAndNoOverflow(page, '1280x720 M10 SubExp1');
    await assertCleanScienceText(page, '1280x720 M10 SubExp1');
    await page.screenshot({
      path: path.join(screenshotDir, 'm10-desktop-sub1-hooke.png'),
    });

    // 子實驗 2：木板寬面與窄面雙記錄驗證接觸面積無關性
    await page.getByTestId('m10-tab-sub2_friction').click();
    await page.getByTestId('m10-sub2-friction').waitFor({ state: 'visible' });
    await page.getByTestId('m10-friction-surface-wood').click();
    await page.getByTestId('m10-friction-area-wide').click();
    await setRangeValue(page, 'm10-friction-force-slider', 120);
    await page.getByTestId('m10-friction-record-btn').click();
    await page.getByTestId('m10-friction-area-narrow').click();
    await page.getByTestId('m10-friction-record-btn').click();

    await page.evaluate(() => {
      const stage = document.querySelector('[data-testid="macro-canvas-stage"]');
      if (stage) stage.scrollTop = 0;
    });
    const sub2Audit = await assertTouchTargetsAndNoOverflow(page, '1280x720 M10 SubExp2');
    await assertCleanScienceText(page, '1280x720 M10 SubExp2');
    await page.screenshot({
      path: path.join(screenshotDir, 'm10-desktop-sub2-friction.png'),
    });

    // 子實驗 3：固體壓力、靜液壓、托里切利、帕斯卡液壓千斤頂
    await page.getByTestId('m10-tab-sub3_pressure').click();
    await page.getByTestId('m10-sub3-pressure').waitFor({ state: 'visible' });
    await page.getByTestId('m10-solid-area-tip').click();
    assert.match(await page.getByTestId('m10-solid-pressure-readout').innerText(), /20\.00 gw\/cm²/);

    await page.getByTestId('m10-pressure-tab-hydrostatic').click();
    await page.getByTestId('m10-hydro-liquid-brine').click();
    await setRangeValue(page, 'm10-hydro-depth-slider', 15);
    assert.match(await page.getByTestId('m10-hydro-pressure-readout').innerText(), /18\.00 gw\/cm²/);

    await page.getByTestId('m10-pressure-tab-torricelli').click();
    await setRangeValue(page, 'm10-torr-tilt-slider', 30);
    assert.match(await page.getByTestId('m10-torricelli-vertical-readout').innerText(), /76\.0 cmHg/);

    await page.getByTestId('m10-pressure-tab-pascal').click();
    assert.match(await page.getByTestId('m10-pascal-output-readout').innerText(), /400 gf/);

    await page.getByTestId('m10-pressure-tab-hydrostatic').click();
    const sub3Audit = await assertTouchTargetsAndNoOverflow(page, '1280x720 M10 SubExp3');
    await assertCleanScienceText(page, '1280x720 M10 SubExp3');
    await page.screenshot({
      path: path.join(screenshotDir, 'm10-desktop-sub3-pressure.png'),
    });

    // 子實驗 4：阿基米德溢水杯＋潛水艇懸浮配重 (純水 200 cm³，空船 120 g + 壓載水 80 g = 200 g)
    await page.getByTestId('m10-tab-sub4_buoyancy').click();
    await page.getByTestId('m10-sub4-buoyancy').waitFor({ state: 'visible' });
    await setRangeValue(page, 'm10-buoy-immersion-slider', 100);
    assert.match(await page.getByTestId('m10-buoy-force-readout').innerText(), /100\.0 gw/);

    await page.getByTestId('m10-buoyancy-tab-submarine').click();
    await setRangeValue(page, 'm10-sub-ballast-slider', 80);
    assert.match(await page.getByTestId('m10-sub-status-badge').innerText(), /剛好懸浮在水中央/);
    await page.getByTestId('m10-sub4-record').click();

    const sub4Audit = await assertTouchTargetsAndNoOverflow(page, '1280x720 M10 SubExp4');
    await assertCleanScienceText(page, '1280x720 M10 SubExp4');
    await page.screenshot({
      path: path.join(screenshotDir, 'm10-desktop-sub4-buoyancy.png'),
    });

    // 過關任務模式：保留數據點、維持暫停、不遮擋底欄，實機通關 3 / 3
    const pointsBeforeMission = await page.getByTestId('data-point-count').innerText();
    await page.getByTestId('mode-mission').click();
    await page.getByTestId('mission-panel').waitFor({ state: 'visible' });
    assert.equal(await page.getByTestId('playback-toggle').getAttribute('aria-pressed'), 'false');
    assert.equal(await page.getByTestId('data-point-count').innerText(), pointsBeforeMission);

    const layoutCheck = await page.evaluate(() => {
      const panel = document.querySelector('[data-testid="mission-panel"]');
      const footer = document.querySelector('footer[aria-label="模擬播放控制列"]');
      if (!panel || !footer) return null;
      return {
        panelBottom: panel.getBoundingClientRect().bottom,
        footerTop: footer.getBoundingClientRect().top,
      };
    });
    assert.ok(layoutCheck, 'Mission panel and footer must exist');
    assert.ok(
      layoutCheck.panelBottom <= layoutCheck.footerTop + 1,
      `Mission panel overlaps footer: panelBottom=${layoutCheck.panelBottom}, footerTop=${layoutCheck.footerTop}`,
    );

    // 任務 1：填入 k=25、掛物重=75
    await page.getByTestId('mission-card-M10-T1').click();
    await page.getByTestId('m10-t1-k-input').fill('25');
    await page.getByTestId('m10-t1-w-input').fill('75');
    await page.getByTestId('m10-mission-check-M10-T1').click();
    assert.match(await page.getByTestId('m10-mission-feedback').innerText(), /過關/);

    // 任務 2：面積無關性檢核
    await page.getByTestId('mission-card-M10-T2').click();
    await page.getByTestId('m10-mission-check-M10-T2').click();
    assert.match(await page.getByTestId('m10-mission-feedback').innerText(), /過關/);

    // 任務 3：潛水艇懸浮平衡檢核
    await page.getByTestId('mission-card-M10-T3').click();
    await page.getByTestId('m10-mission-check-M10-T3').click();
    assert.match(await page.getByTestId('m10-mission-feedback').innerText(), /過關/);
    assert.match(await page.getByTestId('m10-mission-progress-badge').innerText(), /已通關 3 \/ 3/);

    const missionAudit = await assertTouchTargetsAndNoOverflow(page, '1280x720 M10 Missions');
    await assertCleanScienceText(page, '1280x720 M10 Missions');
    await page.screenshot({
      path: path.join(screenshotDir, 'm10-desktop-missions-passed.png'),
    });
    await desktopContext.close();

    // 2. 平板橫向 1024x768（真實觸控 tap）
    const landscapeContext = await browser.newContext({
      viewport: { width: 1024, height: 768 },
      hasTouch: true,
    });
    const landscapePage = await landscapeContext.newPage();
    landscapePage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`[1024x768] ${msg.text()}`);
    });
    landscapePage.on('pageerror', (err) => pageErrors.push(`[1024x768] ${err.message}`));

    await landscapePage.goto(url, { waitUntil: 'networkidle' });
    await landscapePage.getByTestId('grade-band-8B').tap();
    await landscapePage.getByTestId('module-tab-M10').tap();
    await landscapePage.getByTestId('m10-tab-sub4_buoyancy').tap();
    await landscapePage.getByTestId('m10-buoyancy-tab-submarine').tap();
    const landscapeAudit = await assertTouchTargetsAndNoOverflow(
      landscapePage,
      '1024x768 M10 SubExp4',
    );
    await assertCleanScienceText(landscapePage, '1024x768 M10 SubExp4');
    await landscapePage.screenshot({
      path: path.join(screenshotDir, 'm10-tablet-landscape-1024x768.png'),
    });
    await landscapeContext.close();

    // 3. 平板直向 768x1024（真實觸控 tap）
    const portraitContext = await browser.newContext({
      viewport: { width: 768, height: 1024 },
      hasTouch: true,
    });
    const portraitPage = await portraitContext.newPage();
    portraitPage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`[768x1024] ${msg.text()}`);
    });
    portraitPage.on('pageerror', (err) => pageErrors.push(`[768x1024] ${err.message}`));

    await portraitPage.goto(url, { waitUntil: 'networkidle' });
    await portraitPage.getByTestId('grade-band-8B').tap();
    await portraitPage.getByTestId('module-tab-M10').tap();
    await portraitPage.getByTestId('m10-tab-sub3_pressure').tap();
    await portraitPage.getByTestId('mode-mission').tap();
    await portraitPage.getByTestId('mission-card-M10-T3').tap();
    const portraitAudit = await assertTouchTargetsAndNoOverflow(
      portraitPage,
      '768x1024 M10 Mission',
    );
    await assertCleanScienceText(portraitPage, '768x1024 M10 Mission');
    await portraitPage.screenshot({
      path: path.join(screenshotDir, 'm10-tablet-portrait-768x1024.png'),
    });
    await portraitContext.close();

    assert.deepEqual(consoleErrors, [], `Console errors: ${consoleErrors.join('; ')}`);
    assert.deepEqual(pageErrors, [], `Page errors: ${pageErrors.join('; ')}`);
    assert.deepEqual(failedResponses, [], `HTTP >= 400 responses: ${failedResponses.join('; ')}`);

    console.log(
      JSON.stringify(
        {
          status: 'PASS',
          subExperimentsChecked: 4,
          missionsPassed: 3,
          consoleErrors: 0,
          pageErrors: 0,
          audits: {
            desktopSub1: sub1Audit,
            desktopSub2: sub2Audit,
            desktopSub3: sub3Audit,
            desktopSub4: sub4Audit,
            desktopMissions: missionAudit,
            tablet1024x768: landscapeAudit,
            tablet768x1024: portraitAudit,
          },
          screenshots: [
            'tests/e2e/screenshots/m10-desktop-sub1-hooke.png',
            'tests/e2e/screenshots/m10-desktop-sub2-friction.png',
            'tests/e2e/screenshots/m10-desktop-sub3-pressure.png',
            'tests/e2e/screenshots/m10-desktop-sub4-buoyancy.png',
            'tests/e2e/screenshots/m10-desktop-missions-passed.png',
            'tests/e2e/screenshots/m10-tablet-landscape-1024x768.png',
            'tests/e2e/screenshots/m10-tablet-portrait-768x1024.png',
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
