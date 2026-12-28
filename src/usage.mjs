import {SLOTS,API_SERVICE} from './pass.mjs';

// Only the shared, sorted daily list is downloaded. A batch of five tag
// lookups would link one pass's otherwise independent sessions at the API.
export const usageKey=tag=>'HushQuota/usage/v1/'+String(tag);

export async function matchUsage(hash,secret,{day,spent}){
  if(!Number.isSafeInteger(day)||day<0||!Array.isArray(spent)||
      !spent.every(value=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value)))
    throw Error('Invalid usage snapshot.');
  const seen=new Set(spent);
  const encoder=new TextEncoder();
  const slots=new Set();
  for(let slot=0;slot<SLOTS;slot++){
    const tag=hash(secret,day,slot,API_SERVICE);
    const bytes=await crypto.subtle.digest('SHA-256',encoder.encode(usageKey(tag)));
    const key=Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
    if(seen.has(key))slots.add(slot);
  }
  return {day,slots};
}
