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

const DARK_EXCEPTION_MODULES = new Set(['M03', 'M04', 'M13']);
const STATIC_INITIAL_MODULES = new Set(['M01', 'M04', 'M06', 'M08', 'M09', 'M10']);
const MICRO_SYNC_MODULES = new Set(['M02', 'M05', 'M07', 'M08', 'M09']);

const ALL_MODULES = [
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

async function switchModuleViaCatalog(page, modId, useTap = false) {
  const openBtn = page.getByTestId('unit-catalog-toggle');
  if (useTap) {
    await openBtn.tap();
  } else {
    await openBtn.click();
  }
  await page.getByTestId('unit-catalog-modal').waitFor({ state: 'visible' });
  const modBtn = page.getByTestId(`module-tab-${modId}`);
  if (useTap) {
    await modBtn.tap();
  } else {
    await modBtn.click();
  }
  await page.getByTestId('macro-canvas-stage').waitFor({ state: 'visible' });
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
    // 1. 桌面橫向 1280x720：驗證巨幅滿寬舞台、單列頂欄、按需右側抽屜、離線 QR 分享與全 13 單元懶載入
    const desktopContext = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      hasTouch: false,
    });
    const desktopPage = await desktopContext.newPage();
    const initialRequestedUnits = new Set();

    desktopPage.on('request', (req) => {
      const m = req.url().match(/unit-(m\d{2})-/i);
      if (m) initialRequestedUnits.add(m[1].toUpperCase());
    });
    desktopPage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`[1280x720] ${msg.text()}`);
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
    await desktopPage.getByTestId('macro-canvas-stage').waitFor({ state: 'visible' });

    // 確認首頁只懶載入 M01，絕未下載其餘 12 個單元 chunk！
    assert.deepEqual(
      Array.from(initialRequestedUnits),
      ['M01'],
      `Initial load should ONLY fetch M01 chunk, fetched: ${Array.from(initialRequestedUnits).join(', ')}`,
    );

    // 確認靜態單元 M01 隱藏不必要播放鈕（保留重設）、右側抽屜預設收合、主舞台吃滿巨幅面積
    assert.equal(await desktopPage.getByTestId('playback-toggle').count(), 0);
    await desktopPage.getByTestId('playback-reset').waitFor({ state: 'visible' });
    assert.equal(await desktopPage.getByTestId('right-tool-drawer').count(), 0);
    const stageRect = await desktopPage.getByTestId('giant-main-stage').boundingBox();
    assert.ok(
      stageRect && stageRect.width >= 1200 && stageRect.height >= 600,
      `Giant main stage must dominate viewport (>=1200x600 on 1280x720), got ${JSON.stringify(stageRect)}`,
    );

    const desktopAudit = await assertAllTouchTargetsAndNoOverflow(desktopPage, '1280x720');
    await assertCleanScienceText(desktopPage, '1280x720 M01 giant stage');
    await desktopPage.screenshot({
      path: path.join(screenshotDir, '01-desktop-1280x720-m01-giant.png'),
    });

    // 測試分享 QR Code 彈窗（離線 SVG）
    await desktopPage.getByTestId('share-unit-button').click();
    await desktopPage.getByTestId('share-unit-modal').waitFor({ state: 'visible' });
    await desktopPage.getByTestId('share-qr-svg').waitFor({ state: 'visible' });
    const shareUrlVal = await desktopPage.getByTestId('share-url-input').inputValue();
    assert.match(shareUrlVal, /\?unit=M01/);
    await desktopPage.getByTestId('share-toggle-sub').click();
    const shareUrlWithSub = await desktopPage.getByTestId('share-url-input').inputValue();
    assert.match(shareUrlWithSub, /\?unit=M01&sub=1/);
    await desktopPage.screenshot({
      path: path.join(screenshotDir, '02-desktop-1280x720-share-qr.png'),
    });
    await desktopPage.getByTestId('share-modal-close').click();

    // 驗證全站 M01–M13 經單元目錄按需切換、物理暗底例外與純科學字樣
    for (const modId of ALL_MODULES) {
      if (modId !== 'M01') {
        await switchModuleViaCatalog(desktopPage, modId);
      }
      const theme = await desktopPage
        .getByTestId('macro-canvas-stage')
        .getAttribute('data-canvas-theme');
      const expectedTheme = DARK_EXCEPTION_MODULES.has(modId) ? 'dark-exception' : 'light';
      assert.equal(theme, expectedTheme, `Module ${modId} canvas theme mismatch`);
      if (STATIC_INITIAL_MODULES.has(modId)) {
        assert.equal(await desktopPage.getByTestId('playback-toggle').count(), 0);
      } else {
        assert.equal(
          await desktopPage.getByTestId('playback-toggle').getAttribute('aria-pressed'),
          'false',
        );
      }
      assert.equal(
        await desktopPage.getByTestId('drawer-tab-micro').count(),
        MICRO_SYNC_MODULES.has(modId) ? 1 : 0,
      );
      await assertCleanScienceText(desktopPage, `1280x720 ${modId}`);
    }

    // 拍下 M13 巨幅深色太空軌道全覽
    await desktopPage.screenshot({
      path: path.join(screenshotDir, '03-desktop-1280x720-m13-giant.png'),
    });

    // 切換 M04 測試按需開啟右側「任務」「微觀」「圖表」抽屜與收合後單行任務條
    await switchModuleViaCatalog(desktopPage, 'M04');
    await desktopPage.getByTestId('drawer-tab-mission').click();
    await desktopPage.getByTestId('right-tool-drawer').waitFor({ state: 'visible' });
    await desktopPage.getByTestId('mission-drawer-host').waitFor({ state: 'visible' });
    await assertAllTouchTargetsAndNoOverflow(desktopPage, '1280x720 M04 mission drawer');
    await desktopPage.screenshot({
      path: path.join(screenshotDir, '04-desktop-1280x720-m04-mission-drawer.png'),
    });

    // 收合抽屜，驗證極薄單行任務條出現且舞台恢復全寬
    await desktopPage.getByTestId('right-drawer-close').click();
    await desktopPage.getByTestId('mission-mini-banner').waitFor({ state: 'visible' });

    // 開啟圖表抽屜確認正常掛載，並切換 M02 確認微觀抽屜正常掛載
    await desktopPage.getByTestId('drawer-tab-data').click();
    await desktopPage.getByTestId('data-slot').waitFor({ state: 'visible' });
    await desktopPage.getByTestId('right-drawer-close').click();
    await switchModuleViaCatalog(desktopPage, 'M02');
    await desktopPage.getByTestId('drawer-tab-micro').click();
    await desktopPage.getByTestId('micro-slot').waitFor({ state: 'visible' });
    await desktopPage.getByTestId('right-drawer-close').click();

    await desktopContext.close();

    // 2. 學生平板單一單元直連模式（1024x768 觸控）：驗證 ?unit=M10&sub=4 只下載 M10 chunk、隱藏 13 單元選單
    const soloContext = await browser.newContext({
      viewport: { width: 1024, height: 768 },
      hasTouch: true,
    });
    const soloPage = await soloContext.newPage();
    const soloRequestedUnits = new Set();
    soloPage.on('request', (req) => {
      const m = req.url().match(/unit-(m\d{2})-/i);
      if (m) soloRequestedUnits.add(m[1].toUpperCase());
    });
    soloPage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`[solo-1024x768] ${msg.text()}`);
    });
    soloPage.on('pageerror', (err) => {
      pageErrors.push(`[solo-1024x768] ${err.message}`);
    });

    await soloPage.goto(`${url}?unit=M10&sub=4`, { waitUntil: 'networkidle' });
    await soloPage.getByTestId('m10-module').waitFor({ state: 'visible' });

    // 嚴格驗證：學生開啟 M10 直連時只下載 M10 單一單元 chunk，不下載其他 12 單元！
    assert.deepEqual(
      Array.from(soloRequestedUnits),
      ['M10'],
      `Solo mode ?unit=M10&sub=4 must ONLY load M10 chunk, loaded: ${Array.from(soloRequestedUnits).join(', ')}`,
    );
    // 嚴格驗證：防分心隱藏單元總目錄與分享鈕
    assert.equal(await soloPage.getByTestId('unit-catalog-toggle').count(), 0);
    assert.equal(await soloPage.getByTestId('share-unit-button').count(), 0);

    const soloStageRect = await soloPage.getByTestId('giant-main-stage').boundingBox();
    assert.ok(
      soloStageRect && soloStageRect.width >= 980 && soloStageRect.height >= 640,
      `iPad landscape solo stage should fill viewport (>=980x640), got ${JSON.stringify(soloStageRect)}`,
    );

    const landscapeAudit = await assertAllTouchTargetsAndNoOverflow(
      soloPage,
      '1024x768 solo M10 sub4',
    );
    await assertCleanScienceText(soloPage, '1024x768 solo M10 sub4');
    await soloPage.screenshot({
      path: path.join(screenshotDir, '05-tablet-landscape-1024x768-solo-m10-sub4.png'),
    });
    await soloContext.close();

    // 3. 平板直向 768x1024（觸控）：驗證單一單元直連 M04 透鏡光路
    const portraitContext = await browser.newContext({
      viewport: { width: 768, height: 1024 },
      hasTouch: true,
    });
    const portraitPage = await portraitContext.newPage();
    portraitPage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`[768x1024] ${msg.text()}`);
    });
    portraitPage.on('pageerror', (err) => {
      pageErrors.push(`[768x1024] ${err.message}`);
    });

    await portraitPage.goto(`${url}?unit=M04&sub=2`, { waitUntil: 'networkidle' });
    await portraitPage.getByTestId('macro-canvas-stage').waitFor({ state: 'visible' });
    const portraitAudit = await assertAllTouchTargetsAndNoOverflow(
      portraitPage,
      '768x1024 solo M04 sub2',
    );
    await assertCleanScienceText(portraitPage, '768x1024 solo M04 sub2');
    await portraitPage.screenshot({
      path: path.join(screenshotDir, '06-tablet-portrait-768x1024-solo-m04-sub2.png'),
    });
    await portraitContext.close();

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
          modulesChecked: 13,
          initialChunksLoaded: Array.from(initialRequestedUnits),
          soloM10ChunksLoaded: Array.from(soloRequestedUnits),
          stageRect1280x720: stageRect,
          soloStageRect1024x768: soloStageRect,
          consoleErrors: 0,
          pageErrors: 0,
          audits: {
            desktop1280x720: desktopAudit,
            tablet1024x768Solo: landscapeAudit,
            tablet768x1024Solo: portraitAudit,
          },
          screenshots: [
            'tests/e2e/screenshots/01-desktop-1280x720-m01-giant.png',
            'tests/e2e/screenshots/02-desktop-1280x720-share-qr.png',
            'tests/e2e/screenshots/03-desktop-1280x720-m13-giant.png',
            'tests/e2e/screenshots/04-desktop-1280x720-m04-mission-drawer.png',
            'tests/e2e/screenshots/05-tablet-landscape-1024x768-solo-m10-sub4.png',
            'tests/e2e/screenshots/06-tablet-portrait-768x1024-solo-m04-sub2.png',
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
