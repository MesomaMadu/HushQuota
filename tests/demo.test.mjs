import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createDemoCheck} from '../src/demo.mjs';
import {createApp} from '../src/server.mjs';

const report={
  contract:'C'+'A'.repeat(55),day:20814,checkedAt:'2026-12-27T08:56:51.939Z',
  mode:'testnet',protocol:30,leaves:4,roots:4,proofMs:1352,
  sponsorship:{size:3,opened:2,withheld:true,reported:1},
  comparison:{sameRoot:true,differentTag:true,sameTagAfterCopy:true,freshProof:true,secondAccepted:true,copyAccepted:false,spent:2},
  checks:{valid:true,changed:true,otherKey:true,replay:true,slot:true,expiry:true}
};
test('concurrent demo runs are shared, expire quickly and never forward private fields',async()=>{
  let runs=0,now=Date.parse(report.checkedAt);
  const check=createDemoCheck(async()=>{
    runs++;
    return {...report,secret:'private',token:'private',sponsorship:{...report.sponsorship,key:'private'},checks:{...report.checks,debug:'private'},comparison:{...report.comparison,rawTag:'private'}};
  },()=>now);
  const responses=await Promise.all(Array.from({length:10},()=>check()));
  assert.equal(runs,1);
  for(const r of responses)assert.deepEqual(r,{...report,cached:false});
  assert.equal((await check()).cached,true);
  now+=16000;
  assert.equal((await check()).cached,false);
  assert.equal(runs,2);
});
test('an unavailable demo cannot masquerade as a successful test or leak an internal error',async()=>{
  const check=createDemoCheck(async()=>{throw Error('sensitive details')});
  const result=await check();
  assert.match(result.error,/unavailable/);
  assert.doesNotMatch(result.error,/sensitive/);
  assert.equal(result.checks,undefined);
  const partial=createDemoCheck(async()=>({...report,checks:{...report.checks,otherKey:null,valid:false}}));
  const current=await partial();
  assert.equal(current.checks.otherKey,null);
  assert.equal(current.checks.valid,false);
});
test('a copied slot being accepted cannot be displayed as a passing replay check',async()=>{
  const inconsistent=createDemoCheck(async()=>({...report,comparison:{...report.comparison,copyAccepted:true,spent:3}}));
  assert.equal((await inconsistent()).checks.replay,false);
  const broken=createDemoCheck(async()=>({...report,comparison:{spent:2}}));
  assert.match((await broken()).error,/unavailable/);
});
test('demo API accepts only an empty body from this origin and never calls the real gate',async t=>{
  let runs=0;
  const app=createApp({demoCheck:async()=>{runs++;return report}}).listen(0,'127.0.0.1');
  await once(app,'listening');
  t.after(()=>new Promise((resolve,reject)=>app.close(error=>error?reject(error):resolve())));
  const base='http://127.0.0.1:'+app.address().port;
  const send=(input,origin=base)=>fetch(base+'/api/demo-check',{method:'POST',headers:{
    'Content-Type':'application/json',origin},body:JSON.stringify(input)});
  const expectStatus=async(promise,status)=>{
    const response=await promise;
    assert.equal(response.status,status);
    await response.json();
  };
  await expectStatus(fetch(base+'/api/demo-check'),404);
  await expectStatus(send({proof:'anything'}),400);
  await expectStatus(send([]),400);
  await expectStatus(send({},'https://elsewhere.invalid'),403);
  assert.equal(runs,0);
  const response=await send({});
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),report);
  assert.equal(runs,1);
});
