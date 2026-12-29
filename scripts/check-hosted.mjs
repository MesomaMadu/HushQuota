// Check the public site without a wallet, live chat token or new registry entry.
// The POSTs run an isolated sample and a read-only Vault receipt lookup.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

const base='https://hushquota.vercel.app';
const manifest=JSON.parse(readFileSync('docs/testnet.json','utf8'));
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
async function read(path){
  const checks=path==='/api/demo-check';
  const r=await fetch(base+path,{
    redirect:'error',credentials:'omit',signal:AbortSignal.timeout(checks?125000:75000),
    ...checks&&{method:'POST',body:'{}',headers:{origin:base,'Content-Type':'application/json'}}
  });
  assert.equal(r.status,200,path+' returned HTTP '+r.status);
  if(path.startsWith('/api/')){
    assert.match(r.headers.get('cache-control')??'',/no-store/);
    return r.json();
  }
  return Buffer.from(await r.arrayBuffer());
}
const home=(await read('/')).toString(),workspace=(await read('/app')).toString();
assert.match(home,/class="hero"/);
assert.match(home,/id="vault-next"/);
assert.match(workspace,/id="run-checks"/);
assert.match(workspace,/id="hv-example"/);
const vault=await fetch(base+'/api/vault',{method:'POST',redirect:'error',credentials:'omit',
  headers:{origin:base,'Content-Type':'application/json'},signal:AbortSignal.timeout(60000),
  body:JSON.stringify({action:'receipt',receipt:'0'.repeat(64)})});
assert.equal(vault.status,200);
assert.deepEqual(await vault.json(),{delivered:false});
console.log('Vault and receipt lookup available.');
assert.equal(JSON.parse(await read('/receipts')).contract,manifest.contract);
assert.equal(digest(await read('/verification-key.json')),manifest.vk);
for(const file of ['pass.wasm','pass.zkey']){
  const data=await read('/'+file);
  assert.equal(digest(data),digest(readFileSync('public-prover/'+file)),file+' differs from this release');
}
console.log('Landing page, workspace, receipts and proof files match the release.');
const health=await read('/api/health');
assert.equal(health.ready,true);
const snapshot=await read('/api/snapshot');
assert(snapshot.leaves.length>0&&snapshot.roots.length>0);
const usage=await read('/api/usage');
assert.equal(usage.day,Math.floor(Date.now()/86400000));
assert.deepEqual(Object.keys(usage).sort(),['day','spent']);
assert(usage.spent.every(value=>/^[0-9a-f]{64}$/.test(value)));
console.log(health.model,'loaded. Registry and daily usage responded.');
const report=await read('/api/demo-check');
assert.equal(report.contract,manifest.contract);
assert.equal(report.mode,'testnet');
for(const key of ['valid','changed','otherKey','replay','slot','expiry'])assert.equal(report.checks[key],true,key);
assert.equal(report.comparison.spent,2);
assert.equal(report.comparison.copyAccepted,false);
assert.equal(report.sponsorship.withheld,true);
assert.equal(report.sponsorship.reported,1);
console.log('Six checks passed. The copied slot was blocked and the sponsor saw one opt-in after UTC midnight.');
