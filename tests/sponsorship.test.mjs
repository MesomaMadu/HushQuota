import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {hasher,witness,FIELD,tree} from '../src/pass.mjs';
import {openGate} from '../src/redemption.mjs';
import {createApp} from '../src/server.mjs';
import {groupCode,newReportKey,parseGroup,parseRequest,registration,reportId,
  requestCode,rosterLeaves,rosterMask} from '../src/sponsorship.mjs';
import {prove,vk} from './proof-fixture.mjs';

test('funding codes carry only a canonical commitment, with deployment and typo checks',async()=>{
  const hash=await hasher(),secret='8998737886333432323',commitment=hash(secret);
  const code=await requestCode(commitment,'contract');
  assert.match(code,/^HQR1-[a-f0-9]{64}-[a-f0-9]{12}$/);
  assert.equal(code.includes(secret),false);
  assert.equal(await parseRequest(' \n'+code+' ','contract'),String(commitment));
  for(const bad of [code+'0',code.slice(0,-1)+(code.endsWith('0')?'1':'0'),'','{"ciphertext":"XYZ"}',secret])
    await assert.rejects(parseRequest(bad,'contract'),/HQR1/);
  await assert.rejects(parseRequest(code,'other'),/HQR1/);
  for(const c of [0n,-1n,FIELD])await assert.rejects(requestCode(c,'contract'),/Invalid/);
  const leaves=[0n,hash(commitment,81)];
  assert.deepEqual(registration(hash,leaves,commitment,51),{index:1,expiry:81});
  assert.deepEqual(registration(hash,leaves,commitment,80),{index:1,expiry:81});
  assert.equal(registration(hash,leaves,commitment,81),null);
  assert.equal(registration(hash,leaves,hash(12),60),null);
});

test('group codes exclude the read key and require three different funded positions',async()=>{
  const leaves=Array.from({length:256},(_,i)=>String(i+1));
  const key=newReportKey(),group={id:await reportId(key),mask:rosterMask([255,1,0]),until:24001};
  const code=await groupCode(group,'contract');
  assert(!code.includes(key));
  assert.deepEqual(await parseGroup(code,'contract'),group);
  await assert.rejects(parseGroup(code,'other'),/HQG1/);
  await assert.rejects(parseGroup(code+'0','contract'),/HQG1/);
  assert.deepEqual(rosterLeaves(group.mask,leaves),['1','2','256']);
  for(const indices of [[0],[1,0],[1,1,0],[0,1,-1],[0,1,256],[0,1,2.2]])
    assert.throws(()=>rosterMask(indices));
  assert.throws(()=>rosterLeaves('0'.repeat(63)+'3',leaves));
  assert.throws(()=>rosterLeaves(group.mask,leaves.slice(0,-1)));
  assert.throws(()=>rosterLeaves(rosterMask([0,1,2]),[1n,1n,2n]));
  assert.throws(()=>rosterLeaves(rosterMask([0,1,2]),[1n,0n,2n]));
});

async function fixture(){
  const hash=await hasher(),day=20001,expiry=day+30,secret=377n;
  const leaves=[7n,secret,94n,96n,103n].map(x=>hash(hash(x),expiry));
  const root=BigInt(tree(hash,leaves,0).merkle_root);
  const snapshot=async()=>[leaves,[root]];
  const key=newReportKey();
  const group={id:await reportId(key),mask:rosterMask([1,2,3]),until:expiry};
  const roster=rosterLeaves(group.mask,leaves);
  const make=(set,slot,person=secret)=>prove(witness(hash,set,{secret:person,day,expiry,slot,service:1}));
  const access=await make(leaves,0);
  const membership=await make(roster,0);
  assert.equal(access.publicSignals[4],membership.publicSignals[4]);
  assert.notEqual(access.publicSignals[0],membership.publicSignals[0]);
  const sponsored={...access,report:{...group,proof:membership.proof}};
  return {day,key,group,roster,leaves,snapshot,make,access,membership,sponsored};
}

test('reported slots use the pinned key, match one payment group, and stay hidden until UTC midnight',async t=>{
  const {day,key,group,roster,leaves,snapshot,make,access,membership,sponsored}=await fixture();
  let now=(day+1)*86400000-1000;
  const dir=mkdtempSync(join(tmpdir(),'hushquota-groups-')),file=join(dir,'isolated.sqlite');
  const open=()=>openGate(file,{snapshot,vk,clock:()=>now});
  let gate=open();
  t.after(()=>{gate.close();rmSync(dir,{recursive:true,force:true})});
  const withReport=change=>({...access,report:{...sponsored.report,...change}});
  await assert.rejects(gate.redeem(membership),/Unknown registry/);
  for(const change of [
    {mask:rosterMask([0,2,3])},{mask:rosterMask([1,2,6])},{until:day},
    {mask:'0'.repeat(63)+'6'},{id:null},{proof:access.proof},
    {proof:(await make(roster,1)).proof},{proof:(await make(roster,0,94n)).proof}
  ])await assert.rejects(gate.redeem(withReport(change)),/group policy/);
  assert.deepEqual(gate.usage(),{day,spent:[]});
  const second=open();
  const results=await Promise.allSettled([gate.redeem(sponsored),second.redeem(sponsored)]);
  second.close();
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(results.find(r=>r.status==='rejected').reason.message,'Already redeemed');
  await assert.rejects(gate.redeem(access),/Already redeemed/);
  await gate.redeem(await make(leaves,2)); // Opted out.
  const next=await make(leaves,1,94n);
  await gate.redeem({...next,report:{...group,proof:(await make(roster,1,94n)).proof}});
  assert.equal(gate.usage().spent.length,3);
  assert.deepEqual(await gate.completedDays(key,group),{today:day,days:[]});
  gate.close();gate=open();
  now=(day+1)*86400000;
  assert.deepEqual(await gate.completedDays(key,group),{today:day+1,days:[{day,sessions:2}]});
  assert.deepEqual((await gate.completedDays(group.id,group)).days,[]);
  assert.deepEqual((await gate.completedDays(key,{...group,mask:rosterMask([0,1,2])})).days,[]);
  assert.deepEqual((await gate.completedDays(key,{...group,until:group.until-1})).days,[]);
  assert.deepEqual(gate.usage().spent,[]);
  const inspection=new DatabaseSync(file,{readOnly:true});
  assert.deepEqual(inspection.prepare('PRAGMA table_info(sponsor_totals)').all().map(x=>x.name),['bucket','day','sessions']);
  assert.deepEqual(inspection.prepare('PRAGMA table_info(redemptions)').all().map(x=>x.name),['tag','token_hash','expires','remaining']);
  inspection.close();
});

test('a failed counter write rolls back the spend and a later ordinary session cannot be recounted',async t=>{
  const {day,key,group,snapshot,access,sponsored}=await fixture();
  let now=day*86400000;
  const dir=mkdtempSync(join(tmpdir(),'hushquota-rollback-')),file=join(dir,'test.sqlite');
  const gate=openGate(file,{snapshot,vk,clock:()=>now});
  const storage=new DatabaseSync(file);
  t.after(()=>{storage.close();gate.close();rmSync(dir,{recursive:true,force:true})});
  storage.exec("CREATE TRIGGER stop_counter BEFORE INSERT ON sponsor_totals BEGIN SELECT RAISE(ABORT,'test counter unavailable'); END");
  await assert.rejects(gate.redeem(sponsored),/test counter unavailable/);
  assert.deepEqual(gate.usage().spent,[]);
  storage.exec('DROP TRIGGER stop_counter');
  const result=await gate.redeem(access);
  assert(gate.consume(result.token));
  await assert.rejects(gate.redeem(sponsored),/Already redeemed/);
  assert.equal(gate.usage().spent.length,1);
  now+=86400000;
  assert.deepEqual(await gate.completedDays(key,group),{today:day+1,days:[]});
});

test('sponsor HTTP surface rejects extra data and cannot use a client clock to release totals',async t=>{
  const {key,group,day,snapshot,sponsored}=await fixture();
  let now=day*86400000;
  const gate=openGate(':memory:',{snapshot,vk,clock:()=>now});
  const app=createApp({gate,snapshot,model:{ready:true}}).listen(0,'127.0.0.1');
  await once(app,'listening');
  t.after(()=>{app.closeAllConnections();app.close();gate.close()});
  const url='http://127.0.0.1:'+app.address().port;
  const post=(path,body,token)=>fetch(url+'/api/'+path,{method:'POST',headers:{
    'content-type':'application/json',origin:url,...token&&{authorization:'Bearer '+token}
  },body:JSON.stringify(body)});
  const {mask,until}=group;
  const totals=(token,change={})=>post('sponsor/totals',{mask,until,...change},token);
  assert.equal((await totals()).status,401);
  assert.equal((await totals(key,{today:day+2})).status,400);
  assert.equal((await post('redeem',{...sponsored,report:{...sponsored.report,name:'example'}})).status,400);
  assert.equal((await post('redeem',{...sponsored,report:{...sponsored.report,proof:null}})).status,400);
  assert.equal((await post('redeem',{...sponsored,report:{...sponsored.report,mask:'0'.repeat(64)}})).status,403);
  assert.equal((await post('redeem',sponsored)).status,200);
  assert.equal((await post('redeem',sponsored)).status,409);
  assert.deepEqual(await (await totals(key)).json(),{today:day,days:[]});
  now+=86400000;
  assert.deepEqual(await (await totals(group.id)).json(),{today:day+1,days:[]});
  assert.deepEqual(await (await totals(key)).json(),{today:day+1,days:[{day,sessions:1}]});
});
