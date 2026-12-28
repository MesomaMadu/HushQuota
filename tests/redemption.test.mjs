import {matchUsage} from '../src/usage.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {hasher,utcDay,witness} from '../src/pass.mjs';
import {prove,vk} from './proof-fixture.mjs';
import {openGate} from '../src/redemption.mjs';

test('policy, registry roots, concurrency, token budget and persistent replay protection',async t=>{
  const hash=await hasher(), day=utcDay();
  const inputs={secret:123456789n,day,expiry:day+1,slot:0,service:1};
  const leaves=[hash(hash(inputs.secret),inputs.expiry)];
  const valid=await prove(witness(hash,leaves,inputs));
  const root=BigInt(valid.publicSignals[0]);
  const dir=mkdtempSync(join(tmpdir(),'veilpass-'));
  const path=join(dir,'test.sqlite');
  let roots=[];
  const open=()=>openGate(path,{vk,snapshot:async()=>[leaves,roots]});
  let gate=open();
  t.after(()=>{gate.close();rmSync(dir,{recursive:true,force:true})});
  await assert.rejects(gate.redeem(valid),/Unknown registry/);
  roots=[root];
  for(const change of [{day:day-1},{service:2}]) {
    const proof=await prove(witness(hash,leaves,{...inputs,...change}));
    await assert.rejects(gate.redeem(proof),/policy/);
  }
  const altered=structuredClone(valid);
  altered.publicSignals[4]='1';
  await assert.rejects(gate.redeem(altered),/Invalid proof/);
  const second=open();
  const results=await Promise.allSettled([gate.redeem(valid),second.redeem(valid)]);
  second.close();
  const ok=results.filter(x=>x.status==='fulfilled');
  assert.equal(ok.length,1);
  assert.match(results.find(x=>x.status==='rejected').reason.message,/Already redeemed/);
  gate.close();
  gate=open();
  assert.deepEqual((await matchUsage(hash,inputs.secret,gate.usage())).slots,new Set([0]));
  await assert.rejects(gate.redeem(valid),/Already redeemed/);
  assert.equal(gate.consume('wrong-token'),false);
  for(let i=0;i<3;i++) assert.equal(gate.consume(ok[0].value.token),true);
  assert.equal(gate.consume(ok[0].value.token),false);
});
