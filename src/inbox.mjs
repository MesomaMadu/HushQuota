import {sha256,validKey} from './sponsorship.mjs';

// The recipient creates an immutable, self-addressed mailbox offline. The
// address commits to the entire policy. A changed group or key routes to a
// different inbox, even if a sender knows the original invitation.
export const PADDED_BYTES=1024;
export const TEXT_LIMIT=PADDED_BYTES-2;
export const readDigest=key=>sha256('HushVault/read/1/'+key);
export const receiptId=(id,enc,ct)=>sha256('HushVault/receipt/1/'+id+'/'+enc+'/'+ct);
export const exact=(value,keys)=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&
  Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));
export const point=value=>typeof value==='string'&&/^04[0-9a-f]{128}$/.test(value);
export const validPolicy=p=>exact(p,['mask','until','publicKey','reader'])&&validKey(p.mask)&&
  Number.isSafeInteger(p.until)&&p.until>0&&p.until<=0xffffffff&&point(p.publicKey)&&validKey(p.reader);
export const hex=bytes=>Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
export const unhex=value=>Uint8Array.from(value.match(/../g),x=>parseInt(x,16));
export async function publicPoint(value){
  if(!point(value))throw Error('Invalid encryption key.');
  return crypto.subtle.importKey('raw',unhex(value),{name:'ECDH',namedCurve:'P-256'},true,[]);
}
export async function address(policy,contract){
  if(!validPolicy(policy)||!contract)throw Error('Invalid inbox policy.');
  const {mask,until,publicKey,reader}=policy;
  const code=['HQV1',mask,until,publicKey,reader].join('-');
  const id=await sha256('HushVault/Testnet/1/'+contract+'/'+code);
  return {policy,code,id,fingerprint:id.slice(0,32).match(/.{4}/g).join(' ')};
}
export async function verifyInvitation(input,verification,contract){
  const code=input.trim();
  const [,mask,until,publicKey,reader]=code.split('-');
  const policy={mask,until:Number(until),publicKey,reader};
  if(!validPolicy(policy))throw Error('Paste the complete HQV1 invitation.');
  const box=await address(policy,contract);
  if(box.code!==code)throw Error('Paste the complete HQV1 invitation.');
  if(verification.toLowerCase().replace(/\s/g,'')!==box.id.slice(0,32))
    throw Error('Fingerprint mismatch. Verify the inbox with the recipient on another channel.');
  await publicPoint(publicKey);
  return box;
}
