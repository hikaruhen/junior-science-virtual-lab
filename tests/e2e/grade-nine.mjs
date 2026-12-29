import {chromium} from 'playwright-core'
import {preview} from 'vite'
import assert from 'node:assert/strict'
import {labs,labLink} from '../../src/gradeNine.ts'
const server=await preview({preview:{port:4189,strictPort:true}})
const base=server.resolvedUrls.local[0]
const browser=await chromium.launch({channel:'msedge'})
const errors=[]
try {
for(const [width,height] of [[1280,720],[1024,768],[768,1024]]){
 const page=await browser.newPage({viewport:{width,height},hasTouch:true})
 page.setDefaultTimeout(3500)
 page.on('pageerror',e=>errors.push(page.url()+e.message))
 page.on('console',m=>{if(m.type()==='error')errors.push(page.url()+m.text())})
 await page.goto(base)
 await page.getByTestId('unit-catalog-toggle').tap()
 assert.equal(await page.locator('[data-module-id]').count(),20)
 await page.getByTestId('module-tab-M20').tap()
 await page.waitForURL('**/?unit=M20&sub=1')
 await page.locator('header a').tap()
 await page.locator('#lab-M20').waitFor()
 const shot=name=>page.screenshot({path:'tests/e2e/screenshots/nine-'+width+'-'+name+'.png'})
 if(width===1280) await shot('catalog')
 for(const lab of labs){
  for(const [i,[title,selector]] of lab.topics.entries()){
   
   const url=base+labLink(lab,i)
   await page.goto(url)
   await page.locator('header button:enabled').waitFor()
   const frame=page.frames()[1]
   assert.ok(await frame.evaluate(()=>document.body.innerText.length>10))
   const ok=lab.folder==='energy' ? await frame.locator('#mode').inputValue()===selector.split('/')[1] :
    await frame.locator(selector).first().evaluate(el=>el.matches('.active,[aria-selected=true]'))
   if(!ok || page.url()!==url) errors.push([width,title,page.url(),ok])
   if(i===lab.topics.length-1)await shot(lab.id)
   await page.getByText('分享',{exact:true}).tap()
   assert.equal(await page.locator('dialog input').inputValue(),url)
   await page.locator('dialog svg[aria-label]').waitFor()
   if(width===1280 && lab.id==='M20' && i===3)await shot('qr')
   await page.getByLabel('關閉',{exact:true}).tap()
   if(lab.id==='M17'){
    await frame.locator('[data-module=heat]').tap()
    await page.waitForURL('**/?unit=M18&sub=1')
    await page.reload()
    await page.frameLocator('iframe').locator('#heatApp').waitFor()
   }
  }
 }
 await page.close()
 console.log(width,errors.slice(0,4))
}
assert.deepEqual(errors,[])
} finally {await browser.close();server.httpServer.close()}
