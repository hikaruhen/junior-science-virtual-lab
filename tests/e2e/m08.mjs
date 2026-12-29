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
  const file = 'm08-' + size.width + 'x' + size.height + '-' + name + '.png';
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
  const check = async (key, pattern) => assert.match(await id(key).textContent(), pattern, key);

  const shot = async name => inspect(page, name);
  const close = async () => press('right-drawer-close');
  async function submit(n, passed, choice) {
    await press('drawer-tab-mission', 'mission-card-M08-T' + n);
    if (choice) await press('m08-t' + n + '-choice-' + choice);
    await press('m08-mission-check-M08-T' + n);
    const feedback = await id('m08-mission-feedback').innerText();
    assert.equal(feedback.startsWith('過關'), passed, feedback);
    await check('m08-mission-progress-badge', new RegExp((passed ? n : n - 1) + ' / 3'));
    await close();
  }
  async function micro(mode, temp) {
    await press('drawer-tab-micro');
    await id('micro-lens-overlay').waitFor();
    assert.equal(await id('micro-lens-overlay').getAttribute('data-mode'), mode);
    if (temp) await check('micro-temp-readout', new RegExp(temp));
    await close();
  }
  if (touch) await page.goto(url + '?unit=M08&sub=1');
  else {
    await page.goto(url);
    await press('unit-catalog-toggle', 'module-tab-M08');
  }
  await id('m08-module-root').waitFor();
  assert.equal(await id('macro-canvas-stage').getAttribute('data-canvas-theme'), 'light');
  assert.equal(await id('playback-toggle').isVisible(), false);
  await press('m08-cond-power-toggle','m08-specimen-cacl2_aq');
  const carrierX=()=>page.locator('[data-carrier]').evaluateAll(nodes=>nodes.map(n=>n.getCTM().e))
  const before=await carrierX()
  await page.waitForTimeout(500)
  const after=await carrierX()
  assert.ok(after.slice(0,4).filter((x,i)=>x<before[i]-5).length>=3)
  assert.ok(after.slice(4).filter((x,i)=>x>before[i+4]+5).length>=6)
  if(width===1024)await shot('ions')
  await check('m08-cond-electroneutrality', /4 × .*2.*8 × .*1.*= 0/);
  await micro('dissociation');
  await press('m08-specimen-nacl_solid');
  await check('m08-cond-ph-readout', /—/);
  await check('m08-cond-bulb-badge', /不導電|不亮/);
  await micro('thermal');
  await press('m08-sub1-tab-neutralization')
  async function dragTip(key,dx,dy){
    const [x,y,s]=await id(key).evaluate(el=>{
      const m=el.getScreenCTM()
      return [m.e,m.f-20*m.a,m.a]
    })
    if(touch){
      const session=await page.context().newCDPSession(page)
      for(const [type,f] of [['touchStart',0],['touchMove',.5],['touchMove',1],['touchEnd',1]])
        await session.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:x+dx*s*f,y:y+dy*s*f}]})
      await session.detach()
    }else{
      await page.mouse.move(x,y)
      await page.mouse.down()
      await page.mouse.move(x+dx*s,y+dy*s,{steps:8})
      await page.mouse.up()
    }
  }
  await dragTip('hcl-tip',187,56)
  await page.waitForFunction(()=>document.querySelector('[data-testid="pipette"]').disabled)
  // Wait for the pipette's return motion before the next touch.
  await page.waitForTimeout(400)
  await press('m08-neut-ind-phenolphthalein')
  assert.ok(await id('drop').isEnabled(),'first tap after fast pipette drag activates indicator')
  await press('drop')
  await check('m08-neutralization-svg',/擴散中/)
  await page.waitForTimeout(850)
  if(width===1024)await shot('plume')
  await page.waitForTimeout(2150)
  assert.ok(await id('m08-neut-evaporate').isDisabled());
  await check('m08-neut-volume-text',/0.05/)
  await press('m08-neut-reset','pipette','m08-neut-ind-phenolphthalein','flow')
  await page.waitForFunction(()=>document.querySelector('[data-testid="m08-neutralization-svg"]').textContent.includes('差值 19.'))
  await press('flow','shake')
  const volume=async()=>Number((await id('m08-neut-volume-text').innerText()).match(/[0-9.]+/)[0])
  const remaining=Math.round((20-await volume())*20)
  assert.ok(remaining>=0&&remaining<=20)
  for(let i=0;i<remaining;i++)await press('drop')
  if(remaining)await press('shake')
  await check('m08-neut-status-badge', /恰好完全中和/);
  await check('m08-neut-ph', /7.00/);
  await press('m08-neut-record','drawer-tab-data');
  await check('data-point-count', /1 筆數據點/);
  await close();
  await shot('neutralization');
  await press('m08-neut-evaporate');
  await check('m08-neut-crystal-text', /純白食鹽晶體/);
  await press('m08-neut-evaporate','drop','shake')
  await check('m08-neutralization-svg',/紅色保留/)
  assert.ok(await id('m08-neut-evaporate').isDisabled())
  await press('m08-sub1-tab-conductivity','m08-cond-source-unknown');
  for (const [i, category] of ['acidic_electrolyte','basic_electrolyte','neutral_electrolyte','non_electrolyte','non_electrolyte'].entries()) {
    await press('m08-unknown-beaker-unknown_' + 'abcde'[i]);
    if (i !== 4) await press('m08-cond-litmus-test');
    await press('m08-unknown-classify-' + category);
  }
  await submit(1,false);
  await press('m08-cond-litmus-test');
  if (width === 1280) await shot('blind');
  await submit(1,true);
  await press('drawer-tab-mission','mission-card-M08-T2','m08-mission-jump-M08-T2');
  await close();
  await press('m08-thio-stopwatch-toggle');
  assert.equal(await id('playback-toggle').getAttribute('aria-pressed'), 'true');
  await page.waitForTimeout(650);
  await press('playback-toggle');
  await check('m08-thio-time-readout', /t = (?!0\.00)/);
  for (const t of [20,20,40,60]) {
    await press('m08-thio-temp-'+t);
    await check('m08-thio-record-point',/完全遮蔽時/);
    await press('m08-thio-fast-obscure');
    await check('m08-thio-record-point',/已自動記錄/);
    await check('m08-thio-slider-status',new RegExp(t+'°C · '+(t/20)+' 點'))
    if (t === 40) await submit(2,false,'higher_temp_faster');
  }
  await check('m08-thio-slider-status',/3 點/);
  await check('live-plotter-svg', /反應溫度 T.*°C/);
  await micro('reaction',60);
  await shot('rate');
  await press('m08-rate-tab-marble','m08-marble-form-powder','m08-marble-conc-2')
  for(const [tab,gas] of [['marble','CO₂'],['peroxide','O₂']]){
    if(tab==='peroxide')await press('m08-rate-tab-h2o2')
    const bottles=page.locator('button').filter({hasText:gas+' 集氣量'})
    assert.equal(await bottles.count(),tab==='marble'?3:2)
    await bottles.last()[touch?'tap':'click']()
    const piston=bottles.last().getByTestId('gas-piston')
    const pos=()=>piston.evaluate(el=>el.getCTM().e)
    const start=await pos()
    await page.waitForTimeout(1200)
    assert.ok(await pos()>start)
    const readings=await bottles.evaluateAll(items=>items.map(el=>parseFloat(el.querySelectorAll('text')[2].textContent)))
    assert.ok(readings.at(-1)>readings[0],String(readings))
    if(width===1024)await shot(tab)
    await press('playback-toggle')
  }
  await press('m08-rate-tab-h2o2','m08-h2o2-catalyst-toggle');
  await micro('reaction',25);
  await press('m08-rate-tab-thiosulfate');
  await submit(2,false,'higher_temp_slower');
  await submit(2,true,'higher_temp_faster');
  await press('m08-subtab-sub3_equilibrium','m08-eq-sys-no2','m08-eq-temp-5');
  await check('m08-eq-shift-badge', /向左移動/);
  await press('m08-eq-temp-60');
  await check('m08-eq-color-badge', /深紅棕色/);
  if(width===768)await shot('bath')
  await micro('reaction',60);
  await submit(3,false,'forward');
  await press('m08-eq-sys-chromate')
  await dragTip('acid-tip',82,-22)
  await page.waitForTimeout(800)
  await check('m08-eq-shift-badge',/向右移動/)
  await press('m08-eq-add-acid','m08-eq-add-base');
  await check('m08-eq-color-badge', /橘紅色/);
  await check('m08-eq-shift-badge', /向左移動/);
  await submit(3,false,'forward');
  await press('m08-eq-add-base','m08-eq-add-base');
  await check('m08-eq-color-badge', /黃色/);
  await press('m08-eq-add-acid','m08-eq-add-acid');
  await check('m08-eq-shift-badge', /向右移動/);
  await shot('equilibrium');
  await submit(3,true,'forward');
  await press('drawer-tab-mission');
  await check('m08-mission-progress-badge', /3 \/ 3/);
  await close();
  await press('playback-reset','drawer-tab-mission');
  await check('m08-mission-progress-badge', /3 \/ 3/);
  await page.close();
  console.log(width, errors);
}

const server = await preview({ root: projectRoot, preview: { host: '127.0.0.1', port: 0 } });
const browser = await chromium.launch({ channel: 'msedge' });
try {
  for (const [width, height] of [
    [1280, 720],
    [1024, 768],
    [768, 1024],
  ]) {
    await verify(browser, process.env.M08_URL || server.resolvedUrls.local[0], width, height);
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ status: 'PASS', screenshots }, null, 2));
} finally {
  await browser.close();
  server.httpServer.close();
}
