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
    // 1. 桌面橫向 1280x720：M03 全部 4 個子實驗與 3 題過關任務完整實測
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
    await page.getByTestId('module-tab-M03').click();
    await page.getByTestId('m03-module-root').waitFor({ state: 'visible' });
    assert.equal(
      await page.getByTestId('macro-canvas-stage').getAttribute('data-canvas-theme'),
      'dark-exception',
    );
    assert.equal(
      await page.getByTestId('playback-toggle').getAttribute('aria-pressed'),
      'false',
      'M03 must default to paused playback',
    );

    // 子實驗 1：橫波與縱波介質追蹤
    await page.getByTestId('m03-sub1-root').waitFor({ state: 'visible' });
    assert.match(await page.getByTestId('wave-speed-readout').innerText(), /4\.00 m\/s/);
    assert.match(await page.getByTestId('wave-wavelength-readout').innerText(), /2\.000 m/);
    await page.getByTestId('wave-type-longitudinal').click();
    assert.equal(
      await page.getByTestId('wave-type-longitudinal').getAttribute('aria-pressed'),
      'true',
    );
    await page.getByTestId('wave-type-transverse').click();
    await page.getByTestId('wave-record-point').click();
    assert.match(await page.getByTestId('data-point-count').innerText(), /1 筆數據點/);

    const sub1Audit = await assertTouchTargetsAndNoOverflow(page, '1280x720 M03 SubExp1');
    await assertCleanScienceText(page, '1280x720 M03 SubExp1');
    await page.screenshot({
      path: path.join(screenshotDir, 'm03-desktop-sub1-waves.png'),
    });

    // 子實驗 2：深色示波器與音叉合成器
    await page.getByTestId('m03-subtab-sub2_oscilloscope_audio').click();
    await page.getByTestId('m03-sub2-root').waitFor({ state: 'visible' });
    assert.equal(
      await page.getByTestId('oscilloscope-screen').getAttribute('data-canvas-theme'),
      'dark-exception',
    );
    assert.equal(
      await page.getByTestId('audio-unlock-toggle').getAttribute('aria-pressed'),
      'false',
      'Audio must not auto-start without explicit user click',
    );
    await page.getByTestId('osc-reference-toggle').click();
    await page.getByTestId('osc-waveform-composite').click();
    assert.equal(
      await page.getByTestId('osc-waveform-composite').getAttribute('aria-pressed'),
      'true',
    );
    await page.getByTestId('osc-waveform-sine').click();
    await page.getByTestId('osc-timebase-0.5').click();
    await page.getByTestId('osc-timebase-1').click();
    await page.getByTestId('osc-reference-toggle').click();
    await page.evaluate(() => {
      const stage = document.querySelector('[data-testid="macro-canvas-stage"]');
      if (stage) stage.scrollTop = 0;
    });

    const sub2Audit = await assertTouchTargetsAndNoOverflow(page, '1280x720 M03 SubExp2');
    await assertCleanScienceText(page, '1280x720 M03 SubExp2');
    await page.screenshot({
      path: path.join(screenshotDir, 'm03-desktop-sub2-oscilloscope.png'),
    });

    // 子實驗 3：回聲測距、氣溫音速與真空物理不成立／原音重疊警示
    await page.getByTestId('m03-subtab-sub3_echo_ranging').click();
    await page.getByTestId('m03-sub3-root').waitFor({ state: 'visible' });
    assert.match(await page.getByTestId('echo-speed-readout').innerText(), /340\.00 m\/s/);
    await page.getByTestId('echo-distinct-badge').waitFor({ state: 'visible' });

    // 短距離 (< 17 m at 15°C) 顯示原音與回聲重疊警示
    await page.getByTestId('echo-distance-slider').fill('12');
    await page.getByTestId('echo-overlap-warning').waitFor({ state: 'visible' });

    // 切換真空環境顯示物理不成立
    await page.getByTestId('echo-vacuum-toggle').click();
    await page.getByTestId('echo-vacuum-invalid-banner').waitFor({ state: 'visible' });
    await page.getByTestId('echo-emit-btn').click();
    assert.match(await page.getByTestId('echo-speed-readout').innerText(), /物理不成立/);
    await page.getByTestId('echo-vacuum-toggle').click();

    // 切換海底聲納驗證 1500 m/s
    await page.getByTestId('echo-scenario-sonar').click();
    assert.match(await page.getByTestId('echo-speed-readout').innerText(), /1500\.00 m\/s/);
    await page.getByTestId('echo-scenario-canyon').click();
    await page.getByTestId('echo-distance-slider').fill('170');
    await page.getByTestId('echo-emit-btn').click();
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-testid="echo-stopwatch-readout"]');
      return el && /1\.0000 s/.test(el.textContent || '');
    }, undefined, { timeout: 5000 });
    await page.evaluate(() => {
      const stage = document.querySelector('[data-testid="macro-canvas-stage"]');
      if (stage) stage.scrollTop = 0;
    });

    const sub3Audit = await assertTouchTargetsAndNoOverflow(page, '1280x720 M03 SubExp3');
    await assertCleanScienceText(page, '1280x720 M03 SubExp3');
    await page.screenshot({
      path: path.join(screenshotDir, 'm03-desktop-sub3-echo.png'),
    });

    // 子實驗 4：空氣柱共鳴管與裝水玻璃杯音調探究
    await page.getByTestId('m03-subtab-sub4_air_column').click();
    await page.getByTestId('m03-sub4-root').waitFor({ state: 'visible' });
    await page.getByTestId('aircol-preset-high').click();
    // 閉管 L = 0.30 m, 15°C (v = 340 m/s) -> 基頻 f1 = 340 / (4 * 0.30) = 283.33 Hz
    assert.match(await page.getByTestId('aircol-frequency-readout').innerText(), /283\.33 Hz/);
    await page.getByTestId('aircol-pipe-open').click();
    // 開管同長基頻加倍 -> 566.67 Hz
    assert.match(await page.getByTestId('aircol-frequency-readout').innerText(), /566\.67 Hz/);
    await page.getByTestId('aircol-pipe-closed').click();
    await page.getByTestId('aircol-mode-2').click();
    assert.match(await page.getByTestId('aircol-nodes-readout').innerText(), /N 2 個 · A 2 個/);
    await page.getByTestId('aircol-mode-1').click();
    await page.evaluate(() => {
      const stage = document.querySelector('[data-testid="macro-canvas-stage"]');
      if (stage) stage.scrollTop = 0;
    });

    const sub4Audit = await assertTouchTargetsAndNoOverflow(page, '1280x720 M03 SubExp4');
    await assertCleanScienceText(page, '1280x720 M03 SubExp4');
    await page.screenshot({
      path: path.join(screenshotDir, 'm03-desktop-sub4-aircolumn.png'),
    });

    // 子實驗 5：繩波互動實驗室（PhET 風格：手動/振盪/脈衝、固定端/自由端/無端點、尺/計時器/參考線）
    await page.getByTestId('m03-subtab-sub5_string_wave').click();
    await page.getByTestId('m03-sub5-string-wave').waitFor({ state: 'visible' });
    await page.getByTestId('m03-string-drive-pulse').click();
    await page.getByTestId('m03-string-end-loose').click();
    await page.getByTestId('m03-string-toggle-rulers').click();
    await page.getByTestId('m03-string-toggle-timer').click();
    await page.getByTestId('m03-string-ruler-h').waitFor({ state: 'visible' });
    await page.getByTestId('m03-string-ruler-v').waitFor({ state: 'visible' });
    await page.getByTestId('m03-string-timer').waitFor({ state: 'visible' });
    await page.getByTestId('m03-string-timer-toggle').click();
    await page.getByTestId('m03-string-fire-pulse').click();
    await page.waitForTimeout(450);
    await page.getByTestId('m03-string-record-point').click();

    const sub5Audit = await assertTouchTargetsAndNoOverflow(page, '1280x720 M03 SubExp5');
    await assertCleanScienceText(page, '1280x720 M03 SubExp5');
    await page.screenshot({
      path: path.join(screenshotDir, 'm03-desktop-sub5-stringwave.png'),
    });

    // 切換為手動模式驗證扳手拖曳手把
    await page.getByTestId('m03-string-drive-manual').click();
    await page.getByTestId('m03-string-wrench-handle').waitFor({ state: 'visible' });
    // 切換回振盪模式與固定端，並先關閉尺/計時器以維持乾淨狀態
    await page.getByTestId('m03-string-drive-oscillate').click();
    await page.getByTestId('m03-string-end-fixed').click();
    await page.getByTestId('m03-string-toggle-rulers').click();
    await page.getByTestId('m03-string-toggle-timer').click();
    await page.getByTestId('m03-string-flatten').click();

    // 切換過關任務模式：驗證保持暫停、不清空數據點、無底欄遮擋，並依序通過全部 3 題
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

    // 任務 1：依示波器調整出「響度變大但音調（頻率）不變」的新波形對照
    await page.getByTestId('mission-card-M03-T1').click();
    await page.getByTestId('m03-mission-jump-M03-T1').click();
    await page.getByTestId('m03-sub2-root').waitFor({ state: 'visible' });
    await page.getByTestId('osc-amplitude-slider').fill('0.85');
    await page.getByTestId('m03-mission-check-M03-T1').click();
    assert.match(await page.getByTestId('m03-mission-feedback').innerText(), /過關/);

    // 任務 2：維持繩張力（波速）不變，調整振動頻率使波長恰好縮短為原本的一半
    await page.getByTestId('mission-card-M03-T2').click();
    await page.getByTestId('m03-mission-jump-M03-T2').click();
    await page.getByTestId('m03-sub1-root').waitFor({ state: 'visible' });
    await page.getByTestId('wave-frequency-slider').fill('1.0');
    await page.getByTestId('m03-t2-lock-baseline').click();
    await page.getByTestId('wave-frequency-slider').fill('2.0');
    assert.match(await page.getByTestId('wave-wavelength-readout').innerText(), /2\.000 m/);
    await page.getByTestId('m03-mission-check-M03-T2').click();
    assert.match(await page.getByTestId('m03-mission-feedback').innerText(), /過關/);

    // 任務 3：在指定氣溫 25°C 下依回聲往返時間 (1.000 s) 推算出目標障礙物距離 (173 m)
    await page.getByTestId('mission-card-M03-T3').click();
    await page.getByTestId('m03-mission-jump-M03-T3').click();
    await page.getByTestId('m03-sub3-root').waitFor({ state: 'visible' });
    await page.getByTestId('echo-scenario-canyon').click();
    await page.getByTestId('echo-temp-slider').fill('25');
    await page.getByTestId('echo-distance-slider').fill('173');
    await page.getByTestId('echo-emit-btn').click();
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-testid="m03-t3-echo-status"]');
      return el && /t=1\.0000 s/.test(el.textContent || '');
    }, undefined, { timeout: 5000 });
    await page.getByTestId('m03-t3-distance-input').fill('173');
    await page.getByTestId('m03-mission-check-M03-T3').click();
    assert.match(await page.getByTestId('m03-mission-feedback').innerText(), /過關/);
    assert.match(await page.getByTestId('m03-mission-progress-badge').innerText(), /已通關 3 \/ 3/);

    const missionAudit = await assertTouchTargetsAndNoOverflow(page, '1280x720 M03 Missions');
    await assertCleanScienceText(page, '1280x720 M03 Missions');
    await page.screenshot({
      path: path.join(screenshotDir, 'm03-desktop-missions-passed.png'),
    });
    await desktopContext.close();

    // 2. 平板橫向 1024x768（真實觸控 tap + 深色示波器）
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
    await landscapePage.getByTestId('module-tab-M03').tap();
    await landscapePage.getByTestId('m03-subtab-sub2_oscilloscope_audio').tap();
    await landscapePage.getByTestId('oscilloscope-screen').waitFor({ state: 'visible' });
    await landscapePage.getByTestId('osc-preset-512').tap();
    await landscapePage.evaluate(() => {
      const stage = document.querySelector('[data-testid="macro-canvas-stage"]');
      if (stage) stage.scrollTop = 0;
    });
    const landscapeAudit = await assertTouchTargetsAndNoOverflow(
      landscapePage,
      '1024x768 M03 SubExp2',
    );
    await assertCleanScienceText(landscapePage, '1024x768 M03 SubExp2');
    await landscapePage.screenshot({
      path: path.join(screenshotDir, 'm03-tablet-landscape-1024x768.png'),
    });

    // 平板橫向同步驗證子實驗 5（繩波互動實驗室）觸控與版面
    await landscapePage.getByTestId('m03-subtab-sub5_string_wave').tap();
    await landscapePage.getByTestId('m03-sub5-string-wave').waitFor({ state: 'visible' });
    await landscapePage.getByTestId('m03-string-drive-pulse').tap();
    await landscapePage.getByTestId('m03-string-fire-pulse').tap();
    await landscapePage.waitForTimeout(350);
    const landscapeSub5Audit = await assertTouchTargetsAndNoOverflow(
      landscapePage,
      '1024x768 M03 SubExp5',
    );
    await assertCleanScienceText(landscapePage, '1024x768 M03 SubExp5');
    await landscapePage.screenshot({
      path: path.join(screenshotDir, 'm03-tablet-landscape-sub5-stringwave.png'),
    });
    await landscapeContext.close();

    // 3. 平板直向 768x1024（真實觸控 tap + 空氣柱共鳴 + 過關任務）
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
    await portraitPage.getByTestId('module-tab-M03').tap();
    await portraitPage.getByTestId('m03-subtab-sub4_air_column').tap();
    await portraitPage.getByTestId('mode-mission').tap();
    await portraitPage.getByTestId('mission-card-M03-T3').tap();
    await portraitPage.waitForTimeout(200);
    const portraitAudit = await assertTouchTargetsAndNoOverflow(
      portraitPage,
      '768x1024 M03 Mission',
    );
    await assertCleanScienceText(portraitPage, '768x1024 M03 Mission');
    await portraitPage.screenshot({
      path: path.join(screenshotDir, 'm03-tablet-portrait-768x1024.png'),
    });
    await portraitContext.close();

    assert.deepEqual(consoleErrors, [], `Console errors: ${consoleErrors.join('; ')}`);
    assert.deepEqual(pageErrors, [], `Page errors: ${pageErrors.join('; ')}`);
    assert.deepEqual(failedResponses, [], `HTTP >= 400 responses: ${failedResponses.join('; ')}`);

    console.log(
      JSON.stringify(
        {
          status: 'PASS',
          subExperimentsChecked: 5,
          missionsPassed: 3,
          consoleErrors: 0,
          pageErrors: 0,
          audits: {
            desktopSub1: sub1Audit,
            desktopSub2: sub2Audit,
            desktopSub3: sub3Audit,
            desktopSub4: sub4Audit,
            desktopSub5: sub5Audit,
            desktopMissions: missionAudit,
            tablet1024x768: landscapeAudit,
            tablet1024x768Sub5: landscapeSub5Audit,
            tablet768x1024: portraitAudit,
          },
          screenshots: [
            'tests/e2e/screenshots/m03-desktop-sub1-waves.png',
            'tests/e2e/screenshots/m03-desktop-sub2-oscilloscope.png',
            'tests/e2e/screenshots/m03-desktop-sub3-echo.png',
            'tests/e2e/screenshots/m03-desktop-sub4-aircolumn.png',
            'tests/e2e/screenshots/m03-desktop-sub5-stringwave.png',
            'tests/e2e/screenshots/m03-desktop-missions-passed.png',
            'tests/e2e/screenshots/m03-tablet-landscape-1024x768.png',
            'tests/e2e/screenshots/m03-tablet-landscape-sub5-stringwave.png',
            'tests/e2e/screenshots/m03-tablet-portrait-768x1024.png',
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
