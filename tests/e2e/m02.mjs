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

async function dragByOffset(page, locator, dx, dy, steps = 8) {
  const box = await locator.boundingBox();
  assert.ok(box, 'Drag source bounding box must exist');
  const startX = box.x + box.width / 2;
  const startY = box.y + box.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + dx, startY + dy, { steps });
  await page.mouse.up();
}

async function dragSvgCoord(page, svgLocator, fromSvgX, fromSvgY, toSvgX, toSvgY, _viewW, _viewH, steps = 8) {
  const coords = await svgLocator.evaluate(
    (svg, { fx, fy, tx, ty }) => {
      const ctm = svg.getScreenCTM();
      if (!ctm) return null;
      const p1 = svg.createSVGPoint();
      p1.x = fx;
      p1.y = fy;
      const s = p1.matrixTransform(ctm);
      const p2 = svg.createSVGPoint();
      p2.x = tx;
      p2.y = ty;
      const e = p2.matrixTransform(ctm);
      return { sx: s.x, sy: s.y, ex: e.x, ey: e.y };
    },
    { fx: fromSvgX, fy: fromSvgY, tx: toSvgX, ty: toSvgY },
  );
  assert.ok(coords, 'SVG getScreenCTM must exist');
  await page.mouse.move(coords.sx, coords.sy);
  await page.mouse.down();
  await page.mouse.move(coords.ex, coords.ey, { steps });
  await page.mouse.up();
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
    // 1. 桌面橫向 1280x720：M02 全部 3 個子實驗手勢操作與 4 題過關任務實測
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

    await page.goto(`${url}?unit=M02`, { waitUntil: 'networkidle' });
    await page.getByTestId('m02-module-root').waitFor({ state: 'visible' });
    assert.equal(
      await page.getByTestId('macro-canvas-stage').getAttribute('data-canvas-theme'),
      'light',
    );

    // ===== 子實驗 1：吸濾瓶真實拖曳組裝 + 側管導氣管 + 薊頭漏斗拉柄 + 倒水動畫 + 集氣檢驗 =====
    await page.getByTestId('m02-sub1-gas-collection').waitFor({ state: 'visible' });
    const gasSvg = page.locator('[data-testid="m02-sub1-gas-collection"] svg[role="img"]').first();

    // 1. 拖曳 MnO2 藥匙 -> 吸濾瓶
    await dragSvgCoord(page, gasSvg, 48, 51, 161, 200, 680, 320);
    // 2. 拖曳單孔橡皮塞＋薊頭漏斗 -> 吸濾瓶口
    await dragSvgCoord(page, gasSvg, 48, 99, 161, 112, 680, 320);
    await page.getByTestId('m02-gas-assembled-stopper').waitFor({ state: 'visible' });
    // 3. 拖曳橡皮導氣管 -> 吸濾瓶側管（從水槽上方進入水中）
    await dragSvgCoord(page, gasSvg, 48, 147, 220, 134, 680, 320);
    await page.getByTestId('m02-gas-delivery-tube').waitFor({ state: 'visible' });
    // 4. 拖曳薊頭漏斗「⇅」拉柄向下浸入液面下
    await dragSvgCoord(page, gasSvg, 128, 46, 128, 192, 680, 320);
    // 5. 拖曳雙氧水瓶 -> 薊頭漏斗口觸發緩慢倒水動畫
    await dragSvgCoord(page, gasSvg, 48, 195, 161, 55, 680, 320);
    await page.getByTestId('m02-gas-pouring-anim').waitFor({ state: 'visible' });
    await page.waitForTimeout(350);
    await page.screenshot({
      path: path.join(screenshotDir, 'm02-desktop-sub1-pouring.png'),
    });
    await page.waitForTimeout(1600);
    assert.match(await page.getByTestId('m02-seal-status-badge').innerText(), /裝置已液封/);
    // 6. 拖曳滿水廣口集氣瓶 -> 水槽
    await dragSvgCoord(page, gasSvg, 48, 243, 406, 160, 680, 320);
    await page.getByTestId('svg-collection-bottle').waitFor({ state: 'visible' });

    // 先排空氣 (32 mL >= 30 mL) -> 拖曳水中導氣管彎口「⇆」深入集氣瓶 -> 收集 O2 -> 拖曳餘燼線香進檢驗瓶
    await page.getByTestId('m02-gas-step-btn').click();
    await page.getByTestId('m02-gas-step-btn').click();
    await page.getByTestId('m02-gas-step-btn').click();
    await page.getByTestId('m02-gas-step-btn').click();
    assert.match(await page.getByTestId('m02-purge-status-badge').innerText(), /初期空氣已排淨/);
    await dragSvgCoord(page, gasSvg, 336, 252, 406, 252, 680, 320);
    await page.getByTestId('m02-gas-step-btn').click();
    await page.getByTestId('m02-gas-step-btn').click();
    await page.getByTestId('m02-gas-step-btn').click();
    assert.match(await page.getByTestId('m02-gas-purity-value').innerText(), /100%/);
    await dragSvgCoord(page, gasSvg, 563, 224, 597, 110, 680, 320);
    assert.match(await page.getByTestId('m02-gas-test-feedback').innerText(), /餘燼線香劇烈復燃/);

    await page.screenshot({
      path: path.join(screenshotDir, 'm02-desktop-sub1-gas.png'),
    });

    // 切換至 CO2 -> 啟動教師示範移動組裝動畫 -> 測試快轉 2× 與跳過 -> 排氣 (35 mL >= 30 mL) -> 集氣 -> 拖曳石灰水滴管檢驗
    await page.getByTestId('m02-select-gas-co2').click();
    await page.getByTestId('m02-gas-reagent-popover-toggle').click();
    await page.getByTestId('m02-gas-quick-assemble-btn').click();
    await page.getByTestId('m02-gas-demo-speed-btn').click();
    await page.getByTestId('m02-gas-demo-skip-btn').click();
    await page.getByTestId('m02-gas-step-btn').click();
    await page.getByTestId('m02-gas-step-btn').click();
    await page.getByTestId('m02-gas-step-btn').click();
    await page.getByTestId('m02-gas-step-btn').click();
    await page.getByTestId('m02-gas-step-btn').click();
    await dragSvgCoord(page, gasSvg, 336, 252, 406, 252, 680, 320);
    await page.getByTestId('m02-gas-step-btn').click();
    await page.getByTestId('m02-gas-step-btn').click();
    await page.getByTestId('m02-gas-step-btn').click();
    await dragSvgCoord(page, gasSvg, 631, 224, 597, 110, 680, 320);
    assert.match(await page.getByTestId('m02-gas-test-feedback').innerText(), /澄清石灰水變混濁/);

    const sub1Audit = await assertTouchTargetsAndNoOverflow(page, '1280x720 M02 SubExp1');
    await assertCleanScienceText(page, '1280x720 M02 SubExp1');

    // ===== 子實驗 2：4 階段真實手勢操作（溶解→濾紙摺疊撕角潤濕→過濾架引流→蒸發結晶） =====
    await page.getByTestId('m02-subtab-sub2_separation').click();
    await page.getByTestId('m02-sub2-separation').waitFor({ state: 'visible' });
    const sepSvg = page.locator('[data-testid="m02-sub2-separation"] svg[role="img"]').first();

    // 階段 1：拖曳量筒倒水 + 播放教師示範攪拌動畫並快轉／跳過
    await dragSvgCoord(page, sepSvg, 124, 175, 340, 110, 680, 310);
    await page.getByTestId('m02-sep-teacher-drawer-btn').click();
    await page.getByTestId('m02-sep-teacher-complete-btn').click();
    await page.getByTestId('m02-sep-demo-speed-btn').click();
    await page.getByTestId('m02-sep-demo-skip-btn').click();

    // 階段 2：真實手勢摺濾紙（對半 -> 1/4 -> 撕外層角 -> 撐開圓錐 -> 放入漏斗 -> 滴水潤濕）
    await page.getByTestId('m02-sep-station-fold_paper').click();
    await dragByOffset(page, page.getByTestId('m02-sep-fold-half-handle'), -120, 0);
    await dragByOffset(page, page.getByTestId('m02-sep-fold-quarter-handle'), 0, 100);
    await page.screenshot({
      path: path.join(screenshotDir, 'm02-desktop-sub2-fold-paper.png'),
    });
    await dragByOffset(page, page.getByTestId('m02-sep-tear-corner-handle'), 45, 45);
    await dragByOffset(page, page.getByTestId('m02-sep-open-cone-handle'), -50, -30);
    await dragSvgCoord(page, sepSvg, 206, 144, 495, 110, 680, 310);
    await page.getByTestId('m02-sep-paper-in-funnel').waitFor({ state: 'visible' });
    await dragSvgCoord(page, sepSvg, 620, 90, 495, 105, 680, 310);

    // 階段 3：拖曳組裝漏斗架、濾紙漏斗、接液燒杯（貼壁）、玻璃棒（三層側）
    await page.getByTestId('m02-sep-station-filter').click();
    await dragSvgCoord(page, sepSvg, 547, 89, 340, 180, 680, 310);
    await dragSvgCoord(page, sepSvg, 621, 89, 365, 125, 680, 310);
    await dragSvgCoord(page, sepSvg, 547, 185, 360, 210, 680, 310);
    await dragSvgCoord(page, sepSvg, 621, 185, 380, 115, 680, 310);
    await page.screenshot({
      path: path.join(screenshotDir, 'm02-desktop-sub2-filter-rig.png'),
    });
    // 播放過濾示範動畫並跳過，再切換至階段 4 蒸發結晶
    await page.getByTestId('m02-sep-teacher-drawer-btn').click();
    await page.getByTestId('m02-sep-teacher-complete-btn').click();
    await page.getByTestId('m02-sep-demo-skip-btn').click();

    await page.getByTestId('m02-sep-station-evaporate').click();
    await page.getByTestId('m02-sep-teacher-drawer-btn').click();
    await page.getByTestId('m02-sep-teacher-complete-btn').click();
    await page.getByTestId('m02-sep-demo-skip-btn').click();
    await page.getByTestId('svg-dish-salt-crystals').waitFor({ state: 'visible' });

    const sub2Audit = await assertTouchTargetsAndNoOverflow(page, '1280x720 M02 SubExp2');
    await assertCleanScienceText(page, '1280x720 M02 SubExp2');
    await page.screenshot({
      path: path.join(screenshotDir, 'm02-desktop-sub2-separation.png'),
    });

    // ===== 子實驗 3：階段 1 電子天平定濃度配製 + 階段 2 實測飽和描點與 80°C → 20°C 降溫結晶 =====
    await page.getByTestId('m02-subtab-sub3_solubility').click();
    await page.getByTestId('m02-sub3-solubility').waitFor({ state: 'visible' });
    const solSvg = page.locator('[data-testid="m02-sub3-solubility"] svg[role="img"]').first();
    // 階段 1：真實拖曳大藥匙 (+10g)、小藥匙 (+1g)、量筒 (+20g 水) 至電子天平上的燒杯
    await dragSvgCoord(page, solSvg, 41, 34, 160, 100, 320, 264);
    await dragSvgCoord(page, solSvg, 41, 84, 160, 100, 320, 264);
    await dragSvgCoord(page, solSvg, 41, 134, 160, 100, 320, 264);
    assert.match((await page.getByTestId('m02-sub3-balance-lcd').textContent()) || '', /31\.0 g/);
    await page.screenshot({
      path: path.join(screenshotDir, 'm02-desktop-sub3-balance.png'),
    });

    // 階段 2：切換至飽和溶解度曲線探究 -> 記錄實測飽和點 -> 開啟理論曲線對照 -> 80°C → 20°C 降溫結晶
    await page.getByTestId('m02-sub3-stage-solubility').click();
    await page.getByTestId('m02-sub3-solute-KNO3').click();
    await page.getByTestId('m02-sub3-teacher-drawer-btn').click();
    await page.getByTestId('m02-sub3-water-input').fill('100');
    await page.getByTestId('m02-sub3-quick-temp-20').click();
    await page.getByTestId('m02-sub3-saturate-btn').click();
    await page.getByTestId('m02-sub3-teacher-drawer-btn').click();
    await page.getByTestId('m02-sub3-record-point-btn').click();
    await page.getByTestId('m02-sub3-empirical-dot').waitFor({ state: 'visible' });

    await page.getByTestId('m02-sub3-teacher-drawer-btn').click();
    await page.getByTestId('m02-sub3-quick-temp-80').click();
    await page.getByTestId('m02-sub3-saturate-btn').click();
    await page.getByTestId('m02-sub3-run-cooling-btn').click();
    await page.getByTestId('m02-sub3-teacher-drawer-btn').click(); // 收合抽屜
    await page.getByTestId('m02-sub3-plot-curve-btn').click();

    const coolingText = await page.getByTestId('m02-sub3-cooling-result').innerText();
    assert.match(coolingText, /新析出 137\.4 g/);
    await page.getByTestId('svg-solubility-precipitate').waitFor({ state: 'visible' });

    const sub3Audit = await assertTouchTargetsAndNoOverflow(page, '1280x720 M02 SubExp3');
    await assertCleanScienceText(page, '1280x720 M02 SubExp3');
    await page.screenshot({
      path: path.join(screenshotDir, 'm02-desktop-sub3-solubility.png'),
    });

    // ===== 過關任務模式：依序通過全部 4 題（M02-T1 ~ M02-T4） =====
    await page.getByTestId('drawer-tab-mission').click();
    await page.getByTestId('mission-panel').waitFor({ state: 'visible' });

    // 任務 1
    await page.getByTestId('mission-card-M02-T1').click();
    await page.getByTestId('m02-t1-bottle-a-select').selectOption('O2');
    await page.getByTestId('m02-t1-bottle-b-select').selectOption('CO2');
    await page.getByTestId('m02-mission-check-M02-T1').click();
    assert.match(await page.getByTestId('m02-mission-feedback').innerText(), /過關/);

    // 任務 2（新增：規範過濾與蒸發結晶分離）
    await page.getByTestId('mission-card-M02-T2').click();
    await page.getByTestId('m02-mission-check-M02-T2').click();
    assert.match(await page.getByTestId('m02-mission-feedback').innerText(), /過關/);

    // 任務 3（20% 定濃度食鹽水配製）
    await page.getByTestId('mission-card-M02-T3').click();
    await page.getByTestId('m02-mission-jump-M02-T3').click();
    await page.getByTestId('m02-sub3-solute-NaCl').click();
    await page.getByTestId('m02-sub3-teacher-drawer-btn').click();
    await page.getByTestId('m02-sub3-solute-input').fill('30');
    await page.getByTestId('m02-sub3-water-input').fill('120');
    await page.getByTestId('m02-sub3-quick-temp-20').click();
    await page.getByTestId('m02-sub3-teacher-drawer-btn').click();
    await page.getByTestId('m02-mission-check-M02-T3').click();
    assert.match(await page.getByTestId('m02-mission-feedback').innerText(), /過關/);

    // 任務 4（KNO3 降溫結晶預測 137.4 g）
    await page.getByTestId('mission-card-M02-T4').click();
    await page.getByTestId('m02-t4-crystal-input').fill('137.4');
    await page.getByTestId('m02-mission-check-M02-T4').click();
    assert.match(await page.getByTestId('m02-mission-feedback').innerText(), /過關/);
    assert.match(await page.getByTestId('m02-mission-progress-badge').innerText(), /已通關 4 \/ 4/);

    const missionAudit = await assertTouchTargetsAndNoOverflow(page, '1280x720 M02 Missions');
    await assertCleanScienceText(page, '1280x720 M02 Missions');
    await page.screenshot({
      path: path.join(screenshotDir, 'm02-desktop-missions-passed.png'),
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

    await landscapePage.goto(`${url}?unit=M02`, { waitUntil: 'networkidle' });
    await landscapePage.getByTestId('m02-subtab-sub2_separation').tap();
    await landscapePage.getByTestId('m02-sep-station-fold_paper').tap();
    const landscapeAudit = await assertTouchTargetsAndNoOverflow(
      landscapePage,
      '1024x768 M02 SubExp2',
    );
    await assertCleanScienceText(landscapePage, '1024x768 M02 SubExp2');
    await landscapePage.screenshot({
      path: path.join(screenshotDir, 'm02-tablet-landscape-1024x768.png'),
    });
    await landscapeContext.close();

    // 3. 平板直向 768x1024（真實觸控 tap + 過關任務模式）
    const portraitContext = await browser.newContext({
      viewport: { width: 768, height: 1024 },
      hasTouch: true,
    });
    const portraitPage = await portraitContext.newPage();
    portraitPage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`[768x1024] ${msg.text()}`);
    });
    portraitPage.on('pageerror', (err) => pageErrors.push(`[768x1024] ${err.message}`));

    await portraitPage.goto(`${url}?unit=M02`, { waitUntil: 'networkidle' });
    await portraitPage.getByTestId('m02-subtab-sub2_separation').tap();
    await portraitPage.getByTestId('drawer-tab-mission').tap();
    await portraitPage.getByTestId('mission-card-M02-T2').tap();
    await portraitPage.waitForTimeout(200);
    const portraitAudit = await assertTouchTargetsAndNoOverflow(
      portraitPage,
      '768x1024 M02 Mission',
    );
    await assertCleanScienceText(portraitPage, '768x1024 M02 Mission');
    await portraitPage.screenshot({
      path: path.join(screenshotDir, 'm02-tablet-portrait-768x1024.png'),
    });
    await portraitContext.close();

    assert.deepEqual(consoleErrors, [], `Console errors: ${consoleErrors.join('; ')}`);
    assert.deepEqual(pageErrors, [], `Page errors: ${pageErrors.join('; ')}`);
    assert.deepEqual(failedResponses, [], `HTTP >= 400 responses: ${failedResponses.join('; ')}`);

    console.log(
      JSON.stringify(
        {
          status: 'PASS',
          missionsPassed: 4,
          consoleErrors: 0,
          pageErrors: 0,
          audits: {
            desktopSub1: sub1Audit,
            desktopSub2: sub2Audit,
            desktopSub3: sub3Audit,
            desktopMissions: missionAudit,
            tablet1024x768: landscapeAudit,
            tablet768x1024: portraitAudit,
          },
          screenshots: [
            'tests/e2e/screenshots/m02-desktop-sub1-gas.png',
            'tests/e2e/screenshots/m02-desktop-sub2-fold-paper.png',
            'tests/e2e/screenshots/m02-desktop-sub2-filter-rig.png',
            'tests/e2e/screenshots/m02-desktop-sub2-separation.png',
            'tests/e2e/screenshots/m02-desktop-sub3-solubility.png',
            'tests/e2e/screenshots/m02-desktop-missions-passed.png',
            'tests/e2e/screenshots/m02-tablet-landscape-1024x768.png',
            'tests/e2e/screenshots/m02-tablet-portrait-768x1024.png',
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
