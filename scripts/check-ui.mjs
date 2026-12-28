import {chromium} from 'playwright-core';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {writeFileSync,readFileSync,existsSync,mkdirSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createApp} from '../src/server.mjs';
import {openGate,deployedPolicy} from '../src/redemption.mjs';
import {seal} from '../web/vault.js';
import {loadModel} from '../src/model.mjs';
import {usableReply} from '../src/replies.mjs';
import {fixtureFile,localSample,readFixture} from './sample.mjs';

const purchase=process.argv.includes('--purchase');
const localAI=process.argv.includes('--model');
const capture=!localAI&&!process.argv.includes('--no-screenshots');
const policy=deployedPolicy();
if(purchase&&process.argv.includes('--local'))throw Error('Purchase and local test modes are separate.');
const isolated=!purchase&&(process.argv.includes('--local')||(!fixtureFile()&&!existsSync('.local/browser-purchase.json')));
const fixture=isolated?await localSample():null;
if(fixture)policy.snapshot=async()=>[fixture.leaves,fixture.roots];
console.log(isolated?'Using an isolated local registry.':'Using Stellar Testnet registry reads.');
mkdirSync('.tools',{recursive:true});
const gate=openGate(':memory:',policy);
const sample='Suggest three ideas for a useful weekend project.';
const exerciseFailure=!purchase&&!localAI;
let calls=0;
const model={ready:true,run:localAI?await loadModel(undefined,{hosted:process.argv.includes('--hosted-cpu')}):async message=>{
  if(++calls===1&&exerciseFailure)return 'DIY'.repeat(140);
  return '**Test response** to '+message+'\n\nUse `shelf` and <b>plain text</b>.';
}};
const server=createApp({gate,model,snapshot:policy.snapshot}).listen(0,'127.0.0.1');
await once(server,'listening');
const url='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'});
const stamp='.local/browser-purchase';
const secretPassword=randomBytes(24).toString('hex');
const manifest=JSON.parse(readFileSync('docs/testnet.json','utf8'));
const errors=[];
async function check(){
  let password=secretPassword,content;
  const page=await browser.newPage({viewport:{width:1420,height:950}});
  page.setDefaultNavigationTimeout(90000);
  page.setDefaultTimeout(60000);
  page.on('pageerror',e=>{errors.push(e.message);console.error('Page error',e.message)});
  page.on('console',msg=>{if(msg.type()==='error')console.error('Chrome',msg.text().slice(0,240))});
  page.on('requestfailed',r=>console.log('Failed request',r.url().split('?')[0],r.failure()?.errorText));
  const chats=[];
  let redeemed=0;
  page.on('request',r=>{
    if(!r.url().startsWith(url+'/api/'))return;
    const data=r.postData()||'';
    if(!data)return;
    const payload=JSON.parse(data);
    assert(!data.includes(password));
    if(r.url().endsWith('/api/redeem')){
      redeemed++;
      assert.deepEqual(Object.keys(payload).sort(),['proof','publicSignals']);
      assert.equal(payload.publicSignals.length,5);
      assert(!/secret|merkle_path|expiry_epoch|path_indices|wallet|password/.test(data));
    }
    if(r.url().endsWith('/api/chat')){
      assert.deepEqual(Object.keys(payload).sort(),['history','message']);
      chats.push(payload);
    }
  });
  await page.goto(url+'/app');
  await page.waitForSelector('#orb svg',{timeout:8000});
  await page.evaluate(()=>document.fonts.ready);
  if(capture)await page.screenshot({path:'.tools/desktop.png',animations:'disabled'});
  await page.setViewportSize({width:390,height:844});
  if(capture)await page.screenshot({path:'.tools/mobile.png',fullPage:true,animations:'disabled'});
  for(const name of ['privacy','developers','workspace']){
    await page.click('nav a[href="#'+name+'"]');
    await page.waitForSelector('#'+name);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  await page.setViewportSize({width:1280,height:850});
  if(!purchase){
    const mainKey='hushquota:'+manifest.contract;
    await page.evaluate(key=>localStorage.setItem(key,'sample placeholder'),mainKey);
    // Chromium consumes Clear-Site-Data during navigation. Check the raw
    // response separately, then confirm storage survived the actual reload.
    const fresh=await fetch(url+'/app?fresh=1');
    assert.equal(fresh.headers.get('clear-site-data'),'"cache"');
    await fresh.text();
    await page.goto(url+'/app?fresh=1');
    await page.waitForSelector('#test-mode');
    assert.equal(await page.textContent('#badge'),'30 DAYS');
    assert.equal(await page.evaluate(key=>localStorage.getItem(key),mainKey),'sample placeholder');
    assert.equal(page.url(),url+'/app?test=1');
    console.log('Fresh test mode preserves main workspace storage.');
  }
  assert.equal(await page.getAttribute('#varial-pass','aria-pressed'),'true');
  assert.deepEqual(await page.locator('#pass-picker button').allTextContents(),['Varial pass','Sponsored']);
  await page.click('nav a[href="#developers"]');
  await page.click('#open-demo');
  await page.waitForSelector('#demo-controls');
  assert(!await page.isVisible('#pass-picker'));
  assert(!await page.isVisible('#modal'));
  await page.click('#buy');
  assert(await page.isVisible('#demo'));
  if(purchase){
    if(existsSync(stamp+'.json'))throw Error('Test fixture already purchased. Restore instead.');
    await page.fill('#pw',secretPassword);
    await page.fill('#again',secretPassword);
    writeFileSync(stamp+'.pw',secretPassword,{flag:'wx',mode:0o600});
    await page.click('#demo');
    try{
      await page.waitForFunction(()=>document.querySelector('#backup')||document.querySelector('#error').textContent||document.querySelector('#modal-title').textContent==='Check payment status',null,{timeout:95000});
      const state=await page.evaluate(()=>({title:document.querySelector('#modal-title').textContent,error:document.querySelector('#error').textContent}));
      console.log('Purchase',state);
      await page.waitForSelector('#backup',{timeout:2000});
    }finally{
      const stored=await page.evaluate(key=>localStorage.getItem(key),'hushquota:'+manifest.contract);
      if(stored)writeFileSync(stamp+'.json',stored,{flag:'wx',mode:0o600});
      else if(!await page.locator('a[href*="/tx/"]').count())console.log('No signed transaction in this browser.');
    }
    const pending=page.waitForEvent('download');
    await page.click('#backup');
    const download=await pending;
    assert.equal(readFileSync(await download.path(),'utf8'),readFileSync(stamp+'.json','utf8'));
    await page.click('#done');
    await page.reload();
    await page.click('#buy');
    await page.fill('#pw',secretPassword);
    await page.click('#unlock');
  }else{
    await page.click('#close');
    const fromDisk=!isolated&&existsSync(stamp+'.json');
    password=fromDisk?readFileSync(stamp+'.pw','utf8'):secretPassword;
    content=fromDisk?readFileSync(stamp+'.json','utf8'):
      await seal(String(fixture?.secret??readFixture()),password,manifest.contract);
    await page.click('#restore');
    await page.setInputFiles('#file',{name:'test.json',mimeType:'application/json',buffer:Buffer.from(content)});
    await page.fill('#pw','incorrect');
    await page.click('#unlock');
    await page.waitForFunction(()=>document.querySelector('#error').textContent.includes('password'));
    await page.fill('#pw',password);
    await page.click('#unlock');
  }
  await page.waitForFunction(()=>!document.querySelector('#modal').open||document.querySelector('#error').textContent,null,{timeout:90000});
  assert.equal(await page.textContent('#error'),'');
  await page.waitForFunction(()=>document.querySelector('#badge').textContent==='ACTIVE');
  await page.click('#email-example');
  await page.click('#send');
  assert.match(await page.textContent('#notice'),/Add the topic/);
  assert.equal(redeemed,0);
  await page.fill('#prompt','Contact hello@example.com tomorrow.');
  await page.click('#send');
  assert.equal(await page.textContent('#preview'),'Contact [email] tomorrow.');
  await page.click('#edit');
  await page.route('**/api/health',route=>route.fulfill({json:{ready:false}}),{times:1});
  await page.fill('#prompt','Retry this draft');
  await page.click('#send');
  await page.waitForFunction(()=>document.querySelector('#notice').textContent.includes('loading'));
  assert.equal(await page.inputValue('#prompt'),'Retry this draft');
  assert.equal(await page.locator('.msg').count(),0);
  assert.equal(await page.textContent('#ticket-number'),'5 / 5');
  assert.equal(redeemed,0);
  await page.getByRole('button',{name:'Brainstorm ideas'}).click();
  assert.equal(await page.inputValue('#prompt'),sample);
  await page.click('#send');
  await page.waitForSelector('.pending i');
  assert.equal(await page.locator('.msg.user').count(),1);
  assert.equal(await page.locator('.pending i').count(),3);
  await page.waitForFunction(()=>document.querySelector('.msg.ai')||!document.querySelector('#send').disabled,null,{timeout:150000});
  assert.equal(await page.locator('.pending').count(),0);
  if(exerciseFailure){
    assert.match(await page.textContent('#notice'),/credit was restored/);
    assert.equal(await page.inputValue('#prompt'),sample);
    assert.equal(await page.locator('.msg').count(),0);
    assert.match(await page.textContent('#status'),/^3 replies left/);
    assert.equal(await page.textContent('#ticket-number'),'4 / 5');
    await page.click('#send');
  }
  const response=page.locator('.msg.ai').first();
  await response.waitFor({timeout:100000});
  const answer=await response.textContent();
  assert(usableReply(answer));
  assert.equal(chats.at(-1).message,sample);
  assert.deepEqual(chats.at(-1).history,[]);
  if(localAI)console.log('Weekend project response:',answer);
  else{
    assert.equal(await response.locator('strong').textContent(),'Test response');
    assert.equal(await response.locator('code').textContent(),'shelf');
    assert.equal(await response.locator('b').count(),0);
    assert(answer.includes('<b>plain text</b>'));
  }
  assert.equal(redeemed,1);
  assert.equal(await page.textContent('#ticket-number'),'4 / 5');
  assert.match(await page.textContent('#status'),/^2 replies left/);
  await page.click('nav a[href="#developers"]');
  await page.waitForSelector('#session-trace');
  assert.match(await page.textContent('#trace-ms'),/^\d+\.\d{2} s$/);
  assert.equal(await page.textContent('#trace-messages'),'1 of 3');
  assert.equal(await page.textContent('#trace-signals'),'Proof + 5 public values');
  assert.equal(await page.textContent('#trace-history'),'0 prior exchanges');
  assert(!(await page.textContent('#developers')).includes(sample));
  assert(!(await page.textContent('#developers')).includes(password));
  await page.click('nav a[href="#workspace"]');
  if(!purchase){
    // Turn the guard off briefly for a fictitious contact. On the next
    // request, the guard must filter that earlier turn as well as the draft.
    if(!localAI)await page.click('#guard');
    const marked='Maple Studio';
    const second=localAI?'Write a two-sentence thank-you note to Maple Studio for the feedback.':'Write to Maple Studio at old@example.com.';
    await page.setViewportSize({width:390,height:844});
    await page.fill('#prompt',second);
    await page.locator('#prompt').evaluate((el,name)=>{
      const start=el.value.indexOf(name);
      el.setSelectionRange(start,start+name.length);
    },marked);
    await page.click('#hide-details');
    assert.equal(await page.inputValue('#detail-value'),marked);
    await page.selectOption('#detail-kind',{label:'Client'});
    await page.click('#detail-add');
    assert.match(await page.textContent('#hide-details'),/1 hidden/);
    await page.click('#send');
    assert.equal(await page.textContent('#preview'),second.replace(marked,'[Client 1]'));
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.click('#redacted');
    await page.waitForFunction(()=>!document.querySelector('#send').disabled,null,{timeout:105000});
    assert.equal(await page.locator('.msg.ai').count(),2,await page.textContent('#notice'));
    const bubble=page.locator('.msg.ai').nth(1);
    assert.equal(await bubble.locator('mark').first().textContent({timeout:4000}),marked);
    console.log('Private draft restored in the displayed reply, with no original name in the sent messages.');
    assert(!JSON.stringify(chats).includes(marked));
    assert.equal(await page.evaluate(name=>[localStorage,sessionStorage].every(store=>!JSON.stringify(store).includes(name)),marked),true);
    await page.setViewportSize({width:1280,height:850});
    assert.equal(chats.at(-1).history.length,1);
    assert.equal(chats.at(-1).history[0].question,sample);
    assert.match(await page.textContent('#status'),/^1 reply left/);
    if(!localAI){
      assert.equal(chats.at(-1).message,'Write to [Client 1] at old@example.com.');
      await page.click('#guard');
    }
    await page.fill('#prompt','Draft a short thank-you note for hello@example.com.');
    await page.click('#send');
    assert.equal(await page.textContent('#preview'),'Draft a short thank-you note for [email].');
    await page.click('#redacted');
    await page.waitForFunction(()=>!document.querySelector('#send').disabled,null,{timeout:105000});
    assert.equal(await page.locator('.msg.ai').count(),3,await page.textContent('#notice'));
    assert.equal(chats.at(-1).history.length,2);
    assert(!JSON.stringify(chats.at(-1)).includes('@example.com'));
    assert(!JSON.stringify(chats).includes(marked));
    assert(chats.at(-1).history[1].question.includes('[Client 1]'));
    assert(!(await page.textContent('#developers')).includes(marked));
    assert.equal(await page.evaluate(name=>[localStorage,sessionStorage].every(store=>!JSON.stringify(store).includes(name)),marked),true);
    assert.match(await page.textContent('#notice'),/Session complete/);
    assert.equal(await page.textContent('#trace-messages'),'3 of 3');
    assert.equal(await page.textContent('#trace-history'),'2 prior exchanges');
    assert.equal(await page.textContent('#ticket-number'),'4 / 5');
    assert.equal(redeemed,1);
    assert.equal(gate.usage().spent.length,1);
    console.log('Verified three replies with one slot, redacted context and private browser metrics.');
  }
  await page.click('#clear');
  assert.equal(await page.textContent('#hide-details'),'Hide details');
  assert(await page.isVisible('#welcome'));
  if(!purchase){
    const unlocked=async (tab,keyboard=false)=>{
      await tab.fill('#pw',password);
      if(keyboard)await tab.press('#pw','Enter');
      else await tab.click('#unlock');
      await tab.waitForFunction(()=>!document.querySelector('#modal').open||document.querySelector('#error').textContent,null,{timeout:90000});
      assert.equal(await tab.textContent('#error'),'');
      assert.equal(await tab.textContent('#ticket-number'),'4 / 5');
    };
    assert.equal(await page.locator('#session-trace').evaluate(el=>el.hidden),true);
    assert.equal(await page.textContent('#trace-history'),'');
    await page.reload();
    await page.waitForSelector('#orb svg');
    assert.equal(await page.textContent('#ticket-number'),'? / 5');
    await page.click('#buy');
    await unlocked(page,true);
    const other=await browser.newPage({timezoneId:'Asia/Kolkata'});
    other.setDefaultTimeout(60000);
    let usageReads=0,redemptions=0;
    other.on('request',request=>{
      if(request.url().startsWith(url+'/api/usage')){
        usageReads++;
        assert.equal(request.url(),url+'/api/usage');
        assert.equal(request.method(),'GET');
        assert.equal(request.postData(),null);
      }
      if(request.url().endsWith('/api/redeem'))redemptions++;
    });
    await other.goto(url+'/app#developers');
    await other.click('#open-demo');
    await other.click('#restore');
    await other.setInputFiles('#file',{name:'restore.json',mimeType:'application/json',buffer:Buffer.from(content)});
    await unlocked(other);
    assert.equal(await other.evaluate(k=>localStorage.getItem(k),'hushquota:'+manifest.contract),content);
    assert.equal(await other.evaluate(k=>localStorage.getItem(k+':varial'),'hushquota:'+manifest.contract),null);
    await other.click('#exit-demo');
    assert.equal(await other.getAttribute('#varial-pass','aria-pressed'),'true');
    assert.equal(await other.textContent('#badge'),'30 DAYS');
    assert.match(await other.textContent('#reset-time'),/5:30.*00:00 UTC/);
    assert(usageReads>0);
    assert.equal(redemptions,0);
    assert.equal(gate.usage().spent.length,1);
    await other.close();
    console.log('Same pass showed 4/5 after password unlock and restore in a clean profile, with no extra redemption.');
  }
  assert.equal(errors.length,0);
  console.log('Desktop, mobile, backup, proof, chat and clearing checks passed.');
}
try{await check()}catch(e){console.error(e); process.exitCode=1}finally{
  await browser.close();server.close();gate.close();
}
process.exit(process.exitCode||0);
