// Isolated browser. Check both input methods against the same encrypted pass
// and the same read-only usage snapshot without a wallet or model.
import {chromium} from 'playwright-core';
import {once} from 'node:events';
import {createHash,randomBytes} from 'node:crypto';
import {readFileSync,mkdirSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createApp} from '../src/server.mjs';
import {API_SERVICE} from '../src/pass.mjs';
import {usageKey} from '../src/usage.mjs';
import {seal} from '../web/vault.js';
import {localSample} from './sample.mjs';

const {contract}=JSON.parse(readFileSync('docs/testnet.json'));
const {hash,secret,day,leaves,roots}=await localSample();
const password=randomBytes(20).toString('hex');
const backup=await seal(String(secret),password,contract);
const legacy=await seal(String(secret),password,contract);
const spent=[createHash('sha256').update(usageKey(hash(secret,day,0,API_SERVICE))).digest('hex')];
let reads=0;
const app=createApp({
  snapshot:async()=>{reads++;return [leaves,roots]},
  gate:{usage:()=>({day,spent})},model:{ready:false}
}).listen(0,'127.0.0.1');
await once(app,'listening');
const origin='http://127.0.0.1:'+app.address().port;
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'});
const errors=[],unexpected=[];
const capture=process.argv.includes('--screenshots');
if(capture)mkdirSync('.tools',{recursive:true});
try{
  async function workspace(scale=1,timezoneId='Asia/Kathmandu'){
    const page=await browser.newPage({deviceScaleFactor:scale,timezoneId,reducedMotion:'reduce'});
    await page.clock.setFixedTime(new Date(day*86400000+3600000));
    page.setDefaultTimeout(30000);
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',route=>{
      const request=route.request();
      if(request.method()!=='GET'||!request.url().startsWith(origin+'/')||request.url().includes(password)){
        unexpected.push(request.method());
        return route.abort();
      }
      return route.continue();
    });
    await page.goto(origin+'/app');
    await page.waitForSelector('#orb svg');
    assert.deepEqual(await page.locator('#pass-picker button').allTextContents(),['Varial pass','Sponsored']);
    assert.equal(await page.getAttribute('#varial-pass','aria-pressed'),'true');
    await page.evaluate(([contract,box])=>{
      localStorage.setItem('hushquota:'+contract+':varial',box);
    },[contract,backup]);
    await page.reload();
    await page.waitForSelector('#orb svg');
    await page.evaluate(()=>document.fonts.ready);
    assert.equal(await page.textContent('#badge'),'LOCKED');
    assert.equal((await page.textContent('#wallet')).trim(),'Connect Varial');
    assert.doesNotMatch(await page.innerText('header'),/Stellar Testnet/);
    assert.doesNotMatch(await page.textContent('#guide'),/Nigeria|\bWAT\b/);
    return page;
  }
  async function unlock(page,method){
    const count=reads;
    await page.click('#buy');
    assert(await page.locator('#pw').evaluate(el=>el===document.activeElement));
    await page.fill('#pw',password);
    if(method==='enter'){
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
    }else await page.click('#unlock');
    await page.waitForSelector('#modal',{state:'hidden'});
    assert.equal(await page.textContent('#badge'),'ACTIVE');
    assert.equal(await page.textContent('#ticket-number'),'4 / 5');
    assert.equal(reads,count+1,'exactly one unlock lookup');
    assert(!await page.locator('#buy').evaluate(el=>el===document.activeElement));
    if(method==='enter'){
      await page.keyboard.press('Enter');
      assert.equal(await page.locator('#buy').isDisabled(),false);
      assert.equal(await page.textContent('#ticket-number'),'4 / 5');
    }
  }
  async function measure(page,width,height,name){
    await page.setViewportSize({width,height});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const metrics=await page.evaluate(()=>{
      const rect=s=>document.querySelector(s).getBoundingClientRect();
      const brand=rect('.brand'),nav=rect('nav'),wallet=rect('#wallet');
      const pass=rect('aside'),chat=rect('.chat'),grid=rect('#workspace .grid'),thread=document.querySelector('#thread');
      const page=document.documentElement;
      const overlaps=(a,b)=>a.left<b.right&&b.left<a.right&&a.top<b.bottom&&b.top<a.bottom;
      return {width:Math.round(grid.width),margin:Math.round(grid.left),bottom:Math.round(innerHeight-chat.bottom),
        overflowX:page.scrollWidth-page.clientWidth,overflowY:page.scrollHeight-innerHeight,
        headerOverlap:overlaps(brand,nav)||overlaps(nav,wallet)||overlaps(brand,wallet),
        aligned:Math.abs(brand.left-grid.left)<1&&Math.abs(wallet.right-grid.right)<1,
        chatWidth:Math.round(chat.width),overlap:overlaps(pass,chat),
        clipped:thread.scrollHeight-thread.clientHeight};
    });
    console.log(width+'x'+height,JSON.stringify(metrics));
    if(capture&&name)await page.screenshot({path:'.tools/workspace-'+name+'.png',fullPage:true,animations:'disabled'});
    assert.equal(metrics.overflowX,0);
    assert(!metrics.headerOverlap&&!metrics.overlap&&metrics.aligned,'header, pass and chat alignment');
    assert(metrics.width>=0.91*width,'workspace should fill available width');
    if(width>790){
      assert(metrics.chatWidth>width*.57);
      assert(metrics.bottom>=0&&metrics.bottom<=Math.max(36,height*.04),'chat should fit the viewport at '+width+'x'+height);
      assert.equal(metrics.overflowY,0,'the desktop workspace should not scroll');
      assert.equal(metrics.clipped,0,'all welcome actions should fit');
    }
  }
  const page=await workspace();
  assert.match(await page.textContent('#reset-time'),/5:45.*00:00 UTC/);
  await page.click('#buy');
  await page.fill('#pw','wrong password');
  await page.keyboard.press('Enter');
  await page.locator('#error').filter({hasText:/password/}).waitFor();
  assert.equal(reads,0);
  assert.equal(await page.textContent('#badge'),'LOCKED');
  await page.click('#close');
  await unlock(page,'enter');
  for(const [width,height,name] of [
    [1365,632,'laptop'],[1366,768],[1440,900,'desktop'],[1920,1080],[2560,1440],
    [1280,720],[1024,768],[880,604,'compact'],[820,720],[791,660],[1024,600],
    [791,600],[1024,736],[1366,811],[1820,811],[2200,811],[1920,881],
    [790,960],[390,844,'phone'],[320,640,'narrow']
  ])await measure(page,width,height,name);
  await page.click('#restore');
  await page.click('#lock');
  await page.fill('#prompt','An unsent draft');
  await unlock(page,'click');
  await page.keyboard.press('Enter');
  assert.equal(await page.inputValue('#prompt'),'An unsent draft');
  assert.equal(await page.textContent('#ticket-number'),'4 / 5');
  await page.fill('#prompt','');
  await page.evaluate(contract=>{
    const key='hushquota:'+contract;
    localStorage.setItem(key+':sponsored',localStorage.getItem(key+':varial'));
  },contract);
  await page.click('#sponsored-pass');
  await unlock(page,'enter');
  assert(await page.isVisible('#sponsored-options'));
  for(const [width,height] of [[791,600],[1024,766],[1365,632],[1820,843],[1920,881]])await measure(page,width,height);
  // A funded pass in the original slot belongs to the developer demo only.
  // Changing modes with a draft must ask first, and cancellation is reversible.
  const root='hushquota:'+contract;
  await page.evaluate(([k,box])=>localStorage.setItem(k,box),[root,legacy]);
  await page.fill('#prompt','Do not lose this draft');
  await page.click('nav a[href="#developers"]');
  page.once('dialog',dialog=>dialog.dismiss());
  await page.click('#open-demo');
  assert(await page.isVisible('#developers'));
  assert.equal(await page.inputValue('#prompt'),'Do not lose this draft');
  assert.equal(await page.getAttribute('#sponsored-pass','aria-pressed'),'true');
  page.once('dialog',dialog=>dialog.accept());
  await page.click('#open-demo');
  await page.waitForSelector('#demo-controls');
  assert.equal(await page.inputValue('#prompt'),'');
  assert(!await page.isVisible('#pass-picker'));
  assert.equal(await page.textContent('#badge'),'LOCKED');
  await unlock(page,'enter');
  for(const [w,h,name] of [[1365,632,'demo'],[791,600],[390,844],[320,640]])await measure(page,w,h,name);
  await page.reload();
  await page.waitForSelector('#demo-controls');
  assert.equal(await page.textContent('#badge'),'LOCKED');
  await unlock(page,'click');
  await page.click('#exit-demo');
  assert.equal(await page.getAttribute('#sponsored-pass','aria-pressed'),'true');
  assert.equal(await page.textContent('#badge'),'LOCKED');
  assert.deepEqual(await page.evaluate(k=>[k,k+':varial',k+':sponsored'].map(name=>localStorage.getItem(name)),root),
    [legacy,backup,backup]);
  await page.reload();
  await page.waitForSelector('#orb svg');
  assert.equal(await page.getAttribute('#sponsored-pass','aria-pressed'),'true');
  assert(!await page.isVisible('#demo-controls'));
  console.log('Saved Main backup opens via Developers, shares its original balance and leaves both workspace passes intact.');
  const zoomed=await workspace(.75,'America/New_York');
  await unlock(zoomed,'enter');
  await measure(zoomed,1820,843,'zoomed');
  await zoomed.evaluate(()=>{
    document.getElementById('welcome').hidden=true;
    for(let i=0;i<24;i++){
      const msg=document.createElement('div');
      msg.className='msg ai';
      msg.textContent='Long text for scrolling. '.repeat(80);
      document.getElementById('messages').append(msg);
    }
  });
  assert(await zoomed.evaluate(()=>{
    const thread=document.querySelector('#thread');
    return thread.scrollHeight>thread.clientHeight&&document.querySelector('#send').getBoundingClientRect().bottom<=innerHeight;
  }),'long messages should scroll inside the chat');
  assert.deepEqual(errors,[]);
  assert.deepEqual(unexpected,[]);
  console.log('Verified password errors, Enter, repeated Enter, mouse unlock, draft preservation, local reset time, and a scrollable chat.');
}finally{await browser.close();app.closeAllConnections();app.close()}
