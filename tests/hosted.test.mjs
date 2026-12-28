import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer,request} from 'node:http';
import {createHash} from 'node:crypto';
import {hostedGate,carryover,privateStore} from '../src/hosted-gate.mjs';
import {deploymentHosts} from '../src/hosted.mjs';
import {createHandler} from '../src/handler.mjs';
import {hasher,witness} from '../src/pass.mjs';
import {usageKey} from '../src/usage.mjs';
import {prove,vk} from './proof-fixture.mjs';

function versionedStore(){
  let bytes,version=0;
  return {
    conflicts:0,
    async initialize(value){
      if(bytes)throw Error('Already initialized');
      bytes=Buffer.from(value);version++;
    },
    async read(){return bytes?{bytes:Buffer.from(bytes),etag:String(version)}:null},
    async commit(value,etag){
      assert(etag);
      if(etag!==String(version)){this.conflicts++;return false}
      bytes=Buffer.from(value);version++;
      return true;
    }
  };
}
test('Blob writes use the matching metadata version and reject stale downloads',async()=>{
  const bytes=Buffer.from('SQLite format 3\0test');
  let etag='v1';
  const writes=[];
  const store=privateStore('test.sqlite',{
    async get(path,options){
      assert.equal(options.access,'private');
      assert.equal(options.useCache,false);
      return {statusCode:200,blob:{etag:'"v1"',size:bytes.length},stream:bytes};
    },
    async head(){return {etag}},
    async put(path,value,options){
      assert.equal(options.access,'private');
      assert.equal(options.allowOverwrite,true);
      assert.equal(options.addRandomSuffix,false);
      writes.push(options.ifMatch);
    }
  });
  const snapshot=await store.read();
  assert(await store.commit(snapshot.bytes,snapshot.etag));
  assert.deepEqual(writes,['v1']);
  etag='newer-version';
  assert.equal(await store.commit(snapshot.bytes,snapshot.etag),false);
  assert.deepEqual(writes,['v1']);
  etag='';
  await assert.rejects(store.commit(snapshot.bytes,snapshot.etag),/Missing quota version/);
});

async function fixture(){
  const hash=await hasher(),day=20820,secret=92331n,expiry=day+30;
  let now=day*86400000+100;
  const leaves=[hash(hash(secret),expiry)];
  const w=witness(hash,leaves,{secret,expiry,day,slot:2,service:1});
  const proof=await prove(w);
  const policy={vk,clock:()=>now,snapshot:async()=>[leaves,[BigInt(w.merkle_root)]]};
  const mark=createHash('sha256').update(usageKey(proof.publicSignals[4])).digest('hex');
  return {proof,day,mark,policy,advance:ms=>now+=ms};
}

test('separate instances race on identical proofs and simultaneous reply debits',async()=>{
  const store=versionedStore();
  const {policy,proof,advance,mark}=await fixture();
  const a=hostedGate(policy,store),b=hostedGate(policy,store);
  assert.deepEqual(await Promise.all([a.usage(),b.usage()]).then(r=>r.map(s=>s.spent)),[[],[]]);
  const results=await Promise.allSettled([a.redeem(proof),b.redeem(proof)]);
  const success=results.filter(r=>r.status==='fulfilled');
  assert.equal(success.length,1);
  assert.match(results.find(r=>r.status==='rejected').reason.message,/Already redeemed/);
  assert.deepEqual((await b.usage()).spent,[mark]);
  const {token}=success[0].value;
  const debits=await Promise.all([a.consume(token),b.consume(token),a.consume(token),b.consume(token)]);
  assert.equal(debits.filter(Boolean).length,3);
  assert(store.conflicts>0);
  assert(!await b.consume(token));
  await a.refund(token);
  assert(await hostedGate(policy,store).consume(token));
  assert(!await a.consume(token));
  advance(610000);
  assert.deepEqual((await b.usage()).spent,[mark]);
  await assert.rejects(b.redeem(proof),/Already redeemed/);
  advance(86400000);
  assert.deepEqual((await a.usage()).spent,[]);
});

test('cutover imports only today’s markers, and unavailable storage never grants access',async()=>{
  const {policy,proof,day,mark,advance}=await fixture();
  const store=versionedStore();
  const migrated=hostedGate(policy,store,carryover(JSON.stringify({day,spent:[mark]})));
  assert.deepEqual((await migrated.usage()).spent,[mark]);
  await assert.rejects(migrated.redeem(proof),/Already redeemed/);
  assert.throws(()=>carryover('{"spent":["bogus"]}'),/Invalid/);
  let writes=0;
  const events=[];
  const broken=hostedGate(policy,{...store,commit:async()=>{writes++;throw Error('Offline')}},null,
    (...event)=>events.push(event));
  await assert.rejects(broken.redeem(proof),{message:'Offline',quotaStage:'commit'});
  assert.deepEqual(events,[['redeem','commit','Unavailable']]);
  assert.equal(writes,1);
  assert.deepEqual((await broken.usage()).spent,[]);
  advance(86400000);
  assert.deepEqual((await migrated.usage()).spent,[]);
});

test('hosted handler enforces exact host and HTTPS origin and cannot serve private paths',async t=>{
  const hosted={route:'usage',hosts:deploymentHosts({VERCEL_ENV:'production',VERCEL_URL:'build-x.vercel.app'})};
  const app=createServer(createHandler({hosted,gate:{usage:async()=>({day:20820,spent:[]})}})).listen(0,'127.0.0.1');
  await once(app,'listening');t.after(()=>app.close());
  const read=(host,origin)=>new Promise((resolve,reject)=>{
    const r=request({hostname:'127.0.0.1',port:app.address().port,path:'/.local/testnet.json?route=chat',
      headers:{host,origin}},res=>{
      let raw='';res.on('data',c=>raw+=c);res.on('end',()=>resolve([res.statusCode,JSON.parse(raw)]));
    });r.on('error',reject);r.end();
  });
  const live='hushquota.vercel.app';
  assert.deepEqual(await read(live,'https://'+live),[200,{day:20820,spent:[]}]);
  assert.equal((await read(live,'http://'+live))[0],403);
  assert.equal((await read(live,'https://other.vercel.app'))[0],403);
  assert.equal((await read('another.vercel.app','https://another.vercel.app'))[0],403);
  assert.equal((await read('build-x.vercel.app','https://build-x.vercel.app'))[0],200);
  assert.deepEqual(deploymentHosts({VERCEL_ENV:'preview',VERCEL_URL:'p.vercel.app',
    VERCEL_PROJECT_PRODUCTION_URL:live}),['p.vercel.app']);
});
