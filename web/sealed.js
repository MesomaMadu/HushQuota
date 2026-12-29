import {CipherSuite,DhkemP256HkdfSha256,HkdfSha256,Aes256Gcm} from '@hpke/core';
import {address,readDigest,receiptId,publicPoint,hex,unhex,PADDED_BYTES,TEXT_LIMIT} from '../src/inbox.mjs';
import {validKey} from '../src/sponsorship.mjs';
import {sealInbox,unlockInbox} from './vault.js';

// RFC 9180 base mode, one fresh encapsulation per letter. This authenticates
// ciphertext and context, not authorship. Proofs are checked independently.
const suite=new CipherSuite({kem:new DhkemP256HkdfSha256(),kdf:new HkdfSha256(),aead:new Aes256Gcm()});
const utf8=new TextEncoder();
const info=utf8.encode('HushVault/Testnet/letter/1');
const algorithm={name:'ECDH',namedCurve:'P-256'};

// Browser-only walkthrough. Temporary keys never need a backup, roster or slot.
export async function sampleLetter(text){
  const keys=await crypto.subtle.generateKey(algorithm,false,['deriveBits']);
  const publicKey=hex(await crypto.subtle.exportKey('raw',keys.publicKey));
  const inbox={keys,policy:{publicKey},id:hex(crypto.getRandomValues(new Uint8Array(32)))};
  return {inbox,letter:await sealLetter(inbox,text)};
}

export async function createInbox({mask,until},password,contract){
  const keys=await crypto.subtle.generateKey(algorithm,true,['deriveBits']);
  const readKey=hex(crypto.getRandomValues(new Uint8Array(32)));
  const publicKey=hex(await crypto.subtle.exportKey('raw',keys.publicKey));
  const privateKey=await crypto.subtle.exportKey('jwk',keys.privateKey);
  const policy={mask,until,publicKey,reader:await readDigest(readKey)};
  const raw=await sealInbox(JSON.stringify({policy,readKey,privateKey}),password,contract);
  return {raw,inbox:await restoreInbox(raw,password,contract)};
}

export async function restoreInbox(raw,password,contract){
  const {policy,readKey,privateKey}=JSON.parse(await unlockInbox(raw,password,contract));
  const box=await address(policy,contract);
  const pub=await publicPoint(policy.publicKey);
  const {x,y}=await crypto.subtle.exportKey('jwk',pub);
  if(!validKey(readKey)||await readDigest(readKey)!==policy.reader||x!==privateKey.x||y!==privateKey.y)
    throw Error('The keys don’t match this inbox.');
  const priv=await crypto.subtle.importKey('jwk',privateKey,algorithm,false,['deriveBits']);
  return {...box,readKey,keys:{publicKey:pub,privateKey:priv}};
}

export async function sealLetter({policy,id},text){
  const bytes=utf8.encode(text);
  if(!text.trim()||bytes.length>TEXT_LIMIT)throw Error('Enter up to '+TEXT_LIMIT+' bytes of sample text.');
  const padded=new Uint8Array(PADDED_BYTES);
  new DataView(padded.buffer).setUint16(0,bytes.length);
  padded.set(bytes,2);
  const recipientPublicKey=await publicPoint(policy.publicKey);
  const sealed=await suite.seal({recipientPublicKey,info},padded,utf8.encode(id));
  const enc=hex(sealed.enc),ct=hex(sealed.ct);
  return {enc,ct,receipt:await receiptId(id,enc,ct)};
}

export async function openLetter({id,keys},{enc,ct,receipt}){
  try{
    if(typeof ct!=='string'||ct.length!==(PADDED_BYTES+16)*2||!/^[0-9a-f]+$/.test(ct)||
      typeof enc!=='string'||!/^04[0-9a-f]{128}$/.test(enc)||await receiptId(id,enc,ct)!==receipt)throw Error();
    const body=await suite.open({recipientKey:keys,enc:unhex(enc),info},unhex(ct),utf8.encode(id));
    const length=new DataView(body).getUint16(0);
    if(!length||length>TEXT_LIMIT)throw Error();
    return new TextDecoder('utf-8',{fatal:true}).decode(new Uint8Array(body,2,length));
  }catch{throw Error('Can’t open this message. The key or encrypted content doesn’t match.')}
}
