import {chromium} from 'playwright-core';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {createApp} from '../src/server.mjs';
import {mkdirSync} from 'node:fs';

mkdirSync('.tools',{recursive:true});
const app=createApp({model:{ready:false}}).listen(0,'127.0.0.1');
await once(app,'listening');
const origin='http://127.0.0.1:'+app.address().port;
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'});
try{
  for(const width of [1440,390,820,320]){
    const page=await browser.newPage({viewport:{width,height:width>900?950:840},reducedMotion:width===320?'reduce':'no-preference'});
    page.setDefaultNavigationTimeout(90000);
    page.setDefaultTimeout(60000);
    const capture=!process.argv.includes('--no-screenshots');
    const errors=[];
    const requests=[];
    page.on('request',req=>requests.push(req.url()));
    page.on('pageerror',error=>errors.push(error.message));
    page.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(0,200))});
    await page.goto(origin);
    await page.evaluate(()=>document.fonts.ready);
    if(capture)await page.screenshot({path:'.tools/hero'+width+'.png',animations:'disabled'});
    assert.deepEqual(errors,[]);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    const animated=await page.evaluate(()=>document.documentElement.classList.contains('lenis'));
    assert.equal(animated,width!==320);
    if(width===1440){
      // Measure actual frames. Cold Chrome starts may delay the first paint.
      await page.evaluate(async()=>{
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        window.wheelPositions=[];
        window.trackWheel=()=>window.wheelPositions.push(scrollY);
        window.addEventListener('scroll',window.trackWheel);
      });
      await page.mouse.wheel(0,550);
      const target=Math.round(550*.82);
      await page.waitForFunction(y=>Math.abs(scrollY-y)<=1&&!document.documentElement.classList.contains('lenis-scrolling'),target,{timeout:12000});
      const positions=await page.evaluate(()=>{
        window.removeEventListener('scroll',window.trackWheel);
        return window.wheelPositions;
      });
      assert(positions.length>=3,'check intermediate positions during wheel easing');
      assert(positions[0]>0&&positions[0]<target,'wheel scroll should start gradually');
      assert(positions.every((y,i)=>y<=target+1&&(!i||y>=positions[i-1])),'wheel should advance without overshoot');
      assert(Math.abs(positions.at(-1)-target)<=1,'wheel should settle at its target');
      console.log('Wheel scroll',positions[0],positions.at(-1),'across',positions.length,'steps');
      await page.evaluate(()=>window.scrollTo(0,0));
      await page.waitForFunction(()=>scrollY===0);
    }
    await page.click('.intro a[href="#vault"]');
    await page.waitForFunction(()=>Math.abs(document.getElementById('vault').getBoundingClientRect().top)<40,null,{timeout:6000});
    const sent=requests.length;
    const message=await page.textContent('#vault-example');
    await page.click('#vault-next');
    await page.waitForSelector('.vault-letter[data-state="sealed"]');
    const encrypted=await page.textContent('#vault-example');
    assert.match(encrypted,/^[a-f0-9]{72}…$/);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    if(capture){
      await page.waitForFunction(()=>document.querySelector('.vault-stage').getAnimations({subtree:true}).every(a=>a.playState==='finished'));
      await page.locator('#vault').screenshot({path:'.tools/vault-landing-'+width+'.png',animations:'disabled'});
    }
    await page.click('#vault-next');
    await page.waitForSelector('.vault-letter[data-state="opened"]');
    assert.equal(await page.textContent('#vault-example'),message);
    await page.click('#vault-next');
    await page.click('#vault-next');
    await page.waitForSelector('.vault-letter[data-state="sealed"]');
    assert.notEqual(await page.textContent('#vault-example'),encrypted);
    assert.equal(requests.length,sent,'Sample must stay inside the browser');
    if(!animated)assert.equal(await page.evaluate(()=>document.getAnimations().length),0);
    await page.click('#vault .button[href="/app#vault"]');
    await page.waitForSelector('#vault #hv-example');
    await page.goto(origin);
    await page.waitForSelector('.mini-bar svg');
    if(width<=760)await page.click('.menu');
    await page.click('nav a[href="#steps"]');
    await page.waitForFunction(()=>Math.abs(document.getElementById('steps').getBoundingClientRect().top)<40,null,{timeout:6000});
    if(animated)await page.waitForSelector('#steps .entering',{state:'attached'});
    else assert.equal(await page.locator('.entering').count(),0);
    await page.click('[data-step="1"]');
    assert.equal(await page.textContent('#visual-title'),'Encrypted backup');
    await page.click('[data-step="2"]');
    assert.equal(await page.textContent('#visual-title'),'Proof verified');
    await page.click('details:nth-of-type(3) summary');
    assert(await page.isVisible('details[open] p'));
    await page.waitForTimeout(950);
    if(capture&&(width===1440||width===390))await page.screenshot({path:'.tools/landing'+width+'.png',fullPage:true});
    await page.click('.plan a');
    await page.waitForSelector('#workspace #orb svg',{timeout:15000});
    assert.equal(page.url(),origin+'/app');
    assert.equal(await page.getAttribute('#varial-pass','aria-pressed'),'true');
    assert.deepEqual(await page.locator('#pass-picker button').allTextContents(),['Varial pass','Sponsored']);
    await page.click('nav a[href="#privacy"]');
    await page.waitForSelector('#privacy');
    await page.click('nav a[href="#workspace"]');
    await page.waitForSelector('#workspace');
    if(!animated)assert.equal(await page.evaluate(()=>document.getAnimations().length),0);
    assert.deepEqual(errors,[]);
    console.log('Passed',width);
    await page.close();
  }
}finally{app.close();await browser.close()}
