// The controlled RPC and Varial bridge exist only in this isolated test bundle.
// The browser, signed XDR, backups, real circuit, pinned verifier and SQLite
// are exercised together. No Testnet transactions leave the test.
import {build} from 'esbuild';
import {chromium} from 'playwright-core';
import {once} from 'node:events';
import {readFileSync,mkdirSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import assert from 'node:assert/strict';
import {Address,Keypair,Networks,TransactionBuilder,scValToNative} from '@stellar/stellar-sdk';
import {mockVarial} from './varial-fixture.mjs';
import {createApp} from '../src/server.mjs';
import {openGate,deployedPolicy} from '../src/redemption.mjs';
import {hasher,tree,utcDay} from '../src/pass.mjs';
import {requestCode,groupCode,parseGroup,rosterMask} from '../src/sponsorship.mjs';
import {unlock,seal} from '../web/vault.js';

const {contract}=JSON.parse(readFileSync('docs/testnet.json'));
const hash=await hasher(),day=utcDay(),expiry=day+30;
let now=day*86400000+3600000;
const leaves=[hash(hash(821n),expiry)];
const root=()=>BigInt(tree(hash,leaves,0).merkle_root);
const snapshot=async()=>[[...leaves],[root()]];
const gate=openGate(':memory:',{vk:deployedPolicy().vk,snapshot,clock:()=>now});
const app=createApp({gate,snapshot,model:{ready:true,run:async message=>'Answer to '+message}}).listen(0,'127.0.0.1');
await once(app,'listening');
const origin='http://127.0.0.1:'+app.address().port;
const {outputFiles}=await build({stdin:{resolveDir:process.cwd(),contents:`
  import {Account,rpc,nativeToScVal} from '@stellar/stellar-sdk';
  import './web/app.js';
  const api=rpc.Server.prototype;
  api.getAccount=async address=>new Account(address,'4');
  api.prepareTransaction=async tx=>tx;
  api.sendTransaction=async tx=>{
    await window.submitFixture(tx.toXdr());
    return {status:'PENDING'};
  };
  async function check(tx){
    const r=await window.receiptFixture(tx);
    return {status:'SUCCESS',returnValue:nativeToScVal([r.index,r.expiry,BigInt(r.root)],{type:['u32','u32','u256']})};
  }
  api.getTransaction=check;
  api.pollTransaction=async tx=>{
    if(window.loseResult){window.loseResult=false;throw Error('simulated lost response')}
    return check(tx);
  };
`},write:false,bundle:true,format:'esm',platform:'browser',minify:true,
  define:{'__CONTRACT__':JSON.stringify(contract)},alias:{circomlibjs:'./node_modules/circomlibjs/src/poseidon_wasm.js'}});
const wallet=Keypair.random(),transactions=new Map(),errors=[],posts=[];
const password=randomBytes(20).toString('hex'),recordPassword=randomBytes(18).toString('hex');
const main='hushquota:'+contract;
const key=main+':sponsored';
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'});
const waitText=(page,id,value)=>page.locator(id).filter({hasText:value}).waitFor();
const fits=async(page,width)=>{
  await page.setViewportSize({width,height:870});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Overflow at '+width);
  assert(await page.evaluate(()=>{
    const items=Array.from(document.querySelectorAll('header .bar > *'),el=>el.getBoundingClientRect());
    return items.every((r,i)=>items.slice(i+1).every(s=>r.right<=s.left||r.left>=s.right||r.bottom<=s.top||r.top>=s.bottom));
  }),'Header collision at '+width);
};
async function open(sponsor=false){
  const context=await browser.newContext({viewport:{width:1240,height:870},reducedMotion:'reduce'});
  context.setDefaultTimeout(45000);
  await context.route('**/*',route=>{
    const url=route.request().url();
    if(sponsor&&url.startsWith('https://friendbot.stellar.org/?addr='))return route.fulfill({status:200,body:'{}'});
    if(!url.startsWith(origin+'/')){errors.push('Unexpected external call');return route.abort()}
    if(sponsor&&url===origin+'/app.js')return route.fulfill({contentType:'text/javascript',body:Buffer.from(outputFiles[0].contents)});
    return route.continue();
  });
  if(sponsor){
    await mockVarial(context,wallet);
    await context.exposeFunction('submitFixture',xdr=>{
      const tx=TransactionBuilder.fromXdr(xdr,Networks.TESTNET);
      const f=tx.operations[0].func.invokeContract;
      assert.equal(f.functionName.toString(),'purchase');
      assert.equal(Address.fromScAddress(f.contractAddress).toString(),contract);
      assert.equal(scValToNative(f.args[0]),tx.source);
      assert(Keypair.fromPublicKey(tx.source).verify(tx.hash(),tx.signatures[0].signature));
      const id=Buffer.from(tx.hash()).toString('hex');
      assert(!transactions.has(id));
      const commitment=scValToNative(f.args[1]);
      assert(!leaves.includes(hash(commitment,expiry)));
      leaves.push(hash(commitment,expiry));
      transactions.set(id,{index:leaves.length-1,expiry,root:String(root()),commitment,source:tx.source});
    });
    await context.exposeFunction('receiptFixture',tx=>{
      const r=transactions.get(tx);
      assert(r);
      return {index:r.index,expiry,root:r.root};
    });
  }
  const page=await context.newPage();
  // Keep the simulated ledger, API and browser clocks aligned, including
  // when the computer running this check is close to midnight.
  await page.clock.setFixedTime(new Date(now));
  page.on('pageerror',err=>errors.push(err.message));
  page.on('request',r=>{
    if(r.url().startsWith(origin+'/api/')&&r.postData())
      posts.push({route:r.url().slice(origin.length),data:r.postData(),sponsor});
  });
  await page.goto(origin+'/app#sponsors');
  await page.waitForSelector('#sponsors');
  await page.evaluate(()=>document.fonts.ready);
  return page;
}
async function download(page,selector){
  const pending=page.waitForEvent('download');
  await page.click(selector);
  const file=await pending;
  const data=readFileSync(await file.path(),'utf8');
  await file.delete();
  return data;
}
async function reviewed(admin,code){
  await admin.fill('#fund-code',code);
  await admin.click('#review-funding');
  await admin.waitForFunction(()=>!document.getElementById('fund-actions')?.hidden||document.getElementById('error').textContent);
  assert.equal(await admin.textContent('#error'),'');
  await admin.waitForSelector('#fund-actions');
}
async function approved(admin,type,expected){
  await admin.click('#fund-'+type);
  await admin.waitForFunction(()=>!document.querySelector('#close').disabled);
  assert.equal(await admin.textContent('#error'),'');
  assert.equal(await admin.textContent('#modal-title'),expected);
  await admin.click('#close');
}
try{
  const person=await open(),admin=await open(true);
  const mainBox=await seal('124911',password,contract);
  await person.evaluate(([main,value])=>{localStorage.setItem(main,value);localStorage.setItem(main+':varial',value)},[main,mainBox]);
  for(const width of [1440,1210,1024,930,820,791,790,390,320])await fits(person,width);
  if(process.argv.includes('--screenshots')){
    mkdirSync('.tools',{recursive:true});
    await person.screenshot({path:'.tools/sponsored-mobile.png',fullPage:true});
    await admin.screenshot({path:'.tools/sponsored-desktop.png',fullPage:true});
  }
  await person.click('#request-seat');
  await person.fill('#pw',password);
  await person.fill('#again',password+'z');
  await person.click('#create-request');
  await waitText(person,'#error','match');
  await person.fill('#again',password);
  await person.click('#create-request');
  await person.waitForSelector('#shared-code');
  await fits(person,320);
  const code=await person.inputValue('#shared-code');
  const encrypted=await download(person,'#backup');
  const secret=await unlock(encrypted,password,contract);
  assert.equal(code,await requestCode(hash(secret),contract));
  assert(!encrypted.includes(secret)&&!encrypted.includes(password)&&!code.includes(secret));
  await person.click('#check-funding');
  await waitText(person,'#error','No active payment');
  assert.equal(transactions.size,0);
  await person.reload();
  await person.waitForSelector('#orb svg');
  assert.equal(await person.getAttribute('#sponsored-pass','aria-pressed'),'true');
  await person.click('#buy');
  await person.fill('#pw',password);
  await person.click('#unlock');
  await person.waitForSelector('#shared-code');
  assert.equal(await person.inputValue('#shared-code'),code);
  assert.equal(posts.length,0);
  console.log('Pending request survives refresh, with no password, pass secret or personal wallet sent.');
  await admin.fill('#fund-code',code+'0');
  await admin.click('#review-funding');
  await waitText(admin,'#error','HQR1');
  await admin.click('#close');
  await reviewed(admin,code);
  await admin.evaluate(()=>{window.scenario='cancel'});
  await admin.click('#fund-varial');
  await waitText(admin,'#error','approve');
  assert.equal(transactions.size,0);
  await admin.evaluate(()=>{window.scenario='ready';window.loseResult=true});
  await approved(admin,'varial','Check this transaction');
  assert.equal(transactions.size,1);
  assert.equal([...transactions.values()][0].source,wallet.publicKey());
  assert.equal([...transactions.values()][0].commitment,hash(secret));
  await admin.reload();
  await waitText(admin,'#sp-pending','1');
  await admin.fill('#fund-code',code);
  await admin.click('#review-funding');
  await waitText(admin,'#error','pending');
  await admin.click('#close');
  await admin.click('#sp-waiting button');
  await admin.click('#confirm-status');
  await waitText(admin,'#sp-confirmed','1');
  assert.equal(await admin.textContent('#sp-pending'),'0');
  assert.equal(transactions.size,1);
  await admin.click('#review-funding');
  await waitText(admin,'#error','already funded');
  await admin.click('#close');
  assert.equal(transactions.size,1);
  assert.equal(await admin.isVisible('#new-group'),false);
  await person.click('#check-funding');
  await waitText(person,'#badge','ACTIVE');
  assert.equal(await person.textContent('#ticket-number'),'5 / 5');
  assert.deepEqual(await person.evaluate(k=>[localStorage.getItem(k),localStorage.getItem(k+':varial')],main),[mainBox,mainBox]);
  console.log('Signed Testnet XDR, approval cancellation, lost response recovery and duplicate funding checks passed.');

  for(const n of [333n,431n]){
    await reviewed(admin,await requestCode(hash(n),contract));
    await approved(admin,'demo','Pass funded');
    assert.equal(await admin.isVisible('#new-group'),n===431n);
  }
  assert.equal(await admin.textContent('#sp-confirmed'),'3');
  assert.equal(await admin.textContent('#sp-total'),'3 XLM');
  assert.equal(transactions.size,3);
  await admin.click('#new-group');
  await admin.click('#create-group');
  await admin.waitForSelector('#shared-code');
  const shared=await admin.inputValue('#shared-code');
  const descriptor=await parseGroup(shared,contract);
  const records=await admin.evaluate(k=>JSON.parse(localStorage.getItem(k+':sponsor-records')),main);
  const readKey=records.groups[0].key;
  assert(!shared.includes(readKey));
  assert(!JSON.stringify(records).includes(secret));
  assert.equal(await admin.evaluate(k=>localStorage.getItem(k),key),null);
  await admin.click('#close');
  await admin.click('#sp-export');
  await admin.fill('#record-password',recordPassword);
  await admin.fill('#record-confirm',recordPassword);
  const backup=await download(admin,'#save-records');
  assert(!backup.includes(readKey)&&!backup.includes(recordPassword));
  await assert.rejects(unlock(backup,recordPassword,contract));
  await person.click('nav a[href="#sponsors"]');
  await person.click('#report-choice');
  const wrongGroup=await groupCode({...descriptor,mask:rosterMask([0,2,3])},contract);
  await person.fill('#join-code',wrongGroup);
  await person.click('#join-report');
  await waitText(person,'#error','outside the group');
  await person.fill('#join-code',shared);
  await person.click('#join-report');
  await waitText(person,'#report-mode','on for this unlock');
  await person.click('#request-seat');
  await person.fill('#prompt','Name a fruit.');
  await person.click('#send');
  await person.waitForFunction(()=>!document.querySelector('#send').disabled,null,{timeout:95000});
  assert.equal(await person.locator('.msg.ai').count(),1,await person.textContent('#notice'));
  assert.equal(await person.textContent('#ticket-number'),'4 / 5');
  assert.equal(gate.usage().spent.length,1);
  assert.match(await person.textContent('#status'),/^2 replies left/);
  await person.fill('#prompt','Now name a vegetable.');
  await person.click('#send');
  await person.waitForFunction(()=>!document.querySelector('#send').disabled);
  assert.equal(await person.locator('.msg.ai').count(),2);
  assert.equal(gate.usage().spent.length,1);
  assert.equal(posts.filter(x=>x.route==='/api/redeem').length,1);
  assert.match(await person.textContent('#status'),/^1 reply left/);
  await person.click('nav a[href="#developers"]');
  await waitText(person,'#trace-signals','2 proofs + group details');
  await person.click('nav a[href="#workspace"]');
  const [redeem,chat]=posts.filter(x=>!x.sponsor);
  assert.equal(redeem.route,'/api/redeem');
  assert.deepEqual(Object.keys(JSON.parse(redeem.data).report).sort(),['id','mask','proof','until']);
  assert.equal(chat.route,'/api/chat');
  assert.deepEqual(JSON.parse(chat.data),{message:'Name a fruit.',history:[]});
  for(const {data} of posts){
    for(const privateValue of [secret,code,readKey,password,recordPassword,encrypted,wallet.publicKey()])
      assert(!data.includes(privateValue),'Request data leaked private information');
  }
  await admin.click('.sp-group button:last-child');
  await waitText(admin,'.sp-results','No reported sessions');
  assert.equal(await admin.locator('.sp-results tbody tr').count(),0);
  await person.click('nav a[href="#sponsors"]');
  await person.click('#report-choice');
  await waitText(person,'#report-mode','off');
  await person.click('#request-seat');
  await person.fill('#prompt','And one more.');
  await person.click('#send');
  await person.waitForFunction(()=>!document.querySelector('#send').disabled);
  assert.equal(await person.locator('.msg.ai').count(),3);
  assert.equal(posts.filter(x=>x.route==='/api/redeem').length,1);
  assert.equal(gate.usage().spent.length,1);
  await person.click('nav a[href="#sponsors"]');
  await person.reload();
  await person.waitForSelector('#sponsors');
  assert.equal(await person.isVisible('#report-choice'),false);
  await person.context().close();
  console.log('Two-proof session redeemed. No identifying fields in chat and no same-day group count.');
  const copy=await open();
  await copy.click('#restore-seat');
  await copy.setInputFiles('#file',{name:'sponsored.json',mimeType:'application/json',buffer:Buffer.from(encrypted)});
  await copy.fill('#pw',password);
  await copy.click('#unlock');
  await waitText(copy,'#badge','ACTIVE');
  assert.equal(await copy.textContent('#ticket-number'),'4 / 5');
  await copy.click('#buy');
  await copy.waitForFunction(()=>!document.querySelector('#buy').disabled,null,{timeout:95000});
  assert.equal(await copy.textContent('#ticket-number'),'3 / 5',await copy.textContent('#notice'));
  const normal=posts.filter(x=>x.route==='/api/redeem').at(-1);
  assert.deepEqual(Object.keys(JSON.parse(normal.data)).sort(),['proof','publicSignals']);
  await copy.context().close();
  now+=86400000;
  await admin.click('.sp-group button:last-child');
  await admin.waitForSelector('.sp-results tbody tr');
  assert.equal(await admin.textContent('.sp-results tbody td:last-child'),'1');
  assert(!/Name a fruit|Answer to/.test(await admin.textContent('#sponsors')));
  for(const width of [1440,820,390,320])await fits(admin,width);
  await admin.context().close();
  const restored=await open();
  await restored.click('#sp-import');
  await restored.setInputFiles('#record-file',{name:'sponsor.json',mimeType:'application/json',buffer:Buffer.from(backup)});
  await restored.fill('#record-password',password);
  await restored.click('#load-records');
  await waitText(restored,'#error','password');
  await restored.fill('#record-password',recordPassword);
  await restored.click('#load-records');
  await waitText(restored,'#sp-confirmed','3');
  await restored.click('.sp-group button:last-child');
  await restored.waitForSelector('.sp-results tbody tr');
  assert.equal(await restored.textContent('.sp-results tbody td:last-child'),'1');
  assert.equal(transactions.size,3);
  assert.deepEqual(errors,[]);
  console.log('Recipient and sponsor backups restored independently. Only the opted-in session appeared after UTC midnight.');
  console.log('Sponsored access passed with isolated RPC, Varial and model fixtures, real proofs and a real replay store.');
}finally{
  await browser.close();
  app.closeAllConnections();app.close();
  gate.close();
  await globalThis.curve_bn128?.terminate();
}
