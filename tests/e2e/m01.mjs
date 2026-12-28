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

async function pointerDrag(page, fromLocator, toLocator) {
  const fromBox = await fromLocator.boundingBox();
  const toBox = await toLocator.boundingBox();
  assert.ok(fromBox && toBox, 'Drag source or target bounding box missing');
  const sx = fromBox.x + fromBox.width / 2;
  const sy = fromBox.y + fromBox.height / 2;
  const tx = toBox.x + toBox.width / 2;
  const ty = toBox.y + toBox.height / 2;
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  await page.mouse.move(tx, ty, { steps: 10 });
  await page.mouse.up();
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
    // 1. 桌面橫向 1280x720：完整走訪 M01 四個互動場景、拖曳砝碼與數量限制、通過全部 3 題過關任務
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
    await page.getByTestId('m01-module-root').waitFor({ state: 'visible' });
    assert.equal(
      await page.getByTestId('macro-canvas-stage').getAttribute('data-canvas-theme'),
      'light',
    );
    // 靜態單元隱藏不必要播放鈕，減少頂欄雜訊
    assert.equal(await page.getByTestId('playback-toggle').count(), 0);

    // 子實驗 1A：直尺真實鉛筆圖樣（主直尺＋放大鏡同步呈現）+ 判讀 6.45 + 驗證多次紀錄具估計值微差
    const pencilCount = await page.locator('[data-object-kind="pencil"]').count();
    assert.ok(pencilCount >= 2, `Expected real pencil SVG in both ruler and magnifier, got ${pencilCount}`);
    await page.getByTestId('m01-ruler-input').fill('6.45');
    await page.getByTestId('m01-ruler-check').click();
    assert.match(await page.getByTestId('m01-ruler-feedback').innerText(), /判讀完全正確/);

    // 連續點擊「記錄」3 次並開啟多次紀錄面板，驗證最後一位估計值呈現真實波動差異
    await page.getByTestId('m01-ruler-add-sample').click();
    await page.getByTestId('m01-ruler-add-sample').click();
    await page.getByTestId('m01-ruler-add-sample').click();
    await page.getByTestId('m01-toggle-repeated-panel').click();
    const sampleTexts = await page
      .getByTestId('m01-repeated-samples-list')
      .locator('button')
      .allInnerTexts();
    const numericVals = sampleTexts.map((t) => Number((t.match(/\d+\.\d+/) || ['0'])[0]));
    assert.equal(numericVals.length, 3);
    assert.ok(
      new Set(numericVals).size >= 2,
      `Repeated records must show estimated-digit variation, got: ${JSON.stringify(numericVals)}`,
    );

    const sub1RulerAudit = await assertTouchTargetsAndNoOverflow(page, '1280x720 SubExp1A Ruler');
    await assertCleanScienceText(page, '1280x720 SubExp1A Ruler');
    await page.screenshot({
      path: path.join(screenshotDir, 'm01-desktop-sub1a-ruler.png'),
    });
    await page.getByTestId('m01-toggle-repeated-panel').click();

    // 子實驗 1B：量筒凹液面切回平視，驗證視線虛線完整存在且不被遮擋 + 判讀 46.5
    await page.getByTestId('m01-tab-cylinder').click();
    await page.getByTestId('m01-view-eye-level').click();
    const sightline = page.getByTestId('m01-cyl-sightline');
    await sightline.waitFor({ state: 'attached' });
    const sightAttrs = await sightline.evaluate((el) => ({
      x1: Number(el.getAttribute('x1')),
      x2: Number(el.getAttribute('x2')),
      dash: el.getAttribute('stroke-dasharray'),
    }));
    assert.ok(Math.abs(sightAttrs.x1 - sightAttrs.x2) > 150, `Sightline too short: ${JSON.stringify(sightAttrs)}`);
    assert.ok(sightAttrs.dash, 'Sightline must be dashed');
    assert.equal(await page.getByTestId('m01-cyl-apparent-badge').count(), 0);
    await page.getByTestId('m01-cyl-input').fill('46.5');
    await page.getByTestId('m01-cyl-check').click();
    assert.match(await page.getByTestId('m01-cyl-feedback').innerText(), /平視判讀正確/);

    const sub1CylAudit = await assertTouchTargetsAndNoOverflow(page, '1280x720 SubExp1B Cylinder');
    await assertCleanScienceText(page, '1280x720 SubExp1B Cylinder');
    await page.screenshot({
      path: path.join(screenshotDir, 'm01-desktop-sub1b-cylinder.png'),
    });

    // 子實驗 2：上皿天平歸零、拖曳鋁塊至左盤、拖曳限量 20g 砝碼兩次至右盤（驗證數量歸零鎖定）
    await page.getByTestId('m01-subtab-sub2_balance').click();
    await page.getByTestId('m01-subexp-balance').waitFor({ state: 'visible' });
    await page.getByTestId('m01-balance-auto-zero').click();

    await pointerDrag(
      page,
      page.getByTestId('m01-balance-mat-aluminum'),
      page.getByTestId('m01-left-pan-dropzone'),
    );
    await page.getByTestId('m01-left-pan-object').waitFor({ state: 'visible' });

    assert.equal(await page.getByTestId('m01-weight-slot-20g').getAttribute('data-remaining'), '2');
    await pointerDrag(
      page,
      page.getByTestId('m01-weight-slot-20g'),
      page.getByTestId('m01-right-pan-dropzone'),
    );
    assert.equal(await page.getByTestId('m01-weight-slot-20g').getAttribute('data-remaining'), '1');
    await pointerDrag(
      page,
      page.getByTestId('m01-weight-slot-20g'),
      page.getByTestId('m01-right-pan-dropzone'),
    );
    assert.equal(await page.getByTestId('m01-weight-slot-20g').getAttribute('data-remaining'), '0');
    assert.equal(await page.getByTestId('m01-weight-slot-20g').isDisabled(), true);
    assert.match(await page.getByTestId('m01-balance-apparent-mass').innerText(), /40\.0 g/);

    const sub2Audit = await assertTouchTargetsAndNoOverflow(page, '1280x720 SubExp2 Balance');
    await assertCleanScienceText(page, '1280x720 SubExp2 Balance');
    await page.screenshot({
      path: path.join(screenshotDir, 'm01-desktop-sub2-balance.png'),
    });

    // 子實驗 3：排水法與多材質密度探究（拖曳未知金屬 A 至電子秤與量筒 + 拖曳浮體木塊壓入細針法）
    await page.getByTestId('m01-subtab-sub3_density').click();
    await page.getByTestId('m01-subexp-density').waitFor({ state: 'visible' });

    // 確認雙儀器主區與底部材質托盤零重疊
    const cylBox = await page.getByTestId('m01-density-cylinder-dropzone').boundingBox();
    const trayBox = await page.getByTestId('m01-density-specimen-tray').boundingBox();
    assert.ok(
      cylBox && trayBox && cylBox.y + cylBox.height <= trayBox.y + 2,
      `Cylinder dropzone overlaps specimen tray: cyl=${JSON.stringify(cylBox)}, tray=${JSON.stringify(trayBox)}`,
    );

    // 拖曳未知金屬 A 到電子秤秤重，再拖入量筒測排水體積，記錄標準與大尺寸兩筆 (V, M)
    await pointerDrag(
      page,
      page.getByTestId('m01-material-unknown_a'),
      page.getByTestId('m01-density-scale-dropzone'),
    );
    await pointerDrag(
      page,
      page.getByTestId('m01-density-scale-object'),
      page.getByTestId('m01-density-cylinder-dropzone'),
    );
    await page.getByTestId('m01-record-vm-btn').click();
    await page.getByTestId('m01-size-large').click();
    await page.getByTestId('m01-record-vm-btn').click();

    // 切回標準尺寸並開啟鑑別浮動面板，鑑別未知金屬 A 為鋁塊
    await page.getByTestId('m01-size-standard').click();
    await page.getByTestId('m01-density-toggle-inquiry').click();
    await page.getByTestId('m01-guess-mat-aluminum').click();
    assert.match(await page.getByTestId('m01-unknown-guess-feedback').innerText(), /鑑別正確/);
    await page.getByTestId('m01-density-toggle-inquiry').click();

    // 拖曳木塊至電子秤再拖入量筒 -> 驗證出現浮體體積誤差警告並改用壓入細針法
    await pointerDrag(
      page,
      page.getByTestId('m01-material-wood'),
      page.getByTestId('m01-density-scale-dropzone'),
    );
    await pointerDrag(
      page,
      page.getByTestId('m01-density-scale-object'),
      page.getByTestId('m01-density-cylinder-dropzone'),
    );
    await page.getByTestId('m01-floating-error-warning').waitFor({ state: 'visible' });
    await page.getByTestId('m01-switch-to-needle-btn').click();
    assert.match(await page.getByTestId('m01-density-result-value').innerText(), /0\.60 g\/cm³/);
    await page.getByTestId('m01-record-vm-btn').click();

    // 確認右側圖表抽屜收到數據點（3 筆直尺 + 3 筆密度 = 6 筆）
    await page.getByTestId('drawer-tab-data').click();
    assert.match(await page.getByTestId('data-point-count').innerText(), /6 筆數據點/);
    await page.getByTestId('right-drawer-close').click();

    const sub3Audit = await assertTouchTargetsAndNoOverflow(page, '1280x720 SubExp3 Density');
    await assertCleanScienceText(page, '1280x720 SubExp3 Density');
    await page.screenshot({
      path: path.join(screenshotDir, 'm01-desktop-sub3-density.png'),
    });

    // 開啟右側過關任務抽屜，完成全部 3 題過關任務
    await page.getByTestId('drawer-tab-mission').click();
    await page.getByTestId('mission-drawer-host').waitFor({ state: 'visible' });

    await page.getByTestId('mission-card-M01-T1').click();
    await page.getByTestId('m01-mission-check-M01-T1').click();
    assert.match(await page.getByTestId('m01-mission-feedback').innerText(), /過關/);

    await page.getByTestId('mission-card-M01-T2').click();
    await page.getByTestId('m01-t2-density-input').fill('2.70');
    await page.getByTestId('m01-t2-material-select').selectOption('aluminum');
    await page.getByTestId('m01-mission-check-M01-T2').click();
    assert.match(await page.getByTestId('m01-mission-feedback').innerText(), /過關/);

    await page.getByTestId('mission-card-M01-T3').click();
    await page.getByTestId('m01-t3-volume-input').fill('25.0');
    await page.getByTestId('m01-t3-density-input').fill('0.60');
    await page.getByTestId('m01-mission-check-M01-T3').click();
    assert.match(await page.getByTestId('m01-mission-feedback').innerText(), /過關/);
    assert.match(await page.getByTestId('m01-mission-progress-badge').innerText(), /已通關 3 \/ 3/);

    const missionAudit = await assertTouchTargetsAndNoOverflow(page, '1280x720 Missions');
    await assertCleanScienceText(page, '1280x720 Missions');
    await page.screenshot({
      path: path.join(screenshotDir, 'm01-desktop-missions-passed.png'),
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
    await landscapePage.getByTestId('m01-subtab-sub2_balance').tap();
    await landscapePage.getByTestId('m01-subexp-balance').waitFor({ state: 'visible' });
    const landscapeAudit = await assertTouchTargetsAndNoOverflow(landscapePage, '1024x768 Balance');
    await assertCleanScienceText(landscapePage, '1024x768 Balance');
    await landscapePage.screenshot({
      path: path.join(screenshotDir, 'm01-tablet-landscape-1024x768.png'),
    });
    await landscapeContext.close();

    // 3. 平板直向 768x1024（真實觸控 tap + 量筒視角）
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
    await portraitPage.getByTestId('m01-subtab-sub3_density').tap();
    await portraitPage.getByTestId('m01-method-sinker').tap();
    const portraitAudit = await assertTouchTargetsAndNoOverflow(portraitPage, '768x1024 SubExp3');
    await assertCleanScienceText(portraitPage, '768x1024 SubExp3');
    await portraitPage.screenshot({
      path: path.join(screenshotDir, 'm01-tablet-portrait-768x1024.png'),
    });
    await portraitContext.close();

    assert.deepEqual(consoleErrors, [], `Console errors: ${consoleErrors.join('; ')}`);
    assert.deepEqual(pageErrors, [], `Page errors: ${pageErrors.join('; ')}`);
    assert.deepEqual(failedResponses, [], `HTTP >= 400 responses: ${failedResponses.join('; ')}`);

    console.log(
      JSON.stringify(
        {
          status: 'PASS',
          missionsPassed: 3,
          consoleErrors: 0,
          pageErrors: 0,
          audits: {
            desktopSub1A: sub1RulerAudit,
            desktopSub1B: sub1CylAudit,
            desktopSub2: sub2Audit,
            desktopSub3: sub3Audit,
            desktopMissions: missionAudit,
            tablet1024x768: landscapeAudit,
            tablet768x1024: portraitAudit,
          },
          screenshots: [
            'tests/e2e/screenshots/m01-desktop-sub1a-ruler.png',
            'tests/e2e/screenshots/m01-desktop-sub1b-cylinder.png',
            'tests/e2e/screenshots/m01-desktop-sub2-balance.png',
            'tests/e2e/screenshots/m01-desktop-sub3-density.png',
            'tests/e2e/screenshots/m01-desktop-missions-passed.png',
            'tests/e2e/screenshots/m01-tablet-landscape-1024x768.png',
            'tests/e2e/screenshots/m01-tablet-portrait-768x1024.png',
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
