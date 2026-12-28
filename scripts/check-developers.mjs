import {chromium} from 'playwright-core';
import {once} from 'node:events';
import {mkdirSync,readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createApp} from '../src/server.mjs';
import {createDemoCheck} from '../src/demo.mjs';

mkdirSync('.tools',{recursive:true});
const manifest=JSON.parse(readFileSync('docs/testnet.json','utf8'));
const live=process.argv.includes('--live');
const demoCheck=live?createDemoCheck():async()=>({
  contract:manifest.contract,checkedAt:new Date().toISOString(),mode:'testnet',protocol:30,leaves:3,proofMs:1234,
  sponsorship:{size:3,opened:2,withheld:true,reported:1},
  comparison:{sameRoot:true,differentTag:true,sameTagAfterCopy:true,freshProof:true,secondAccepted:true,copyAccepted:false,spent:2},
  checks:{valid:true,changed:true,otherKey:true,replay:true,slot:true,expiry:true}
});
const server=createApp({model:{ready:false},demoCheck}).listen(0,'127.0.0.1');
await once(server,'listening');
const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'});
const errors=[],api=[];
try{
  const page=await browser.newPage({viewport:{width:1440,height:950},reducedMotion:'reduce'});
  page.setDefaultTimeout(65000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',request=>{
    if(request.url().startsWith(origin+'/api/'))api.push([request.method(),request.url().slice(origin.length),request.postData()]);
  });
  const shot=name=>page.screenshot({path:'.tools/'+name+'.png',fullPage:true,animations:'disabled',timeout:90000});
  const fits=async()=>{
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),'horizontal overflow');
    const clear=await page.evaluate(()=>{
      const items=Array.from(document.querySelectorAll('header .bar > *'),el=>el.getBoundingClientRect());
      return items.every((r,i)=>items.slice(i+1).every(s=>r.right<=s.left||r.left>=s.right||r.bottom<=s.top||r.top>=s.bottom));
    });
    assert(clear,'overlapping header controls at '+page.viewportSize().width);
  };
  await page.goto(origin+'/app#developers');
  await page.waitForSelector('#proof-art svg');
  await page.evaluate(()=>document.fonts.ready);
  assert.equal(await page.locator('#check-list .outcome[data-status=idle]').count(),6);
  assert.equal(await page.locator('#receipts-list a').count(),4);
  assert.equal(await page.getAttribute('#receipts-list a','href'),'https://stellar.expert/explorer/testnet/contract/'+manifest.contract);
  const links=await page.locator('#developers .resource-links a').evaluateAll(links=>links.map(a=>a.href));
  for(const url of links){
    const r=await fetch(url);
    assert.equal(r.status,200,url);
    await r.arrayBuffer();
  }
  const simulation=await (await fetch(origin+'/sponsor-simulation')).json();
  if(simulation.contract===manifest.contract){
    assert(await page.isVisible('#simulation-evidence'));
    assert.equal(simulation.submittedTransactions,0);
    assert(Object.values(simulation.checks).every(v=>v===true));
    assert.equal(await page.textContent('#simulation-before'),String(simulation.registryBefore));
    assert.equal(await page.textContent('#simulation-after'),String(simulation.registryAfter));
    assert(!/secret|token_hash|publicSignals|pi_a|password|readKey/.test(JSON.stringify(simulation)));
  }
  assert.equal(await page.locator('#session-trace').isVisible(),false);
  assert(!api.some(([method])=>method==='POST'));
  await fits();
  const response=page.waitForResponse(r=>r.url()===origin+'/api/demo-check',{timeout:120000});
  await page.click('#run-checks');
  const result=await response;
  const data=await result.json();
  assert.equal(result.status(),200,JSON.stringify(data));
  await page.waitForFunction(()=>!document.querySelector('#run-checks').disabled,null,{timeout:110000});
  assert.equal(await page.textContent('#check-score'),'6 of 6 passed');
  assert.equal(await page.textContent('#check-mode'),data.mode==='local'?'Local sample · No ledger calls':'Stellar Testnet');
  assert.equal(await page.locator('#check-list small').first().textContent(),data.mode==='local'?'Local verifier':'Testnet simulation');
  assert.equal(await page.locator('.outcome[data-status=ok]').count(),6);
  assert(await page.isVisible('#slot-results'));
  if(data.sponsorship){
    assert.equal(await page.textContent('#group-opened'),'2 sessions');
    assert.equal(await page.textContent('#group-current'),'Total hidden');
    assert.equal(await page.textContent('#group-completed'),'1 session reported');
  }else assert(data.leaves<3);
  assert.equal(await page.textContent('#copy-result'),'Blocked');
  assert.equal(await page.textContent('#other-result'),'Accepted');
  assert.equal(await page.textContent('#copy-tag'),'A');
  assert.equal(await page.textContent('#other-tag'),'B');
  assert.match(await page.textContent('#slot-summary'),/2 of 5/);
  assert.equal(await page.locator('.outcome').first().textContent(),'Accepted');
  assert.equal(await page.locator('.outcome').last().textContent(),'Blocked');
  assert(!/secret|token_hash|publicSignals|pi_a|password/.test(JSON.stringify(data)));
  console.log(live?'Computed proof report':'UI test fixture',JSON.stringify(data));
  await shot('evidence-desktop');
  await page.click('#developers a[href="#guide"]');
  await page.waitForSelector('#guide');
  await shot('guide-desktop');
  await page.click('#guide summary');
  assert(await page.isVisible('#guide details[open] p'));
  await page.click('#try-example');
  await page.waitForSelector('#workspace');
  assert.equal(await page.inputValue('#prompt'),'Suggest three ideas for a useful weekend project.');
  assert.equal(await page.locator('.msg').count(),0);
  await page.click('#help');
  await page.waitForSelector('#guide');
  await page.click('nav a[href="#developers"]');
  for(const width of [1280,1024,820,791,768,390,320]){
    await page.setViewportSize({width,height:840});
    await page.waitForSelector('#developers');
    await fits();
    if(width===390)await shot('evidence-mobile');
    for(const summary of await page.locator('#developers summary').all())await summary.click();
    await fits();
    await page.click('#developers a[href="#guide"]');
    await page.waitForSelector('#guide');
    await fits();
    if(width===390)await shot('guide-mobile');
    await page.click('nav a[href="#developers"]');
  }
  await page.route('**/api/demo-check',route=>route.fulfill({status:503,json:{error:'Sample unavailable'}}));
  await page.click('#run-checks');
  await page.waitForFunction(()=>document.querySelector('#check-score').textContent==='Unavailable');
  assert.equal(await page.locator('.outcome[data-status=ok]').count(),0);
  assert.equal(await page.textContent('#check-note'),'Sample unavailable');
  assert(!await page.isVisible('#slot-results'));
  assert(!await page.isVisible('#group-results'));
  assert(!/2 of 5/.test(await page.textContent('#slot-summary')));
  assert(api.every(([method,path,payload])=>(method==='GET'&&path==='/api/health')||
    (method==='POST'&&path==='/api/demo-check'&&payload==='{}')));
  assert.deepEqual(errors,[]);
  console.log('Verified live states, unavailable states, receipts, API boundaries, example prompt and eight viewport widths.');
}finally{await browser.close();server.closeAllConnections();server.close()}
