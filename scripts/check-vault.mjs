// Two isolated Chrome profiles, a temporary usage database, and no payments.
// --testnet reads existing registry entries. The group is always a demo.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {readFileSync,mkdirSync} from 'node:fs';
import {createApp} from '../src/server.mjs';
import {deployedPolicy,openGate} from '../src/redemption.mjs';
import {groupCode,rosterMask} from '../src/sponsorship.mjs';
import {seal} from '../web/vault.js';
import {localSample,testnetSample} from './sample.mjs';

const live=process.argv.includes('--testnet');
const policy=deployedPolicy();
const sample=live?await testnetSample(policy):await localSample(4);
if(!sample||sample.leaves.length<3)throw Error('This check needs an existing active sample and three registry positions.');
const {hash,leaves,roots,secret,expiry}=sample;
if(!live)policy.snapshot=async()=>[leaves,roots];
const own=leaves.findIndex(x=>BigInt(x)===hash(hash(secret),expiry));
const indices=[own,...leaves.map((_,i)=>i).filter(i=>i!==own).slice(0,2)];
const group=await groupCode({id:randomBytes(32).toString('hex'),mask:rosterMask(indices),until:expiry},policy.contract);
const pw=randomBytes(24).toString('hex'),pw2=randomBytes(24).toString('hex');
const pass=await seal(String(secret),pw,policy.contract);
const gate=openGate(':memory:',policy);
const server=createApp({gate,snapshot:policy.snapshot,model:{ready:false}}).listen(0,'127.0.0.1');
await once(server,'listening');
const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'});
const capture=process.argv.includes('--screenshots');
if(capture)mkdirSync('.tools',{recursive:true});
const posts=[],errors=[];
const message='Please add a second practice session. <b>Sample only.</b>';
const waitFor=(page,id,text)=>page.locator('#hv-'+id).filter({hasText:text}).waitFor();
const screens=async(page,name)=>{
  for(const width of [320,390,520,791,1024,1360]){
    await page.setViewportSize({width,height:850});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Overflow '+name+' at '+width);
    if(capture&&(width===390||width===1360))
      await page.screenshot({path:'.tools/vault-'+name+'-'+width+'.png',fullPage:true});
  }
};
async function open(){
  const page=await browser.newPage({reducedMotion:'reduce'});
  page.setDefaultTimeout(70000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
    const req=route.request();
    if(!req.url().startsWith(origin+'/')){errors.push('Unexpected external call');return route.abort()}
    if(req.method()==='POST'){
      if(req.url()!==origin+'/api/vault')errors.push('Unexpected POST');
      const body=req.postData();
      for(const value of [message,pw,pw2,pass,String(secret),group])if(body.includes(value))errors.push('Private field in payload');
      const data=JSON.parse(body);
      posts.push(data);
      if(data.action==='send'&&posts.filter(x=>x.action==='send').length===2){
        const delivered=await route.fetch();
        assert.equal(delivered.status(),200);
        return route.abort('failed');
      }
    }
    return route.continue();
  });
  await page.goto(origin+'/app#vault');
  await page.waitForSelector('#vault');
  return page;
}
const post=async(data,token)=>fetch(origin+'/api/vault',{method:'POST',
  headers:{'Content-Type':'application/json',...token&&{Authorization:'Bearer '+token}},body:JSON.stringify(data)});
try{
  const admin=await open(),person=await open();
  await person.click('#hv-example');
  await waitFor(person,'opened','slides');
  await person.click('#hv-tamper');
  await waitFor(person,'opened','Decryption failed');
  assert.equal(posts.length,0);
  await screens(person,'start');
  await admin.click('#hv-recipient');
  await admin.fill('#hv-group',group);
  await admin.fill('#hv-pw',pw2);
  await admin.fill('#hv-again',pw2);
  const download=admin.waitForEvent('download');
  await admin.click('#hv-create');
  const backup=readFileSync(await (await download).path());
  const code=await admin.inputValue('#hv-invite'),fingerprint=await admin.textContent('#hv-fingerprint');
  assert(code.startsWith('HQV1-')&&fingerprint.length===39);
  await person.click('#hv-unlock');
  await person.setInputFiles('#file',{name:'sample.json',mimeType:'application/json',buffer:Buffer.from(pass)});
  await person.fill('#pw',pw);
  await person.press('#pw','Enter');
  await waitFor(person,'balance','5 of 5');
  await person.fill('#hv-code',code);
  await person.fill('#hv-check','incorrect');
  await person.fill('#hv-text',message);
  await person.click('#hv-submit');
  await waitFor(person,'notice','mismatch');
  assert.equal(gate.usage().spent.length,0);
  await person.fill('#hv-check',fingerprint);
  await person.click('#hv-submit');
  await waitFor(person,'notice','Delivered');
  await waitFor(person,'balance','4 of 5');
  const sent=posts[0];
  assert.equal(sent.action,'send');
  assert.equal((await post({...sent,membership:null})).status,400);
  assert.equal((await post({...sent,extra:'unexpected'})).status,400);
  assert.equal((await post(sent)).status,409);
  assert.equal((await post({action:'read',policy:sent.policy})).status,401);
  assert.equal((await post({action:'read',policy:sent.policy},'0'.repeat(64))).status,403);
  assert.equal(gate.usage().spent.length,1);
  await admin.click('#hv-lock');
  await admin.click('#hv-setup summary');
  await admin.setInputFiles('#hv-file',{name:'inbox.json',mimeType:'application/json',buffer:backup});
  await admin.fill('#hv-password',pw2);
  await admin.press('#hv-password','Enter');
  await admin.click('#hv-refresh');
  await admin.click('#hv-letters button');
  await waitFor(admin,'letters',message);
  assert.equal(await admin.locator('#hv-letters b').count(),0);
  await screens(admin,'received');
  await person.fill('#hv-text','Second example, simulate a lost acknowledgement.');
  await person.click('#hv-submit');
  await waitFor(person,'notice','uncertain');
  assert(await person.isDisabled('#hv-submit'));
  await person.reload();
  await person.click('#hv-status');
  await waitFor(person,'notice','Delivered');
  await person.click('#hv-unlock');
  await person.fill('#pw',pw);
  await person.press('#pw','Enter');
  await waitFor(person,'balance','3 of 5');
  await person.click('nav a[href="#workspace"]');
  assert.equal((await person.textContent('#ticket-number')).trim(),'3 / 5');
  assert.equal(posts.filter(x=>x.action==='send').length,2);
  assert.equal(gate.usage().spent.length,2);
  assert.deepEqual(errors,[]);
  console.log(live?'Stellar Testnet (read-only), existing sample.':'Local synthetic registry.',
    'Two browser profiles passed. Both proofs, encryption, tamper detection, backup restore, replay rejection, lost response, shared balance and responsive layout verified.');
}finally{
  await browser.close();server.closeAllConnections();server.close();gate.close();
  await globalThis.curve_bn128?.terminate();
}
