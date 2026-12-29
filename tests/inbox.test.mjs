import {before,test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {vk,prove} from './proof-fixture.mjs';
import {openGate} from '../src/redemption.mjs';
import {hostedGate} from '../src/hosted-gate.mjs';
import {API_SERVICE,hasher,tree,witness} from '../src/pass.mjs';
import {rosterMask,rosterLeaves} from '../src/sponsorship.mjs';
import {matchUsage,usageKey} from '../src/usage.mjs';
import {address,verifyInvitation,receiptId} from '../src/inbox.mjs';
import {mailbox} from '../src/mailbox.mjs';
import {createInbox,restoreInbox,sealLetter,openLetter} from '../web/sealed.js';
import {unlock,redact} from '../web/vault.js';

const contract='C'+'A'.repeat(55),day=20800,expiry=day+30,secret=774n;
const password='fictional test password',text='Sample feedback for unit tests.';
const group={mask:rosterMask([0,1,2]),until:expiry};
let inbox,raw,enc,ct,receipt,hash,leaves,policy,main,subset,letter;
const proofFor=(list,slot=0)=>prove(witness(hash,list,{secret,expiry,slot,day,service:API_SERVICE}));
before(async()=>{
  ({inbox,raw}=await createInbox(group,password,contract));
  ({enc,ct,receipt}=await sealLetter(inbox,text));
  hash=await hasher();
  leaves=[secret,5n,6n,7n].map(s=>hash(hash(s),expiry));
  const roots=[BigInt(tree(hash,leaves,0).merkle_root)];
  policy={contract,vk,snapshot:async()=>[leaves,roots],clock:()=>day*86400000+123};
  main=await proofFor(leaves);
  subset=rosterLeaves(group.mask,leaves);
  const member=await proofFor(subset);
  letter={action:'send',id:inbox.id,policy:inbox.policy,enc,ct,...main,membership:member.proof};
});
const flip=s=>s.slice(0,-1)+(s.endsWith('0')?'1':'0');

test('pinned invitation, separate backup, ciphertext padding, key and context authentication',async()=>{
  const {code,fingerprint}=inbox;
  assert.equal((await verifyInvitation(code,fingerprint,contract)).id,inbox.id);
  assert.equal(redact(code),'[HushQuota code]');
  assert(!code.includes(inbox.readKey)&&!raw.includes(inbox.readKey));
  await assert.rejects(verifyInvitation(code,flip(fingerprint),contract),/mismatch/);
  await assert.rejects(verifyInvitation(code,fingerprint,'different deployment'),/mismatch/);
  await assert.rejects(restoreInbox(raw,'wrong password',contract));
  await assert.rejects(unlock(raw,password,contract));
  const restored=await restoreInbox(raw,password,contract);
  assert.equal(await openLetter(restored,{enc,ct,receipt}),text);
  const alternate=(await createInbox(group,password,contract)).inbox;
  await assert.rejects(openLetter({...inbox,keys:alternate.keys},{enc,ct,receipt}));
  const other=await address({...inbox.policy,until:expiry-1},contract);
  await assert.rejects(openLetter({...inbox,id:other.id},{enc,ct,receipt:await receiptId(other.id,enc,ct)}));
  const modified=flip(ct);
  await assert.rejects(openLetter(inbox,{enc,ct:modified,receipt:await receiptId(inbox.id,enc,modified)}));
  await assert.rejects(sealLetter(inbox,'ü'.repeat(512)));
  assert.equal((await sealLetter(inbox,'x')).ct.length,ct.length);
  assert.notEqual((await sealLetter(inbox,text)).ct,ct);
});

test('only the recipient’s group, day, service and shared slot are accepted',async t=>{
  let now=policy.clock();
  const gate=openGate(':memory:',{...policy,clock:()=>now});
  t.after(()=>gate.close());
  const outsider=await address({...inbox.policy,mask:rosterMask([1,2,3])},contract);
  await assert.rejects(gate.submit({...letter,policy:outsider.policy}),/mismatch/);
  await assert.rejects(gate.submit({...letter,policy:outsider.policy,id:outsider.id}),/group/);
  await assert.rejects(gate.submit({...letter,membership:(await proofFor(subset,1)).proof}),/group/);
  const closed=await address({...inbox.policy,until:day},contract);
  await assert.rejects(gate.submit({...letter,id:closed.id,policy:closed.policy}),/group/);
  await assert.rejects(gate.submit({...letter,ct:ct.slice(2)}),/Invalid/);
  await assert.rejects(gate.submit({...letter,message:text}),/Invalid/);
  assert.deepEqual(gate.usage().spent,[]);
  const result=await gate.submit(letter);
  assert.deepEqual(result,{receipt,expires:now+86400000});
  await assert.rejects(gate.redeem(main),/Already redeemed/);
  await assert.rejects(gate.submit({...letter,...await proofFor(leaves)}),/Already redeemed/);
  const otherSlot=await proofFor(leaves,1);
  await assert.rejects(gate.submit({...letter,...otherSlot,membership:(await proofFor(subset,1)).proof}),/already delivered/);
  assert.deepEqual((await matchUsage(hash,secret,gate.usage())).slots,new Set([0]));
  assert(gate.receipt(receipt).delivered);
  await assert.rejects(gate.readInbox(inbox.policy,flip(inbox.readKey)),/denied/);
  assert.deepEqual(await gate.readInbox(outsider.policy,inbox.readKey),{letters:[]});
  const saved=await gate.readInbox(inbox.policy,inbox.readKey);
  assert.deepEqual(saved.letters.map(row=>({...row})),[{enc,ct,receipt}]);
  now+=86400000;
  assert.deepEqual((await gate.completedDays(inbox.readKey,group)).days,[]);
  assert(!gate.receipt(receipt).delivered);
  assert.deepEqual(await gate.readInbox(inbox.policy,inbox.readKey),{letters:[]});
  await assert.rejects(gate.submit(letter),/Wrong day/);
});

function store(){
  let image;
  return {
    async initialize(bytes){image={bytes,etag:1}},
    async read(){return image},
    async commit(bytes,etag){
      if(etag!==image.etag)return false;
      image={bytes,etag:etag+1};return true;
    }
  };
}
test('concurrent Vault and chat redemptions compete for exactly one slot across hosted instances',async()=>{
  for(const chat of [false,true]){
    const db=store(),a=hostedGate(policy,db),b=hostedGate(policy,db);
    await a.usage();
    const results=await Promise.allSettled([a.submit(letter),chat?b.redeem(main):b.submit(letter)]);
    assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
    assert.match(results.find(x=>x.status==='rejected').reason.message,/Already redeemed/);
    assert.equal((await a.usage()).spent.length,1);
    const delivered=results.some(x=>x.value?.receipt===receipt);
    assert.equal((await b.receipt(receipt)).delivered,delivered);
    const rows=(await b.readInbox(inbox.policy,inbox.readKey)).letters;
    assert.equal(rows.length,Number(delivered));
    const image=(await db.read()).bytes;
    for(const value of [text,inbox.readKey,password,raw])assert(!image.includes(value));
  }
});

test('imported usage, storage failures and ambiguous writes never debit a second slot',async()=>{
  const db=store();
  const spent=new Set([createHash('sha256').update(usageKey(main.publicSignals[4])).digest('hex')]);
  await assert.rejects(hostedGate(policy,db,{day,spent}).submit(letter),/Already redeemed/);
  const gate=hostedGate(policy,db);
  let writes=0;
  const fail=hostedGate(policy,{...db,async commit(){writes++;throw Error('offline')}});
  await assert.rejects(fail.submit(letter),/offline/);
  assert.equal(writes,1);
  assert.equal((await gate.receipt(receipt)).delivered,false);
  assert.deepEqual((await gate.usage()).spent,[]);
  const lost=hostedGate(policy,{...db,async commit(...args){writes++;await db.commit(...args);throw Error('lost response')}});
  await assert.rejects(lost.submit(letter),/lost response/);
  assert.equal(writes,2);
  assert.equal((await gate.receipt(receipt)).delivered,true);
  assert.equal((await gate.usage()).spent.length,1);
});

test('inbox limits reserve space for chat and release expired ciphertext',t=>{
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  const mail=mailbox(db,contract,policy.clock);
  function save(i,j,time=0){
    mail.save({id:String(i),receipt:i+'-'+j,enc,ct},time);
  }
  for(let i=0;i<4;i++){
    for(let j=0;j<32;j++)save(i,j);
    assert.throws(()=>save(i,32),/storage is full/);
  }
  assert.throws(()=>save(4,0),/storage is full/);
  save(4,0,86400000);
  assert.equal(db.prepare('SELECT count(*) AS n FROM vault_letters').get().n,1);
});
