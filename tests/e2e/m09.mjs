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
    // 1. 桌面橫向 1280x720：M09 全 3 個子實驗與 3 題過關任務實際通關
    const desktopContext = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      hasTouch: false,
    });
    const desktopPage = await desktopContext.newPage();
    desktopPage.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(`[1280x720] ${msg.text()}`);
      }
    });
    desktopPage.on('pageerror', (err) => {
      pageErrors.push(`[1280x720] ${err.message}`);
    });
    desktopPage.on('response', (res) => {
      if (res.status() >= 400) {
        failedResponses.push(`[1280x720] ${res.status()} ${res.url()}`);
      }
    });

    await desktopPage.goto(url, { waitUntil: 'networkidle' });
    await desktopPage.getByTestId('grade-band-8B').click();
    await desktopPage.getByTestId('module-tab-M09').click();
    await desktopPage.getByTestId('m09-module-root').waitFor({ state: 'visible' });

    assert.equal(
      await desktopPage
        .getByTestId('macro-canvas-stage')
        .getAttribute('data-canvas-theme'),
      'light',
      'M09 must use light canvas theme',
    );
    assert.equal(
      await desktopPage.getByTestId('playback-toggle').getAttribute('aria-pressed'),
      'false',
      'M09 must start paused',
    );
    assert.match(
      await desktopPage.getByTestId('module-status-pill').innerText(),
      /M09 已就緒/,
    );

    const sub1Audit = await assertAllTouchTargetsAndNoOverflow(
      desktopPage,
      '1280x720 M09 Sub1 explore',
    );
    await assertCleanScienceText(desktopPage, '1280x720 M09 Sub1 explore');

    // 切換至過關任務模式，確認維持暫停
    await desktopPage.getByTestId('mode-mission').click();
    await desktopPage.getByTestId('mission-panel').waitFor({ state: 'visible' });
    assert.equal(
      await desktopPage.getByTestId('playback-toggle').getAttribute('aria-pressed'),
      'false',
      'Switching to mission mode must stay paused',
    );

    // 任務 1：子實驗 1 鋁箔乾餾檢測與未知粉末 A/B/C 鑑別
    await desktopPage.getByTestId('m09-sample-unknown_a').click();
    await desktopPage.getByTestId('m09-foil-wrapped-btn').click();
    await desktopPage.getByRole('button', { name: '乾餾 (320°C)' }).click();
    await desktopPage.getByTestId('m09-ignite-smoke-btn').click();
    await desktopPage.getByTestId('m09-litmus-test-btn').click();
    assert.match(
      await desktopPage.getByTestId('m09-dry-litmus-result').innerText(),
      /藍色變紅/,
    );
    await desktopPage.getByTestId('m09-guess-organic-btn').click();
    assert.match(
      await desktopPage.getByTestId('m09-dry-classification-feedback').innerText(),
      /判斷正確/,
    );

    await desktopPage.screenshot({
      path: path.join(screenshotDir, 'm09-01-sub1-dry-distillation-1280x720.png'),
    });

    await desktopPage.getByTestId('m09-sample-unknown_b').click();
    await desktopPage.getByTestId('m09-guess-inorganic-btn').click();
    assert.match(
      await desktopPage.getByTestId('m09-dry-classification-feedback').innerText(),
      /判斷正確/,
    );

    await desktopPage.getByTestId('m09-sample-unknown_c').click();
    await desktopPage.getByTestId('m09-guess-organic-btn').click();
    assert.match(
      await desktopPage.getByTestId('m09-dry-classification-feedback').innerText(),
      /判斷正確/,
    );

    await desktopPage.getByTestId('m09-mission-check-M09-T1').click();
    assert.match(
      await desktopPage.getByTestId('m09-mission-feedback').innerText(),
      /過關！/,
    );
    assert.match(
      await desktopPage.getByTestId('m09-mission-progress-badge').innerText(),
      /已通關 1 \/ 3/,
    );

    // 任務 2：子實驗 2 戊醇＋乙酸濃硫酸水浴酯化香蕉油 + 鏈狀 vs 網狀聚合物比較
    await desktopPage.getByTestId('mission-card-M09-T2').click();
    await desktopPage.getByTestId('m09-mission-jump-M09-T2').click();
    await desktopPage
      .getByTestId('m09-subexp-ester-polymers')
      .waitFor({ state: 'visible' });

    await desktopPage.getByTestId('m09-alcohol-pentanol').click();
    await desktopPage.getByTestId('m09-acid-acetic_acid').click();
    await desktopPage.getByTestId('m09-catalyst-btn').click();
    await desktopPage.getByRole('button', { name: '水浴 (70°C)' }).click();
    await desktopPage.getByTestId('m09-pour-water-btn').click();

    assert.match(
      await desktopPage.getByTestId('m09-ester-product-name').innerText(),
      /乙酸戊酯/,
    );
    assert.match(
      await desktopPage.getByTestId('m09-ester-aroma').innerText(),
      /香蕉香/,
    );

    const sub2EsterAudit = await assertAllTouchTargetsAndNoOverflow(
      desktopPage,
      '1280x720 M09 Sub2 ester',
    );
    await assertCleanScienceText(desktopPage, '1280x720 M09 Sub2 ester');
    await desktopPage.screenshot({
      path: path.join(screenshotDir, 'm09-02-sub2-esterification-1280x720.png'),
    });

    await desktopPage.getByTestId('m09-sub2-tab-polymers').click();
    await desktopPage.getByTestId('m09-panel-polymers').waitFor({ state: 'visible' });
    await desktopPage.getByTestId('m09-polymer-pe').click();
    await desktopPage.getByRole('button', { name: '加熱 (150°C)' }).click();
    assert.match(
      await desktopPage.getByTestId('m09-polymer-phase-badge').innerText(),
      /軟化流動可重塑/,
    );

    await desktopPage.getByTestId('m09-polymer-bakelite').click();
    await desktopPage.getByRole('button', { name: '高溫 (310°C)' }).click();
    assert.match(
      await desktopPage.getByTestId('m09-polymer-phase-badge').innerText(),
      /高溫焦黑碳化/,
    );

    const sub2PolymerAudit = await assertAllTouchTargetsAndNoOverflow(
      desktopPage,
      '1280x720 M09 Sub2 polymers',
    );
    await desktopPage.screenshot({
      path: path.join(screenshotDir, 'm09-03-sub2-polymers-1280x720.png'),
    });

    await desktopPage.getByTestId('m09-t2-choice-chain_thermoplastic').click();
    await desktopPage.getByTestId('m09-mission-check-M09-T2').click();
    assert.match(
      await desktopPage.getByTestId('m09-mission-feedback').innerText(),
      /過關！/,
    );
    assert.match(
      await desktopPage.getByTestId('m09-mission-progress-badge').innerText(),
      /已通關 2 \/ 3/,
    );

    // 任務 3：子實驗 3 肥皂皂化鹽析 + 微胞乳化去污達 90% 以上 + 硬水比較
    await desktopPage.getByTestId('mission-card-M09-T3').click();
    await desktopPage.getByTestId('m09-mission-jump-M09-T3').click();
    await desktopPage
      .getByTestId('m09-subexp-soap-micelle')
      .waitFor({ state: 'visible' });

    await desktopPage.getByTestId('m09-soap-naoh-btn').click();
    await desktopPage.getByTestId('m09-soap-ethanol-btn').click();
    await desktopPage.getByTestId('m09-soap-temp-75').click();
    await desktopPage.getByTestId('m09-soap-stir-8').click();
    assert.match(
      await desktopPage.getByTestId('m09-sap-status-badge').innerText(),
      /\d+\s*%/,
    );

    await desktopPage.getByTestId('m09-brine-40').click();
    assert.match(
      await desktopPage.getByTestId('m09-salt-layer-result').innerText(),
      /肥皂析出浮於上層/,
    );
    await desktopPage.screenshot({
      path: path.join(screenshotDir, 'm09-04a-sub3-saponification-1280x720.png'),
    });

    await desktopPage.getByTestId('m09-surfactant-70').click();
    assert.match(
      await desktopPage.getByTestId('m09-micelle-clean-badge').innerText(),
      /100\s*%/,
    );

    await desktopPage.getByTestId('m09-water-hard-btn').click();
    assert.match(
      await desktopPage.getByTestId('m09-hard-water-compare').innerText(),
      /白色鈣鎂皂垢沉澱/,
    );

    await desktopPage.getByTestId('m09-mission-check-M09-T3').click();
    assert.match(
      await desktopPage.getByTestId('m09-mission-feedback').innerText(),
      /過關！/,
    );
    assert.match(
      await desktopPage.getByTestId('m09-mission-progress-badge').innerText(),
      /已通關 3 \/ 3/,
    );

    const sub3Audit = await assertAllTouchTargetsAndNoOverflow(
      desktopPage,
      '1280x720 M09 Sub3 soap',
    );
    await assertCleanScienceText(desktopPage, '1280x720 M09 Sub3 soap');
    await desktopPage.screenshot({
      path: path.join(screenshotDir, 'm09-04-sub3-soap-micelle-1280x720.png'),
    });

    // 切換模式不清空過關進度且維持暫停
    await desktopPage.getByTestId('mode-explore').click();
    await desktopPage.getByTestId('explore-panel').waitFor({ state: 'visible' });
    await desktopPage.getByTestId('mode-mission').click();
    assert.match(
      await desktopPage.getByTestId('m09-mission-progress-badge').innerText(),
      /已通關 3 \/ 3/,
    );
    assert.equal(
      await desktopPage.getByTestId('playback-toggle').getAttribute('aria-pressed'),
      'false',
    );
    await desktopContext.close();

    // 2. 平板橫向 1024x768 觸控測試
    const tabletLandscapeContext = await browser.newContext({
      viewport: { width: 1024, height: 768 },
      hasTouch: true,
    });
    const tabletLandscapePage = await tabletLandscapeContext.newPage();
    tabletLandscapePage.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(`[1024x768] ${msg.text()}`);
      }
    });
    tabletLandscapePage.on('pageerror', (err) => {
      pageErrors.push(`[1024x768] ${err.message}`);
    });

    await tabletLandscapePage.goto(url, { waitUntil: 'networkidle' });
    await tabletLandscapePage.getByTestId('grade-band-8B').tap();
    await tabletLandscapePage.getByTestId('module-tab-M09').tap();
    await tabletLandscapePage.getByTestId('m09-subtab-sub3_soap_detergent').tap();
    await tabletLandscapePage.getByTestId('m09-soap-naoh-btn').tap();
    await tabletLandscapePage.getByTestId('m09-soap-ethanol-btn').tap();
    await tabletLandscapePage.getByTestId('m09-soap-temp-75').tap();
    await tabletLandscapePage.getByTestId('m09-soap-stir-8').tap();
    await tabletLandscapePage.getByTestId('m09-brine-40').tap();
    await tabletLandscapePage.getByTestId('m09-surfactant-70').tap();

    const landscapeAudit = await assertAllTouchTargetsAndNoOverflow(
      tabletLandscapePage,
      '1024x768 M09 Sub3',
    );
    await assertCleanScienceText(tabletLandscapePage, '1024x768 M09 Sub3');
    await tabletLandscapePage.screenshot({
      path: path.join(screenshotDir, 'm09-05-tablet-landscape-1024x768.png'),
    });
    await tabletLandscapeContext.close();

    // 3. 平板直向 768x1024 觸控測試
    const tabletPortraitContext = await browser.newContext({
      viewport: { width: 768, height: 1024 },
      hasTouch: true,
    });
    const tabletPortraitPage = await tabletPortraitContext.newPage();
    tabletPortraitPage.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(`[768x1024] ${msg.text()}`);
      }
    });
    tabletPortraitPage.on('pageerror', (err) => {
      pageErrors.push(`[768x1024] ${err.message}`);
    });

    await tabletPortraitPage.goto(url, { waitUntil: 'networkidle' });
    await tabletPortraitPage.getByTestId('grade-band-8B').tap();
    await tabletPortraitPage.getByTestId('module-tab-M09').tap();
    await tabletPortraitPage.getByTestId('mode-mission').tap();
    await tabletPortraitPage.getByTestId('m09-subtab-sub3_soap_detergent').tap();
    await tabletPortraitPage.getByTestId('mission-card-M09-T3').tap();
    await tabletPortraitPage.waitForTimeout(200);

    const portraitAudit = await assertAllTouchTargetsAndNoOverflow(
      tabletPortraitPage,
      '768x1024 M09 mission',
    );
    await assertCleanScienceText(tabletPortraitPage, '768x1024 M09 mission');
    await tabletPortraitPage.screenshot({
      path: path.join(screenshotDir, 'm09-06-tablet-portrait-768x1024.png'),
    });
    await tabletPortraitContext.close();

    assert.deepEqual(consoleErrors, [], `Console errors: ${consoleErrors.join('; ')}`);
    assert.deepEqual(pageErrors, [], `Page errors: ${pageErrors.join('; ')}`);
    assert.deepEqual(
      failedResponses,
      [],
      `HTTP >= 400 responses: ${failedResponses.join('; ')}`,
    );

    console.log(
      JSON.stringify(
        {
          status: 'PASS',
          missionsPassed: ['M09-T1', 'M09-T2', 'M09-T3'],
          consoleErrors: 0,
          pageErrors: 0,
          audits: {
            sub1Desktop: sub1Audit,
            sub2EsterDesktop: sub2EsterAudit,
            sub2PolymerDesktop: sub2PolymerAudit,
            sub3Desktop: sub3Audit,
            tablet1024x768: landscapeAudit,
            tablet768x1024: portraitAudit,
          },
          screenshots: [
            'tests/e2e/screenshots/m09-01-sub1-dry-distillation-1280x720.png',
            'tests/e2e/screenshots/m09-02-sub2-esterification-1280x720.png',
            'tests/e2e/screenshots/m09-03-sub2-polymers-1280x720.png',
            'tests/e2e/screenshots/m09-04a-sub3-saponification-1280x720.png',
            'tests/e2e/screenshots/m09-04-sub3-soap-micelle-1280x720.png',
            'tests/e2e/screenshots/m09-05-tablet-landscape-1024x768.png',
            'tests/e2e/screenshots/m09-06-tablet-portrait-768x1024.png',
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
