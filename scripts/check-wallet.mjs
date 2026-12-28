// Isolated browser with a controlled Varial message bridge. No external RPC calls.
import {build} from 'esbuild';
import {chromium} from 'playwright-core';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import assert from 'node:assert/strict';
import {seal} from '../web/vault.js';
import {createApp} from '../src/server.mjs';
import {Keypair,Networks,TransactionBuilder} from '@stellar/stellar-sdk';
import {mockVarial} from './varial-fixture.mjs';

const {contract}=JSON.parse(readFileSync('docs/testnet.json'));
const wallet=Keypair.random();
const key='hushquota:'+contract;
const varialKey=key+':varial';
const password=randomBytes(16).toString('hex');
const original=await seal('1234567',password,contract);
const failures=[];
const submitted=[],faucet=[];
const app=createApp({model:{ready:false}}).listen(0,'127.0.0.1');
await once(app,'listening');
const origin='http://127.0.0.1:'+app.address().port;
// Only this test bundle gets a simulated ledger. Use the actual SDK, extension
// message protocol, transaction builder, signature verification and vault.
const {outputFiles}=await build({stdin:{resolveDir:process.cwd(),contents:`
  import {Account,rpc,nativeToScVal} from '@stellar/stellar-sdk';
  import './web/app.js';
  const api=rpc.Server.prototype;
  api.getAccount=async addr=>{
    if(window.scenario==='unfunded')throw Error('missing');
    return new Account(addr,'4');
  };
  api.prepareTransaction=async tx=>tx;
  api.sendTransaction=async tx=>{
    await window.recordSubmission(tx.toXdr());
    return {status:'PENDING'};
  };
  api.pollTransaction=async()=>({status:'SUCCESS',returnValue:nativeToScVal([0,Math.floor(Date.now()/86400000)+30,1n],{type:['u32','u32','u256']})});
`},write:false,bundle:true,format:'esm',platform:'browser',minify:true,
  define:{'__CONTRACT__':JSON.stringify(contract)},alias:{circomlibjs:'./node_modules/circomlibjs/src/poseidon_wasm.js'}});
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'});
try{
  const context=await browser.newContext({viewport:{width:390,height:844}});
  context.setDefaultTimeout(30000);
  context.setDefaultNavigationTimeout(60000);
  await context.route('**/*',route=>{
    const url=route.request().url();
    if(url.startsWith('https://friendbot.stellar.org/?addr=')){
      faucet.push(new URL(url).searchParams.get('addr'));
      return route.fulfill({status:200,body:'{}'});
    }
    if(!url.startsWith(origin+'/')){failures.push('Unexpected external request');return route.abort()}
    if(url===origin+'/app.js')return route.fulfill({contentType:'text/javascript',body:Buffer.from(outputFiles[0].contents)});
    return route.continue();
  });
  await context.exposeFunction('recordSubmission',tx=>{submitted.push(tx)});
  await mockVarial(context,wallet);
  context.on('page',page=>page.on('pageerror',e=>{failures.push(e.message);console.error(e.message)}));
  const page=await context.newPage();
  await page.goto(origin+'/app',{waitUntil:'domcontentloaded'});
  await page.waitForSelector('#orb svg');
  assert.deepEqual(await page.evaluate(()=>window.calls),[],'workspace must not silently request wallet access');
  assert.deepEqual(await page.locator('#pass-picker button').allTextContents(),['Varial pass','Sponsored']);
  assert.equal(await page.getAttribute('#varial-pass','aria-pressed'),'true');
  assert.equal((await page.textContent('#buy')).trim(),'Buy with Varial');
  assert(!await page.isVisible('#demo-controls'));
  assert.equal(await page.locator('#notice a').count(),0);
  // A pre-upgrade tab may remember "main". Its pass must not become a Varial pass.
  await page.evaluate(([k,v])=>{
    localStorage.setItem(k,v);
    sessionStorage.setItem(k+':selected','main');
  },[key,original]);
  await page.reload();
  await page.waitForSelector('#orb svg');
  assert.equal(await page.textContent('#badge'),'30 DAYS');
  assert.equal(await page.getAttribute('#varial-pass','aria-pressed'),'true');
  assert.equal(await page.getAttribute('#notice a','href'),'#developers');
  await page.click('#wallet');
  const status=page.locator('#wallet-status');
  const waitFor=async(selector,text)=>page.locator(selector).filter({hasText:text}).waitFor();
  await waitFor('#wallet-status','No response');
  assert.equal(await page.evaluate(()=>window.calls.length),2);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  for(const [scenario,message] of [['denied','wasn’t granted'],['wrong-network','Switch Varial'],['unfunded','Couldn’t load'],['ready','Account found']]){
    await page.evaluate(mode=>window.scenario=mode,scenario);
    await page.click('#check-wallet');
    await waitFor('#wallet-status',message);
    assert.doesNotMatch(await status.textContent(),/No payment was made/i);
    console.log(scenario,await status.textContent());
  }
  assert.equal(submitted.length,0);
  assert.equal(await page.evaluate(()=>window.calls.includes('SUBMIT_TRANSACTION')),false);
  const approvalCount=await page.evaluate(()=>window.calls.filter(x=>x==='REQUEST_ACCESS').length);
  assert.equal(await page.evaluate(()=>window.calls.includes('DISCONNECT')),false);
  await page.click('#close');
  assert.equal((await page.textContent('#wallet')).trim(),'Connected');
  assert.equal(await page.textContent('#badge'),'30 DAYS');
  assert.equal(await page.getAttribute('#varial-pass','aria-pressed'),'true');
  await page.click('#wallet');
  await page.click('#use-varial');
  await waitFor('#wallet-status','Connected');
  assert.equal(await page.getAttribute('#varial-pass','aria-pressed'),'true');
  assert.equal(await page.locator('#demo').count(),0);
  await page.fill('#pw',password);
  await page.fill('#again',password);
  const other=await context.newPage();
  await other.goto(origin+'/',{waitUntil:'domcontentloaded'});
  await other.evaluate(name=>new Promise(resolve=>{
    navigator.locks.request(name,()=>new Promise(release=>{window.release=release;resolve()}));
  }),key);
  await page.click('#varial');
  await waitFor('#error','Another tab');
  await other.evaluate(()=>window.release());
  await other.close();
  for(const [scenario,message] of [['cancel','did not approve'],['wrong-signer','different account']]){
    await page.evaluate(mode=>window.scenario=mode,scenario);
    await page.click('#varial');
    await page.waitForFunction(()=>!document.querySelector('#close').disabled);
    const error=await page.textContent('#error');
    assert(error.includes(message),error);
    assert.equal(await page.evaluate(k=>localStorage.getItem(k),varialKey),null);
    assert.equal(await page.evaluate(k=>localStorage.getItem(k),key),original);
    assert.equal(submitted.length,0);
  }
  await page.evaluate(()=>window.scenario='ready');
  await page.click('#varial');
  await page.waitForFunction(()=>!document.querySelector('#close').disabled);
  assert.equal(await page.textContent('#error'),'');
  assert.equal(await page.textContent('#modal-title'),'Your pass is ready');
  await page.waitForSelector('#backup');
  assert.equal(submitted.length,1);
  assert.equal(await page.textContent('#badge'),'ACTIVE');
  const stored=await page.evaluate(k=>localStorage.getItem(k),varialKey);
  assert.equal(await page.evaluate(k=>localStorage.getItem(k),key),original);
  assert.equal(await page.evaluate(()=>window.calls.filter(x=>x==='REQUEST_ACCESS').length),approvalCount);
  assert(JSON.parse(stored).ciphertext&&!stored.includes(password));
  await page.click('#done');
  await page.click('#wallet');
  await page.click('#disconnect-wallet');
  await waitFor('#wallet-status','disconnected');
  await page.click('#close');
  assert.equal(await page.textContent('#wallet-label'),'Connect Varial');
  assert.equal(await page.textContent('#badge'),'ACTIVE');
  await page.click('nav a[href="#developers"]');
  assert.equal(await page.textContent('#open-demo span'),'Open saved demo');
  await page.click('#open-demo');
  await page.waitForSelector('#demo-controls');
  assert.equal(await page.textContent('#badge'),'LOCKED');
  assert(!await page.isVisible('#pass-picker'));
  await page.click('#restore');
  const downloading=page.waitForEvent('download');
  await page.click('#backup');
  const download=await downloading;
  assert.equal(download.suggestedFilename(),'hushquota-pass.json');
  assert.equal(readFileSync(await download.path(),'utf8'),original);
  await page.click('#close');
  await page.click('#exit-demo');
  assert.equal(await page.getAttribute('#varial-pass','aria-pressed'),'true');
  assert.equal(await page.textContent('#badge'),'LOCKED');
  assert.equal(await page.evaluate(k=>localStorage.getItem(k),key),original);
  assert.equal(await page.evaluate(k=>localStorage.getItem(k),varialKey),stored);
  // The demo checkout uses only a disposable signer. Both Friendbot and RPC
  // are intercepted, and the isolated test storage must leave existing passes alone.
  await page.goto(origin+'/app?test=1#developers');
  await page.waitForSelector('#proof-art svg');
  assert.equal(await page.textContent('#open-demo span'),'Open demo');
  await page.click('#open-demo');
  await page.waitForSelector('#demo-controls');
  assert.equal((await page.textContent('#buy')).trim(),'Get demo pass');
  assert(!await page.isVisible('#modal'));
  await page.click('#buy');
  assert.equal(await page.locator('#varial').count(),0);
  await page.fill('#pw',password);
  await page.fill('#again',password+'x');
  await page.click('#demo');
  await waitFor('#error','match');
  assert.equal(faucet.length,0);
  assert.equal(submitted.length,1);
  await page.fill('#again',password);
  await page.click('#demo');
  await page.waitForFunction(()=>!document.querySelector('#close').disabled);
  assert.equal(await page.textContent('#error'),'');
  assert.equal(await page.textContent('#modal-title'),'Your pass is ready');
  assert.deepEqual(await page.evaluate(()=>window.calls),[]);
  assert.equal(faucet.length,1);
  assert.equal(submitted.length,2);
  const simulated=TransactionBuilder.fromXdr(submitted[1],Networks.TESTNET);
  assert.equal(simulated.source,faucet[0]);
  assert.notEqual(simulated.source,wallet.publicKey());
  assert.equal(simulated.signatures.length,1);
  assert.equal(await page.evaluate(k=>localStorage.getItem(k),key),original);
  assert.equal(await page.evaluate(k=>localStorage.getItem(k),varialKey),stored);
  assert(await page.evaluate(k=>!!JSON.parse(localStorage.getItem(k+':test')).ciphertext,key));
  assert.equal(await page.evaluate(k=>localStorage.getItem(k+':test:varial'),key),null);
  await page.click('#done');
  await page.click('#exit-demo');
  assert.equal(await page.getAttribute('#varial-pass','aria-pressed'),'true');
  console.log('Only an explicit demo checkout used the mock faucet. No Varial prompt and no live payments.');
  await page.goto(origin+'/app');
  await page.waitForSelector('#orb svg');
  await page.evaluate(k=>localStorage.setItem(k,'damaged backup'),varialKey);
  await page.reload();
  await page.click('#buy');
  await page.fill('#pw',password);
  await page.click('#unlock');
  await waitFor('#error','backup file');
  assert.deepEqual(failures,[]);
  console.log('Passed separate passes, explicit connect and disconnect, missing wallet, access, network, account, multi-tab lock, cancellation, signer, purchase and damaged storage checks.');
}finally{await browser.close();app.closeAllConnections();app.close()}
