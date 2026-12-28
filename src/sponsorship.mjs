import {DEPTH,FIELD,utcDay} from './pass.mjs';

export const CAPACITY=2**DEPTH;
export const MIN_GROUP=3;
const encoder=new TextEncoder();
const hex=bytes=>Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');
export const validKey=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
export const newReportKey=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
export async function sha256(value){
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(value))));
}

// Bound to this Testnet deployment. A checksum catches transcription mistakes,
// it does not authenticate the person who delivered a request.
async function encode(prefix,payload,contract){
  const body=prefix+'-'+payload;
  return body+'-'+(await sha256('HushQuota/Testnet/'+contract+'/'+body)).slice(0,12);
}
export async function requestCode(commitment,contract){
  const value=BigInt(commitment);
  if(value<=0n||value>=FIELD)throw Error('Invalid pass commitment.');
  return encode('HQR1',value.toString(16).padStart(64,'0'),contract);
}
export async function parseRequest(input,contract){
  const code=input.trim();
  const payload=/^HQR1-([0-9a-f]{64})-[0-9a-f]{12}$/.exec(code)?.[1];
  const value=payload?BigInt('0x'+payload):0n;
  if(value<=0n||value>=FIELD||await requestCode(value,contract)!==code)
    throw Error('Paste a complete HQR1 request for this deployment. Never paste a backup or password.');
  return String(value);
}

export function registration(hash,leaves,commitment,day=utcDay()){
  const positions=new Map(leaves.map((x,i)=>[String(x),i]));
  for(let expiry=day+30;expiry>day;expiry--){
    const index=positions.get(String(hash(commitment,expiry)));
    if(index!==undefined)return {index,expiry};
  }
  return null;
}

// A fixed roster is encoded in 256 bits. The same public positions, in
// registry order, produce the same second Merkle tree in both environments.
export function rosterMask(indices){
  const unique=new Set(indices);
  if(unique.size!==indices.length||indices.length<MIN_GROUP||
    indices.some(i=>!Number.isInteger(i)||i<0||i>=CAPACITY))throw Error('Select at least three different funded passes.');
  return indices.reduce((v,i)=>v|(1n<<BigInt(i)),0n).toString(16).padStart(64,'0');
}
export function rosterLeaves(mask,leaves){
  if(!validKey(mask)||!Array.isArray(leaves)||leaves.length>CAPACITY)throw Error('Invalid group policy.');
  const bits=BigInt('0x'+mask);
  if((bits>>BigInt(leaves.length))!==0n)throw Error('Group references an unregistered pass.');
  const roster=leaves.filter((_,i)=>(bits&(1n<<BigInt(i)))!==0n);
  const unique=new Set(roster.map(String));
  if(unique.size<MIN_GROUP||unique.size!==roster.length||unique.has('0'))throw Error('At least three distinct funded passes are required.');
  return roster;
}

// Only the sponsor holds the read key. Knowing the shared group ID or the
// public roster does not enable requesting the completed-day totals.
export async function reportId(readKey){
  if(!validKey(readKey))throw Error('Invalid report key.');
  return sha256('HushQuota/group/v1/'+readKey);
}
export async function reportBucket({id,mask,until}){
  if(!validKey(id)||!validKey(mask)||!Number.isSafeInteger(until)||until<=0||until>0xffffffff)
    throw Error('Invalid group policy.');
  return sha256('HushQuota/totals/v1/'+id+'/'+mask+'/'+until);
}
export async function groupCode(group,contract){
  await reportBucket(group);
  return encode('HQG1',group.id+'-'+group.mask+'-'+group.until,contract);
}
export async function parseGroup(input,contract){
  const code=input.trim();
  const match=/^HQG1-([0-9a-f]{64})-([0-9a-f]{64})-([1-9][0-9]{0,9})-[0-9a-f]{12}$/.exec(code);
  if(match){
    const group={id:match[1],mask:match[2],until:Number(match[3])};
    if(await groupCode(group,contract)===code)return group;
  }
  throw Error('Paste the full HQG1 group code from your sponsor.');
}
