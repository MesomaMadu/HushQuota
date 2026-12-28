// Isolated demonstration. There is no sponsor identity or live counter here.
// Reuse the two valid ordinary proofs, then advance only this database's clock.
import {openGate} from '../src/redemption.mjs';
import {API_SERVICE,SLOTS,witness} from '../src/pass.mjs';
import {MIN_GROUP,newReportKey,reportId,rosterMask,rosterLeaves} from '../src/sponsorship.mjs';
import {prove} from './prove.mjs';

export async function groupTrial(vk,fixture,first,second){
  const {day,leaves,roots,hash,secret,expiry}=fixture;
  const own=leaves.findIndex(value=>BigInt(value)===hash(hash(secret),expiry));
  if(own<0||leaves.length<MIN_GROUP)return null;
  const indices=[own],seen=new Set([String(leaves[own])]);
  for(let i=leaves.length-1;i>=0&&indices.length<MIN_GROUP;i--){
    const value=String(leaves[i]);
    if(seen.has(value)||value==='0')continue;
    seen.add(value);
    indices.push(i);
  }
  if(indices.length<MIN_GROUP)return null;
  const mask=rosterMask(indices),key=newReportKey();
  const input=witness(hash,rosterLeaves(mask,leaves),{secret,expiry,day,slot:SLOTS-1,service:API_SERVICE});
  const {proof}=await prove(input);
  const report={id:await reportId(key),mask,until:expiry,proof};
  let now=day*86400000+3600000;
  const gate=openGate(':memory:',{vk,clock:()=>now,snapshot:async()=>[leaves,roots]});
  try{
    await gate.redeem({...first,report});
    await gate.redeem(second);
    const opened=gate.usage().spent.length;
    const withheld=(await gate.completedDays(key,report)).days.length===0;
    now=(day+1)*86400000;
    const {days}=await gate.completedDays(key,report);
    const reported=days.length===1&&days[0].day===day?days[0].sessions:0;
    return {size:indices.length,opened,withheld,reported};
  }finally{gate.close()}
}
