import {test} from 'node:test';
import assert from 'node:assert/strict';
import {hasher,FIELD} from '../src/pass.mjs';
import {parseBook,eligibleReceipts,checkFunding,confirmed,createGroup,reconcile} from '../web/sponsor-book.js';
import {requestCode,groupCode,rosterMask,newReportKey} from '../src/sponsorship.mjs';
import {PrivateDraft} from '../web/private-draft.js';
import {sealRecords,unlockRecords,seal,unlock} from '../web/vault.js';

const day=20312;
function make(){
  const receipts=[0,1,2].map(i=>({
    tx:String(i+1).repeat(64),commitment:String(i+11),maxTime:day*86400+120,index:i,expiry:day+30-i
  }));
  return {version:1,contract:'here',receipts,groups:[]};
}
test('sponsor records reject duplicate receipts, invalid positions, malformed commitments and overlapping groups',()=>{
  const book=make();
  const encode=b=>JSON.stringify(b);
  const read=b=>parseBook(encode(b),'here');
  assert.deepEqual(read(book),book);
  assert.throws(()=>parseBook(encode(book),'another contract'));
  for(const change of [{tx:'../here'},{commitment:'002'},{commitment:String(FIELD)},{maxTime:null},{index:-1},{index:256},{expiry:null},{index:0}]){
    const other=make();
    Object.assign(other.receipts[1],change);
    assert.throws(()=>read(other));
  }
  book.receipts.push(book.receipts[2]);
  assert.throws(()=>read(book));
  book.receipts.pop();
  book.groups=[{key:newReportKey(),indices:[0,1,2],until:day+28}];
  assert.deepEqual(read(book),book);
  book.groups.push({...book.groups[0],key:newReportKey()});
  assert.throws(()=>read(book));
});

test('active registry, capacity and pending checks run before sponsor submission',async()=>{
  const hash=await hasher(),book=make();
  const leaves=book.receipts.map(r=>hash(r.commitment,r.expiry));
  assert.throws(()=>checkFunding(book,hash,leaves,'11',day),/funded/);
  assert.throws(()=>checkFunding(parseBook(null,'here'),hash,leaves,'11',day),/active/);
  assert.throws(()=>checkFunding(book,hash,Array(256).fill(0n),'15',day),/full/);
  assert.doesNotThrow(()=>checkFunding(book,hash,leaves,'15',day));
  book.receipts[0].index=book.receipts[0].expiry=null;
  assert.throws(()=>checkFunding(book,hash,[],'11',day),/pending/);
  const pending=book.receipts[0];
  assert.throws(()=>reconcile(pending,{status:'NOT_FOUND',latest:pending.maxTime},hash,[],day),/waiting/);
  assert.throws(()=>reconcile(pending,{status:'NOT_FOUND',latest:pending.maxTime+1},hash,leaves,day),/exists/);
  assert.equal(reconcile(pending,{status:'NOT_FOUND',latest:pending.maxTime+1},hash,[],day),null);
  assert.equal(reconcile(pending,{status:'FAILED'},hash,[],day),null);
  assert.throws(()=>confirmed(pending,[256,day+30,0n]),/Unexpected/);
  const status={status:'SUCCESS',value:[0,day+30,0n]};
  assert.throws(()=>reconcile(pending,status,hash,[],day),/catch up/);
  assert.deepEqual(reconcile(pending,status,hash,leaves,day),make().receipts[0]);
});

test('the sponsor desk groups only distinct active purchases and closes at the first expiry',async()=>{
  const hash=await hasher(),book=make(),leaves=book.receipts.map(r=>hash(r.commitment,r.expiry));
  assert.equal(eligibleReceipts(book,day+28).length,2);
  assert.throws(()=>createGroup(book,hash,leaves,day+28));
  assert.throws(()=>createGroup(book,hash,[...leaves].reverse(),day));
  const group=createGroup(book,hash,leaves,day);
  assert.equal(group.until,day+28);
  book.groups.push(group);
  assert.equal(eligibleReceipts(book,day).length,0);
  assert.throws(()=>createGroup(book,hash,leaves,day));
});

test('sponsor export authenticates its purpose and deployment separately from a pass',async()=>{
  const password='sample phrase for testing';
  const records=JSON.stringify(make());
  const raw=await sealRecords(records,password,'here');
  const pass=await seal('1003',password,'here');
  assert(!raw.includes('receipts'));
  assert.equal(await unlockRecords(raw,password,'here'),records);
  await assert.rejects(unlockRecords(raw,password,'there'));
  await assert.rejects(unlockRecords(raw,'wrong','here'));
  await assert.rejects(unlock(raw,password,'here'));
  await assert.rejects(unlockRecords(pass,password,'here'));
  await assert.rejects(unlockRecords(JSON.stringify({...JSON.parse(pass),purpose:'sponsor-records'}),password,'here'));
  await assert.rejects(unlockRecords('x'.repeat(196609),password,'here'));
});

test('Privacy Guard stops accidental backup pastes and removes request and reporting codes from prompts and context',async()=>{
  const draft=new PrivateDraft();
  const code=await requestCode(12n,'here');
  const group=await groupCode({id:newReportKey(),mask:rosterMask([4,1,2]),until:day+2},'here');
  const content=draft.prepare('Group '+group+' for '+code,[{question:group,reply:code}],true);
  assert.equal(content.message,'Group [HushQuota code] for [HushQuota code]');
  assert.deepEqual(content.context,[{question:'[HushQuota code]',reply:'[HushQuota code]'}]);
  assert.throws(()=>draft.prepare('{"contract":"here","ciphertext":"..."}',[],true),/backup/);
});
