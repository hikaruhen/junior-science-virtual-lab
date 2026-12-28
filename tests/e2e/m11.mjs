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
      const safeRelative =
        urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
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

async function assertAllTouchTargetsAndNoOverflow(page, viewportLabel) {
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
    `[${viewportLabel}] Touch target < 44px found: ${JSON.stringify(audit.violations)}`,
  );
  assert.ok(
    audit.scrollWidth <= audit.innerWidth + 1,
    `[${viewportLabel}] Horizontal overflow detected: scrollWidth=${audit.scrollWidth}, innerWidth=${audit.innerWidth}`,
  );

  return audit;
}

async function assertCleanScienceText(page, contextLabel) {
  const bodyText = await page.evaluate(() => document.body.innerText);
  const match = bodyText.match(FORBIDDEN_TEXT_REGEX);
  assert.equal(
    match,
    null,
    `[${contextLabel}] Forbidden textbook/publisher text leaked: ${match ? match[0] : ''}`,
  );
}

async function setRangeValue(locator, value) {
  await locator.evaluate((el, val) => {
    const nativeSetter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      'value',
    )?.set;
    if (nativeSetter) {
      nativeSetter.call(el, String(val));
    } else {
      el.value = String(val);
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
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
    // 1. Desktop 1280x720: All 4 sub-experiments + KinematicsMultiPlotter + 3 Missions
    const desktopCtx = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      hasTouch: false,
    });
    const page = await desktopCtx.newPage();
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(`[1280x720] ${msg.text()}`);
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(`[1280x720] ${err.message}`);
    });
    page.on('response', (res) => {
      if (res.status() >= 400) {
        failedResponses.push(`[1280x720] ${res.status()} ${res.url()}`);
      }
    });

    await page.goto(url, { waitUntil: 'networkidle' });
    await page.getByTestId('grade-band-9A').click();
    await page.getByTestId('module-tab-M11').click();
    await page.getByTestId('m11-module').waitFor({ state: 'visible' });

    assert.equal(
      await page.getByTestId('macro-canvas-stage').getAttribute('data-canvas-theme'),
      'light',
      'M11 macro-canvas-stage must use light theme',
    );
    assert.equal(
      await page.getByTestId('playback-toggle').getAttribute('aria-pressed'),
      'false',
      'M11 must start paused by default',
    );

    // 切換至過關任務模式
    await page.getByTestId('mode-mission').click();
    await page.getByTestId('mission-panel').waitFor({ state: 'visible' });
    assert.match(
      await page.getByTestId('m11-mission-progress-badge').innerText(),
      /0 \/ 3/,
    );

    // --- 任務 1：子實驗 1 折返路徑長 16 m、淨位移 -4 m ---
    await page.getByTestId('m11-preset-east6_west10').click();
    await page.getByTestId('m11-pos-jump-end').click();
    assert.match(
      await page.getByTestId('m11-card-path-length').innerText(),
      /16\.00 m/,
    );
    assert.match(
      await page.getByTestId('m11-card-displacement').innerText(),
      /-4\.00 m/,
    );
    await page.getByTestId('m11-mission-check-M11-T1').click();
    assert.match(
      await page.getByTestId('m11-mission-feedback').innerText(),
      /過關/,
    );
    assert.match(
      await page.getByTestId('m11-mission-progress-badge').innerText(),
      /1 \/ 3/,
    );
    const sub1Audit = await assertAllTouchTargetsAndNoOverflow(page, '1280x720 M11 Sub1');
    await assertCleanScienceText(page, '1280x720 M11 Sub1');
    await page.getByTestId('m11-number-line-stage').scrollIntoViewIfNeeded();
    await page.waitForTimeout(150);
    await page.screenshot({
      path: path.join(screenshotDir, 'm11-01-desktop-sub1-mission1.png'),
    });

    // --- 任務 2：子實驗 2 打點紙帶量測與剪段直方圖 ---
    await page.getByTestId('mission-card-M11-T2').click();
    await page.getByTestId('m11-mission-jump-M11-T2').click();
    await page.getByTestId('m11-sub2-ticker').waitFor({ state: 'visible' });

    await page.getByTestId('m11-auto-measure-btn').click();
    await page.getByTestId('m11-ticker-cut-btn').click();
    await page.getByTestId('m11-ticker-histogram-panel').waitFor({ state: 'visible' });
    assert.match(
      await page.getByTestId('m11-derived-accel-value').innerText(),
      /1\.44/,
    );
    await page.getByTestId('m11-t2-accel-input').fill('1.44');
    await page.getByTestId('m11-mission-check-M11-T2').click();
    assert.match(
      await page.getByTestId('m11-mission-feedback').innerText(),
      /過關/,
    );
    assert.match(
      await page.getByTestId('m11-mission-progress-badge').innerText(),
      /2 \/ 3/,
    );
    const sub2Audit = await assertAllTouchTargetsAndNoOverflow(page, '1280x720 M11 Sub2');
    await assertCleanScienceText(page, '1280x720 M11 Sub2');
    await page.getByTestId('m11-ticker-histogram-panel').scrollIntoViewIfNeeded();
    await page.waitForTimeout(150);
    await page.screenshot({
      path: path.join(screenshotDir, 'm11-02-desktop-sub2-histogram.png'),
    });

    // --- 任務 3：子實驗 3 三圖連動 + 切線斜率／面積切換 + t=4.0s 折返 ---
    await page.getByTestId('mission-card-M11-T3').click();
    await page.getByTestId('m11-mission-jump-M11-T3').click();
    await page.getByTestId('m11-sub3-plots').waitFor({ state: 'visible' });
    await page.getByTestId('kinematics-multi-plotter').waitFor({ state: 'visible' });

    // 測試 4 種預設情境按鈕
    for (const pid of ['rest', 'uniform_v', 'uniform_a', 'turnback_decel']) {
      await page.getByTestId(`m11-sub3-preset-${pid}`).click();
    }

    // 調整 v0 = 8, a = -2 => t_turn = 4.00 s
    await setRangeValue(page.getByTestId('m11-sub3-v0-slider'), 8);
    await setRangeValue(page.getByTestId('m11-sub3-a-slider'), -2);
    assert.match(
      await page.getByTestId('m11-sub3-turnback-badge').innerText(),
      /t = 4\.00 s/,
    );

    // 開啟切線斜率與圖下面積，並測試三圖垂直 Hover 連動
    await page.getByTestId('kinematics-tangent-toggle').click();
    assert.equal(
      await page.getByTestId('kinematics-tangent-toggle').getAttribute('aria-pressed'),
      'true',
    );
    await page.getByTestId('kinematics-area-toggle').click();
    assert.equal(
      await page.getByTestId('kinematics-area-toggle').getAttribute('aria-pressed'),
      'true',
    );
    await page.getByTestId('kinematics-area-summary').waitFor({ state: 'visible' });

    const vtSvgBox = await page.getByTestId('kinematics-svg-vt').boundingBox();
    assert.ok(vtSvgBox, 'kinematics-svg-vt boundingBox must exist');
    await page.mouse.move(
      vtSvgBox.x + vtSvgBox.width * 0.55,
      vtSvgBox.y + vtSvgBox.height * 0.5,
    );
    await page.getByTestId('kinematics-crosshair-xt').waitFor({ state: 'visible' });
    await page.getByTestId('kinematics-crosshair-vt').waitFor({ state: 'visible' });
    await page.getByTestId('kinematics-crosshair-at').waitFor({ state: 'visible' });

    await page.getByTestId('m11-mission-check-M11-T3').click();
    assert.match(
      await page.getByTestId('m11-mission-feedback').innerText(),
      /過關/,
    );
    assert.match(
      await page.getByTestId('m11-mission-progress-badge').innerText(),
      /3 \/ 3/,
    );

    // 驗證切換自由探究與過關任務不清空通關進度且不自動播放
    await page.getByTestId('mode-explore').click();
    assert.equal(
      await page.getByTestId('playback-toggle').getAttribute('aria-pressed'),
      'false',
    );
    await page.getByTestId('mode-mission').click();
    assert.match(
      await page.getByTestId('m11-mission-progress-badge').innerText(),
      /3 \/ 3/,
    );

    const sub3Audit = await assertAllTouchTargetsAndNoOverflow(page, '1280x720 M11 Sub3');
    await assertCleanScienceText(page, '1280x720 M11 Sub3');
    await page.getByTestId('kinematics-chart-vt').scrollIntoViewIfNeeded();
    await page.waitForTimeout(150);
    await page.screenshot({
      path: path.join(screenshotDir, 'm11-03-desktop-sub3-plots-mission3.png'),
    });

    // --- 子實驗 4：自由落體真空與空氣阻力 ---
    await page.getByTestId('mode-explore').click();
    await page.getByTestId('m11-tab-sub4_free_fall_drag').click();
    await page.getByTestId('m11-sub4-freefall').waitFor({ state: 'visible' });
    assert.match(
      await page.getByTestId('m11-sub4-iron-terminal').innerText(),
      /—/,
    );
    assert.match(
      await page.getByTestId('m11-sub4-feather-terminal').innerText(),
      /—/,
    );
    await page.getByTestId('m11-sub4-jump-end').click();
    const sub4VacAudit = await assertAllTouchTargetsAndNoOverflow(
      page,
      '1280x720 M11 Sub4 Vacuum',
    );
    await assertCleanScienceText(page, '1280x720 M11 Sub4 Vacuum');
    await page.getByTestId('m11-sub4-tube-stage').scrollIntoViewIfNeeded();
    await page.waitForTimeout(150);
    await page.screenshot({
      path: path.join(screenshotDir, 'm11-04-desktop-sub4-vacuum.png'),
    });

    await page.getByTestId('m11-sub4-env-air').click();
    assert.match(
      await page.getByTestId('m11-sub4-feather-terminal').innerText(),
      /2\.00 m\/s/,
    );
    await page.getByTestId('m11-sub4-jump-end').click();
    const sub4AirAudit = await assertAllTouchTargetsAndNoOverflow(
      page,
      '1280x720 M11 Sub4 Air',
    );
    await assertCleanScienceText(page, '1280x720 M11 Sub4 Air');
    await page.getByTestId('m11-sub4-tube-stage').scrollIntoViewIfNeeded();
    await page.waitForTimeout(150);
    await page.screenshot({
      path: path.join(screenshotDir, 'm11-05-desktop-sub4-air.png'),
    });
    await desktopCtx.close();

    // 2. 平板橫向 1024x768（觸控）
    const tabletLandCtx = await browser.newContext({
      viewport: { width: 1024, height: 768 },
      hasTouch: true,
    });
    const landPage = await tabletLandCtx.newPage();
    landPage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`[1024x768] ${msg.text()}`);
    });
    landPage.on('pageerror', (err) => {
      pageErrors.push(`[1024x768] ${err.message}`);
    });

    await landPage.goto(url, { waitUntil: 'networkidle' });
    await landPage.getByTestId('grade-band-9A').tap();
    await landPage.getByTestId('module-tab-M11').tap();
    await assertAllTouchTargetsAndNoOverflow(landPage, '1024x768 M11 Sub1');
    await landPage.getByTestId('m11-tab-sub2_ticker_tape').tap();
    await assertAllTouchTargetsAndNoOverflow(landPage, '1024x768 M11 Sub2');
    await landPage.getByTestId('m11-tab-sub3_kinematics_plots').tap();
    await landPage.getByTestId('kinematics-tangent-toggle').tap();
    await landPage.getByTestId('kinematics-area-toggle').tap();
    const landSub3Audit = await assertAllTouchTargetsAndNoOverflow(
      landPage,
      '1024x768 M11 Sub3',
    );
    await assertCleanScienceText(landPage, '1024x768 M11 Sub3');
    await landPage.screenshot({
      path: path.join(screenshotDir, 'm11-06-tablet-landscape-1024x768-sub3.png'),
    });
    await tabletLandCtx.close();

    // 3. 平板直向 768x1024（觸控）
    const tabletPortCtx = await browser.newContext({
      viewport: { width: 768, height: 1024 },
      hasTouch: true,
    });
    const portPage = await tabletPortCtx.newPage();
    portPage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`[768x1024] ${msg.text()}`);
    });
    portPage.on('pageerror', (err) => {
      pageErrors.push(`[768x1024] ${err.message}`);
    });

    await portPage.goto(url, { waitUntil: 'networkidle' });
    await portPage.getByTestId('grade-band-9A').tap();
    await portPage.getByTestId('module-tab-M11').tap();
    await portPage.getByTestId('mode-mission').tap();
    await assertAllTouchTargetsAndNoOverflow(portPage, '768x1024 M11 Mission');
    await portPage.getByTestId('m11-tab-sub4_free_fall_drag').tap();
    await portPage.getByTestId('m11-sub4-env-air').tap();
    await portPage.getByTestId('m11-sub4-jump-end').tap();
    const portSub4Audit = await assertAllTouchTargetsAndNoOverflow(
      portPage,
      '768x1024 M11 Sub4',
    );
    await assertCleanScienceText(portPage, '768x1024 M11 Sub4');
    await portPage.screenshot({
      path: path.join(screenshotDir, 'm11-07-tablet-portrait-768x1024-sub4.png'),
    });
    await tabletPortCtx.close();

    assert.deepEqual(consoleErrors, [], `Console errors: ${consoleErrors.join('; ')}`);
    assert.deepEqual(pageErrors, [], `Page errors: ${pageErrors.join('; ')}`);
    assert.deepEqual(failedResponses, [], `HTTP >= 400: ${failedResponses.join('; ')}`);

    console.log(
      JSON.stringify(
        {
          status: 'PASS',
          missionsPassed: 3,
          consoleErrors: 0,
          pageErrors: 0,
          audits: {
            desktopSub1: sub1Audit,
            desktopSub2: sub2Audit,
            desktopSub3: sub3Audit,
            desktopSub4Vac: sub4VacAudit,
            desktopSub4Air: sub4AirAudit,
            tabletLandscapeSub3: landSub3Audit,
            tabletPortraitSub4: portSub4Audit,
          },
          screenshots: [
            'tests/e2e/screenshots/m11-01-desktop-sub1-mission1.png',
            'tests/e2e/screenshots/m11-02-desktop-sub2-histogram.png',
            'tests/e2e/screenshots/m11-03-desktop-sub3-plots-mission3.png',
            'tests/e2e/screenshots/m11-04-desktop-sub4-vacuum.png',
            'tests/e2e/screenshots/m11-05-desktop-sub4-air.png',
            'tests/e2e/screenshots/m11-06-tablet-landscape-1024x768-sub3.png',
            'tests/e2e/screenshots/m11-07-tablet-portrait-768x1024-sub4.png',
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
