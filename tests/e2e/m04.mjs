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
    const selectors = 'button, [role="button"], a[href], input[type="number"], select';
    const elements = Array.from(document.querySelectorAll(selectors));
    const violations = [];
    let checkedCount = 0;

    for (const el of elements) {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      const style = window.getComputedStyle(el);
      if (style.visibility === 'hidden' || style.display === 'none') continue;
      checkedCount += 1;
      if (rect.width < 43.5 || rect.height < 43.5) {
        violations.push({
          tag: el.tagName,
          id: el.id || '',
          testId: el.getAttribute('data-testid') || '',
          text: (el.textContent || '').trim().slice(0, 28),
          width: Number(rect.width.toFixed(1)),
          height: Number(rect.height.toFixed(1)),
        });
      }
    }

    return {
      checkedCount,
      violations,
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
      bodyText: document.body.innerText || '',
    };
  });

  const forbiddenMatch = audit.bodyText.match(FORBIDDEN_TEXT_REGEX);
  assert.equal(
    forbiddenMatch,
    null,
    `[${label}] Forbidden textbook text found: ${forbiddenMatch?.[0]}`,
  );
  assert.ok(
    audit.overflowX <= 2,
    `[${label}] Horizontal overflow detected: ${audit.overflowX}px`,
  );
  assert.equal(
    audit.violations.length,
    0,
    `[${label}] Touch targets < 44px: ${JSON.stringify(audit.violations.slice(0, 8))}`,
  );
  return audit.checkedCount;
}

async function run() {
  fs.mkdirSync(screenshotDir, { recursive: true });
  const { server, url } = await startStaticServer(distDir);
  const browser = await chromium.launch({
    channel: 'msedge',
    headless: true,
  });

  try {
    // 1. Desktop 1280x720
    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
    });
    const page = await context.newPage();
    const errors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });
    page.on('pageerror', (err) => {
      errors.push(`pageerror: ${err.message}`);
    });

    await page.goto(`${url}?unit=M04`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="m04-module-root"]', { timeout: 10000 });
    await page.waitForSelector('#sim-svg path', { timeout: 10000 });
    await page.waitForTimeout(250);

    // Verify default sub-unit is lens (sub4_lens)
    const lensSelected = await page
      .locator('[data-testid="m04-subtab-sub4_lens"]')
      .getAttribute('aria-selected');
    assert.equal(lensSelected, 'true', 'Default M04 sub-unit should be 透鏡 (sub4_lens)');

    const countDesktop = await assertTouchTargetsAndNoOverflow(page, 'desktop-lens');
    await page.screenshot({ path: path.join(screenshotDir, 'm04-01-lens-desktop.png') });

    // Record data point + verify settings drawer & help modal
    await page.click('[data-testid="m04-record-data-btn"]');
    await page.click('[data-testid="m04-settings-btn"]');
    await page.waitForSelector('#settings-drawer:not([hidden])');
    await page.click('#btn-close-settings');

    await page.click('[data-testid="m04-help-btn"]');
    await page.waitForSelector('#help-modal:not([hidden])');
    await page.click('#btn-close-help');

    // Switch across all remaining 6 sub-units and screenshot each
    const unitScreens = [
      ['sub1_pinhole', 'm04-02-pinhole-desktop.png'],
      ['sub2_mirror', 'm04-03-mirror-desktop.png'],
      ['sub3_refraction', 'm04-04-refraction-desktop.png'],
      ['sub5_prism', 'm04-05-prism-desktop.png'],
      ['sub6_color', 'm04-06-color-desktop.png'],
      ['sub7_vision', 'm04-07-vision-desktop.png'],
    ];

    for (const [subId, filename] of unitScreens) {
      await page.click(`[data-testid="m04-subtab-${subId}"]`);
      await page.waitForTimeout(220);
      await assertTouchTargetsAndNoOverflow(page, `desktop-${subId}`);
      await page.screenshot({ path: path.join(screenshotDir, filename) });
    }

    // Switch to Mission / Quiz mode via top drawer-tab-mission
    await page.click('[data-testid="drawer-tab-mission"]');
    await page.waitForSelector('#quiz-hub:not([hidden])', { timeout: 5000 });
    await page.waitForTimeout(200);
    const levelCards = await page.locator('#quiz-level-grid .level-card').count();
    assert.equal(levelCards, 5, '5-level quiz hub should render 5 level cards');
    await assertTouchTargetsAndNoOverflow(page, 'desktop-quiz-hub');
    await page.screenshot({ path: path.join(screenshotDir, 'm04-08-quiz-hub-desktop.png') });

    // Enter Level 1 quiz and verify stage renders
    await page.locator('#quiz-level-grid .level-card .primary-btn').first().click();
    await page.waitForSelector('#quiz-play:not([hidden])', { timeout: 5000 });
    await page.waitForTimeout(180);
    await page.click('#btn-quiz-back');
    await page.waitForSelector('#quiz-hub:not([hidden])', { timeout: 5000 });

    // Verify Mission Drawer M04-T3 passes end-to-end
    await page.click('[data-testid="mission-card-M04-T3"]');
    await page.click('[data-testid="m04-mission-jump-M04-T3"]');
    await page.waitForSelector('[data-testid="eye-lens-concave_lens"]', { timeout: 5000 });
    await page.click('[data-testid="eye-lens-concave_lens"]');
    await page.click('[data-testid="m04-mission-check-M04-T3"]');
    const t3Feedback = await page.locator('[data-testid="m04-mission-feedback"]').innerText();
    assert.ok(t3Feedback.includes('過關'), `M04-T3 should pass, got: ${t3Feedback}`);

    // Toggle back to 5-level quiz
    await page.click('[data-testid="m04-quiz-toggle-btn"]');
    await page.waitForSelector('#quiz-hub:not([hidden])', { timeout: 5000 });

    assert.equal(errors.length, 0, `Desktop errors: ${errors.join('; ')}`);
    await context.close();

    // 2. Tablet Landscape (1024x768) with touch
    const tabLandCtx = await browser.newContext({
      viewport: { width: 1024, height: 768 },
      hasTouch: true,
      isMobile: true,
    });
    const tabLandPage = await tabLandCtx.newPage();
    const tabLandErrors = [];
    tabLandPage.on('pageerror', (e) => tabLandErrors.push(e.message));
    await tabLandPage.goto(`${url}?unit=M04`, { waitUntil: 'networkidle' });
    await tabLandPage.waitForSelector('#sim-svg path', { timeout: 10000 });
    await tabLandPage.waitForTimeout(220);
    await assertTouchTargetsAndNoOverflow(tabLandPage, 'tablet-landscape');
    await tabLandPage.screenshot({
      path: path.join(screenshotDir, 'm04-09-tablet-landscape.png'),
    });
    assert.equal(tabLandErrors.length, 0, `Tablet landscape errors: ${tabLandErrors.join('; ')}`);
    await tabLandCtx.close();

    // 3. Tablet Portrait (768x1024) with touch
    const tabPortCtx = await browser.newContext({
      viewport: { width: 768, height: 1024 },
      hasTouch: true,
      isMobile: true,
    });
    const tabPortPage = await tabPortCtx.newPage();
    const tabPortErrors = [];
    tabPortPage.on('pageerror', (e) => tabPortErrors.push(e.message));
    await tabPortPage.goto(`${url}?unit=M04`, { waitUntil: 'networkidle' });
    await tabPortPage.waitForSelector('#sim-svg path', { timeout: 10000 });
    await tabPortPage.waitForTimeout(220);
    await assertTouchTargetsAndNoOverflow(tabPortPage, 'tablet-portrait');
    await tabPortPage.screenshot({
      path: path.join(screenshotDir, 'm04-10-tablet-portrait.png'),
    });
    assert.equal(tabPortErrors.length, 0, `Tablet portrait errors: ${tabPortErrors.join('; ')}`);
    await tabPortCtx.close();

    console.log(
      `PASS: M04 E2E verified (7 units, 5-level quiz, M04-T3 pass, ${countDesktop} touch targets >= 44px, 3 viewports, 0 errors)`,
    );
  } finally {
    await browser.close();
    server.close();
  }
}

run().catch((err) => {
  console.error('FAIL: M04 E2E failed:', err);
  process.exit(1);
});
