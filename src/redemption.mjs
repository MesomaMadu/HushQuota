import {DatabaseSync} from 'node:sqlite';
import {setTimeout as delay} from 'node:timers/promises';
import {createHash, randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {groth16} from 'snarkjs';
import {API_SERVICE, canonical, hasher, SLOTS, tree} from './pass.mjs';
import {reportBucket,reportId,rosterLeaves} from './sponsorship.mjs';
import {call, simulate} from './stellar.mjs';
import {usageKey} from './usage.mjs';
import {mailbox,validateLetter} from './mailbox.mjs';

const digest = value => createHash('sha256').update(value).digest('hex');
// Share only an in-flight read. A completed read must never hide a new purchase.
export function shareSnapshot(load){
  let pending;
  return ()=>pending??=Promise.resolve().then(load).finally(()=>{pending=undefined});
}
// Retry the read-only snapshot at most once, inside the shared request.
// The SDK also wraps failures to read the known deployment account as
// "Account not found". A second failure propagates. Never return an old root.
export function registryReader(load,pause=delay){
  return shareSnapshot(async()=>{
    try{return await load()}
    catch(error){
      const status=error?.response?.status??error?.status;
      const code=error?.cause?.code??error?.code;
      const temporary=[408,429,500,502,503,504].includes(status)||
        ['ECONNRESET','ECONNABORTED','ETIMEDOUT','EAI_AGAIN','ECONNREFUSED','UND_ERR_CONNECT_TIMEOUT',
          'UND_ERR_HEADERS_TIMEOUT','UND_ERR_SOCKET','ERR_NETWORK'].includes(code)||
        /^(Account not found: |fetch failed|network error|request timed out)/i.test(error?.message||'')||
        error?.name==='TimeoutError';
      if(!temporary)throw error;
      await pause(450);
      return load();
    }
  });
}
export function deployedPolicy() {
  const manifest = JSON.parse(readFileSync('docs/testnet.json'));
  const raw = readFileSync('docs/verification_key.json');
  if (digest(raw) !== manifest.vk || manifest.network !== 'Testnet') throw Error('Verification key or network mismatch');
  const snapshot = registryReader(() => simulate(manifest.merchant, call(manifest.contract,'snapshot')));
  return {vk:JSON.parse(raw),snapshot,contract:manifest.contract};
}

// Ordinary sessions need just the public registry proof. Optional reports
// additionally prove membership in a funded subset for the SAME one-use tag.
// The subset root can never authorize an ordinary session on its own.
async function accepts(vk,signals,proof){
  try{return await groth16.verify(vk,signals,proof)}catch{return false}
}
async function verifiedBucket(report,leaves,signals,vk,hash){
  const [,day,slots,service,tag]=signals;
  try{
    const bucket=await reportBucket(report);
    if(report.until<=Number(day)||report.until>Number(day)+30)throw Error();
    const roster=rosterLeaves(report.mask,leaves);
    const {merkle_root}=tree(hash,roster,0);
    if(!await accepts(vk,[merkle_root,day,slots,service,tag],report.proof))throw Error();
    return bucket;
  }catch{throw Error('Invalid group policy or proof')}
}

export function openGate(file, {vk,snapshot,contract,clock=Date.now}=deployedPolicy()) {
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS redemptions (
      tag TEXT PRIMARY KEY NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      expires INTEGER NOT NULL,
      remaining INTEGER NOT NULL CHECK (remaining >= 0)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS sponsor_totals (
      bucket TEXT NOT NULL,
      day INTEGER NOT NULL,
      sessions INTEGER NOT NULL CHECK (sessions>0),
      PRIMARY KEY (bucket,day)
    ) STRICT, WITHOUT ROWID`);
  // Deliberately no join key from the daily aggregate back to redemptions.
  const increment=db.prepare(`INSERT INTO sponsor_totals VALUES (?,?,1)
    ON CONFLICT(bucket,day) DO UPDATE SET sessions=sessions+1`);
  const totals=db.prepare('SELECT day,sessions FROM sponsor_totals WHERE bucket=? AND day<? ORDER BY day DESC');
  let hashPromise;
  const insert=db.prepare('INSERT INTO redemptions VALUES (?,?,?,3) ON CONFLICT(tag) DO NOTHING');
  // A ten-minute session and its daily tag have different lifetimes.
  // Each session is capped at the next UTC midnight, inclusive. An expired
  // session keeps its slot until then. This also works for pre-existing rows.
  const daily=db.prepare('SELECT tag FROM redemptions WHERE expires>? AND expires<=?');
  const purge=db.prepare('DELETE FROM redemptions WHERE expires<=?');
  let cleanedDay;
  const consume=db.prepare('UPDATE redemptions SET remaining=remaining-1 WHERE token_hash=? AND expires>? AND remaining>0');
  let vault;
  const inbox=()=>vault??=mailbox(db,contract,clock);
  async function authorize({proof,publicSignals},report){
    const [root,day,slots,service,tag]=canonical(publicSignals);
    if(day!==String(Math.floor(clock()/86400000))||slots!==String(SLOTS)||service!==String(API_SERVICE))
      throw Error('Wrong day or service policy');
    if(!await accepts(vk,publicSignals,proof))throw Error('Invalid proof');
    const [leaves,roots]=await snapshot();
    if(!roots.includes(BigInt(root)))throw Error('Unknown registry root');
    const bucket=report===undefined?null:
      await verifiedBucket(report,leaves,publicSignals,vk,await (hashPromise??=hasher()));
    const now=clock();
    if(Number(day)!==Math.floor(now/86400000))throw Error('Day changed during verification');
    if(cleanedDay!==day){purge.run(Number(day)*86400000);cleanedDay=day}
    return {now,day,tag,bucket,midnight:(Number(day)+1)*86400000};
  }
  return {
    usage() {
      const day=Math.floor(clock()/86400000);
      const rows=daily.all(day*86400000,(day+1)*86400000);
      return {day,spent:rows.map(row=>digest(usageKey(row.tag))).sort()};
    },
    async completedDays(readKey,{mask,until}){
      const bucket=await reportBucket({id:await reportId(readKey),mask,until});
      // A client-supplied date must never be used as the release clock.
      const today=Math.floor(clock()/86400000);
      return {today,days:totals.all(bucket,today).map(({day,sessions})=>({day,sessions}))};
    },
    readInbox:(policy,key)=>inbox().read(policy,key),
    receipt:id=>inbox().status(id),
    async submit(data){
      const letter=await validateLetter(data,contract);
      const {mask,until}=data.policy;
      // Mandatory second proof for this inbox. Never opt into sponsor reports,
      // create a usable chat token, or allocate a separate service allowance.
      const {now,tag,midnight}=await authorize(data,{mask,until,id:letter.id,proof:data.membership});
      const storage=inbox();
      db.exec('BEGIN IMMEDIATE');
      try{
        const charge=db.prepare('INSERT INTO redemptions VALUES (?,?,?,0) ON CONFLICT(tag) DO NOTHING');
        if(!charge.run(tag,digest(randomBytes(32)),midnight).changes)throw Error('Already redeemed');
        const confirmation=storage.save(letter,now);
        db.exec('COMMIT');
        return confirmation;
      }catch(error){db.exec('ROLLBACK');throw error}
    },
    async redeem(data) {
      const {now,day,tag,bucket,midnight}=await authorize(data,data.report);
      const expires=Math.min(now+600000,midnight);
      const token=randomBytes(32).toString('base64url');
      db.exec('BEGIN IMMEDIATE');
      try{
        if(!insert.run(tag,digest(token),expires).changes)throw Error('Already redeemed');
        if(bucket)increment.run(bucket,Number(day));
        db.exec('COMMIT');
      }catch(error){db.exec('ROLLBACK');throw error}
      return {token,expires};
    },
    consume(token) { return consume.run(digest(token),clock()).changes===1; },
    refund(token) {
      db.prepare('UPDATE redemptions SET remaining=remaining+1 WHERE token_hash=? AND remaining<3').run(digest(token));
    },
    close() { db.close(); }
  };
}
