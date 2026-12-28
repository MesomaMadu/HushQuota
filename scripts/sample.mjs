import {existsSync,readFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {hasher,tree,utcDay,findExpiry} from '../src/pass.mjs';

// A local sample can exercise the real circuit and SQLite code without
// implying that a new user has a Stellar pass. Never give this snapshot to
// the normal chat API. It is only for isolated tests and the demo worker.
export async function localSample(size=1){
  const hash=await hasher();
  const secret=BigInt('0x'+randomBytes(31).toString('hex'));
  const day=utcDay(),expiry=day+30;
  const leaves=[hash(hash(secret),expiry)];
  // Extra, distinct local entries are used only for the sponsor demonstration.
  while(leaves.length<size)leaves.push(hash(hash(BigInt('0x'+randomBytes(31).toString('hex'))),expiry));
  const roots=[BigInt(tree(hash,leaves,0).merkle_root)];
  return {secret,expiry,leaves,roots,day,hash};
}

export const purchaseFile='.local/judge-sample.json';
export function fixtureFile(){
  if(process.env.HUSHQUOTA_TESTNET_SAMPLE)return 'hosted-sample';
  return [purchaseFile,'.local/testnet.json'].find(name=>existsSync(name));
}

export function readFixture(path=fixtureFile()){
  if(!path)return null;
  const data=path==='hosted-sample'?{secret:process.env.HUSHQUOTA_TESTNET_SAMPLE}:JSON.parse(readFileSync(path,'utf8'));
  if(!/^[0-9a-f]{62}$/i.test(data.secret))throw Error('Invalid test fixture');
  return BigInt('0x'+data.secret);
}

export async function testnetSample(policy){
  const secret=readFixture();
  if(secret===null)return null;
  const day=utcDay();
  const [leaves,roots]=await policy.snapshot();
  const hash=await hasher();
  const expiry=findExpiry(hash,leaves,secret,day);
  return expiry?{secret,expiry,leaves,roots,day,hash}:null;
}
