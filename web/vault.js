// Pass files and sponsor exports have separate authenticated contexts. Neither contains a wallet key.
const text=new TextEncoder();
const random=n=>crypto.getRandomValues(new Uint8Array(n));
const bytes=x=>Uint8Array.from(atob(x),c=>c.charCodeAt(0));
function b64(buffer){
  const bytes=new Uint8Array(buffer);
  let raw='';
  for(let i=0;i<bytes.length;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(raw);
}
const context=(contract,purpose)=>text.encode('HushQuota/Testnet/1/'+contract+(purpose?'/'+purpose:''));
async function derive(password,salt){
  const base=await crypto.subtle.importKey('raw',text.encode(password),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:600000},base,
    {name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
export function freshSecret(){
  return String(BigInt('0x'+Array.from(random(31),x=>x.toString(16).padStart(2,'0')).join('')));
}
async function encrypt(value,password,contract,purpose){
  if(password.length<12)throw Error('Use at least 12 characters for your backup password.');
  const salt=random(16),iv=random(12);
  const key=await derive(password,salt);
  const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:context(contract,purpose)},key,text.encode(value));
  return JSON.stringify({version:1,contract,...purpose&&{purpose},salt:b64(salt),iv:b64(iv),ciphertext:b64(ciphertext)});
}
async function decrypt(raw,password,contract,purpose){
  const sponsor=purpose==='sponsor-records';
  const inbox=purpose==='hushvault-inbox';
  if(typeof raw!=='string'||!raw.length||raw.length>(sponsor?196608:2048))
    throw Error(sponsor?'Invalid sponsor file.':'Invalid pass file.');
  try{
    const box=JSON.parse(raw);
    if(box.version!==1||box.contract!==contract||box.purpose!==purpose)throw Error();
    const salt=bytes(box.salt),iv=bytes(box.iv);
    if(salt.length!==16||iv.length!==12)throw Error();
    const key=await derive(password,salt);
    const secret=new TextDecoder().decode(await crypto.subtle.decrypt(
      {name:'AES-GCM',iv,additionalData:context(contract,purpose)},key,bytes(box.ciphertext)));
    if(!purpose&&!/^[0-9]{1,75}$/.test(secret))throw Error();
    return secret;
  }catch{throw Error(inbox?'Check your inbox backup and password.':sponsor?'Check the sponsor file and its password.':'Check your password and HushQuota backup file.')}
}
export const seal=(secret,password,contract)=>encrypt(secret,password,contract);
export const unlock=(raw,password,contract)=>decrypt(raw,password,contract);
export const sealRecords=(raw,password,contract)=>encrypt(raw,password,contract,'sponsor-records');
export const unlockRecords=(raw,password,contract)=>decrypt(raw,password,contract,'sponsor-records');
export const sealInbox=(raw,password,contract)=>encrypt(raw,password,contract,'hushvault-inbox');
export const unlockInbox=(raw,password,contract)=>decrypt(raw,password,contract,'hushvault-inbox');
export function redact(message){
  return message.replace(/\bHQ[RGV]1-[\da-f-]{77,}\b/gi,'[HushQuota code]')
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,'[email]')
    .replace(/\b[SG][A-Z2-7]{55}\b/g,'[Stellar credential]')
    .replace(/\b(?:sk-|ghp_|github_pat_)[a-zA-Z0-9_-]{12,}/g,'[key]')
    .replace(/(?:\+?\d[\d .()-]{7,}\d)/g,'[number]');
}
