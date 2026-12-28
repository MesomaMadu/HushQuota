import {matchUsage} from '../src/usage.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createApp} from '../src/server.mjs';
import {hasher,witness,utcDay} from '../src/pass.mjs';
import {openGate} from '../src/redemption.mjs';
import {prove,vk} from './proof-fixture.mjs';

test('loopback server checks origins, scopes access, blocks replay and restores a failed request',async t=>{
  const hash=await hasher(),day=utcDay(),secret=13579n,expiry=day+30;
  const leaves=[hash(hash(secret),expiry)];
  const w=witness(hash,leaves,{secret,expiry,day,slot:1,service:1});
  const p=await prove(w);
  const snapshot=async()=>[leaves,[BigInt(w.merkle_root)]];
  const gate=openGate(':memory:',{vk,snapshot});
  let calls=0;
  const model={ready:false,run:async()=>{
    calls++;
    if(calls===1)throw Error('failed');
    if(calls===2)return 'DIY'.repeat(140);
    if(calls===3)return '   ';
    return 'sample';
  }};
  const app=createApp({gate,model,snapshot}).listen(0,'127.0.0.1');
  await once(app,'listening');
  t.after(()=>{app.close();gate.close()});
  const url='http://127.0.0.1:'+app.address().port;
  const post=(path,data,token,origin=url)=>fetch(url+'/api/'+path,{method:'POST',headers:{
    'content-type':'application/json',origin,...token&&{authorization:'Bearer '+token}
  },body:JSON.stringify(data)});
  for(const path of ['/.local/testnet.json','/.env','/src/server.mjs','/build/initial.zkey'])
    assert.equal((await fetch(url+path)).status,404);
  assert.equal((await post('redeem',p,undefined,'https://different.example')).status,403);
  assert.equal((await post('redeem',p)).status,503);
  model.ready=true;
  assert.equal((await post('redeem',{...p,vk})).status,400);
  const altered=structuredClone(p);altered.publicSignals[4]='10';
  assert.equal((await post('redeem',altered)).status,403);
  const valid=await post('redeem',p);
  assert.equal(valid.status,200);
  const {token}=await valid.json();
  const summary=await (await fetch(url+'/api/usage')).json();
  assert.deepEqual((await matchUsage(hash,secret,summary)).slots,new Set([1]),'handles slots spent out of order');
  assert.equal((await post('redeem',p)).status,409);
  const msg={message:'Hi'};
  assert.equal((await post('chat',msg)).status,401);
  assert.equal((await post('chat',{message:' '.repeat(1700)},token)).status,400);
  for(let i=0;i<3;i++){
    const failed=await post('chat',msg,token);
    assert.equal(failed.status,503);
    const {error}=await failed.json();
    assert.match(error,/credit was restored/);
    assert.doesNotMatch(error,/DIY/);
  }
  for(let n=0;n<3;n++)assert.equal((await post('chat',msg,token)).status,200);
  assert.equal((await post('chat',msg,token)).status,401);
});
