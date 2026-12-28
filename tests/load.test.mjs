import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {matchUsage} from '../src/usage.mjs';
import {createApp} from '../src/server.mjs';
import {openGate,shareSnapshot,registryReader} from '../src/redemption.mjs';
import {hasher,witness,API_SERVICE,SLOTS} from '../src/pass.mjs';
import {prove,vk} from './proof-fixture.mjs';

// All traffic is loopback. No wallet, live chain or real redemption database.
const day=22000, midnight=day*86400000;
const batch=(n,fn)=>Promise.all(Array.from({length:n},fn));
test('simultaneous registry readers share a request, including failures, then retry fresh',async()=>{
  let reads=0;
  const snapshot=shareSnapshot(async()=>{
    if(++reads===1)throw Error('offline');
    return reads;
  });
  const failed=await batch(40,()=>snapshot().catch(e=>e.message));
  assert(failed.every(x=>x==='offline'));
  assert.equal(reads,1);
  assert((await batch(40,snapshot)).every(x=>x===2));
  assert.equal(await snapshot(),3);
});

test('a burst of registry readers shares one bounded retry, without reusing an old result',async()=>{
  for(const failure of [Error('Account not found: deployment'),{status:503},{response:{status:429}},
    {cause:{code:'ECONNRESET'}},Error('fetch failed')]){
    let attempts=0,waits=0;
    const read=registryReader(async()=>{
      if(++attempts===1)throw failure;
      return attempts;
    },async ms=>{assert.equal(ms,450);waits++});
    assert((await batch(32,read)).every(value=>value===2));
    assert.equal(waits,1);
    assert.equal(await read(),3);
  }
});

test('permanent registry errors stop immediately and persistent outages fail closed after the retry',async()=>{
  let attempts=0;
  const permanent=registryReader(async()=>{attempts++;throw Error('HostError: contract unavailable')});
  await assert.rejects(permanent(),/HostError/);
  assert.equal(attempts,1);
  attempts=0;
  const down=registryReader(async()=>{attempts++;throw Error('fetch failed')},async()=>{});
  await assert.rejects(down(),/fetch failed/);
  assert.equal(attempts,2);
});

test('parallel HTTP redemption, three-message budget, provider outage and UTC rollover',async t=>{
  const hash=await hasher(),secret=97531n,expiry=day+30;
  const leaves=[hash(hash(secret),expiry)];
  const make=(slot,date=day)=>witness(hash,leaves,{secret,expiry,day:date,slot,service:API_SERVICE});
  let now=midnight+1000,reads=0,offline=false,advance=false;
  const root=BigInt(make(0).merkle_root);
  const snapshot=shareSnapshot(async()=>{
    reads++;
    await delay(100);
    if(offline)throw Error('unavailable');
    if(advance)now=midnight+86400000;
    return [leaves,[root]];
  });
  const gate=openGate(':memory:',{vk,snapshot,clock:()=>now});
  let replies=0,concurrent=0,peak=0;
  const model={ready:true,async run(){
    peak=Math.max(peak,++concurrent);
    await delay(65);
    concurrent--;
    replies++;
    return 'ok';
  }};
  const app=createApp({gate,snapshot,model}).listen(0,'127.0.0.1');
  await once(app,'listening');
  t.after(()=>{app.close();app.closeAllConnections();gate.close()});
  const url='http://127.0.0.1:'+app.address().port+'/api/';
  const post=async(path,body,token)=>{
    const result=await fetch(url+path,{method:'POST',headers:{'Content-Type':'application/json',
      ...(token?{authorization:'Bearer '+token}:{})},body:typeof body==='string'?body:JSON.stringify(body)});
    return {status:result.status,body:await result.json()};
  };
  const redeem=p=>post('redeem',p);
  const snapshots=await batch(32,async()=>await (await fetch(url+'snapshot')).json());
  assert(snapshots.every(s=>s.roots[0]===String(root)));
  assert(reads<32,'expected shared reads');
  t.diagnostic('32 overlapping snapshots used '+reads+' registry reads');
  assert.equal((await post('redeem','{')).status,400);
  assert.equal((await post('redeem','x'.repeat(20001))).status,413);
  assert.equal((await post('redeem',{})).status,400);
  const usage=async()=>{
    const response=await fetch(url+'usage');
    assert.equal(response.headers.get('Cache-Control'),'no-store');
    return response.json();
  };
  assert.deepEqual(await usage(),{day,spent:[]});
  const proof=await prove(make(0));
  offline=true;
  assert.equal((await redeem(proof)).status,503);
  offline=false;
  const attempts=await batch(24,()=>redeem(proof));
  const accepted=attempts.filter(r=>r.status===200);
  assert.equal(accepted.length,1);
  assert(attempts.every(r=>[200,409,429].includes(r.status)));
  const {token}=accepted[0].body;
  const list=await usage();
  assert.deepEqual(Object.keys(list),['day','spent']);
  assert.equal(list.spent.length,1);
  assert.notEqual(list.spent[0],proof.publicSignals[4]);
  assert.deepEqual((await matchUsage(hash,secret,list)).slots,new Set([0]));
  assert.equal((await matchUsage(hash,secret+1n,list)).slots.size,0);
  const chat=()=>post('chat',{message:'hello'},token);
  const messages=await batch(24,chat);
  assert(messages.every(r=>[200,429,401].includes(r.status)));
  for(let i=0;i<3&&replies<3;i++)assert.equal((await chat()).status,200);
  assert.equal((await chat()).status,401);
  assert.equal(replies,3);
  assert.equal(peak,1);
  t.diagnostic('24 duplicate requests issued 1 session. 24 concurrent messages plus retries produced 3 replies.');
  now+=601000;
  assert.deepEqual(await usage(),list,'ten-minute expiry cannot reset daily usage');
  assert.equal((await redeem(proof)).status,409,'expired session cannot reopen a slot');
  for(let slot=1;slot<SLOTS-1;slot++){
    const response=await redeem(await prove(make(slot)));
    assert.equal(response.status,200);
    now+=600000;
    assert.equal(gate.consume(response.body.token),false);
  }
  now=midnight+86400000-1000;
  const last=await redeem(await prove(make(SLOTS-1)));
  assert.equal(last.status,200);
  assert.equal(last.body.expires,midnight+86400000);
  assert.equal((await matchUsage(hash,secret,await usage())).slots.size,SLOTS);
  advance=true;
  assert.equal((await redeem(proof)).status,403,'midnight during verification must fail');
  assert.equal(gate.consume(last.body.token),false);
  assert.deepEqual(await usage(),{day:day+1,spent:[]},'midnight clears yesterday even before next redemption');
  assert.equal((await redeem(proof)).status,403);
  assert.equal((await redeem(await prove(make(0,day+1)))).status,200);
});
