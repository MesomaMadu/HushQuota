import {fork} from 'node:child_process';

const script=new URL('../scripts/check-pass.mjs',import.meta.url);
const tests=['valid','changed','otherKey','replay','slot','expiry'];
const measurements=['sameRoot','differentTag','sameTagAfterCopy','freshProof','secondAccepted','copyAccepted'];
const exceptions={
  fixture:'This host needs a current sample pass. You can still inspect the recorded Testnet receipts.',
  network:'The RPC did not report Stellar Testnet. The check stopped.',
  registry:'The sample could not be matched to a recent registry root. Refresh and try again.',
  midnight:'The UTC day changed during the check. Please run it again.',
  unavailable:'Live checks are unavailable. Check the Testnet connection and local proof files, then retry.'
};

function runIsolated(){
  return new Promise((resolve,reject)=>{
    // No user-supplied file, flags, identity or payload. Native logs and
    // expected Circom assertion diagnostics never become HTTP responses.
    const child=fork(script,[],{stdio:['ignore','ignore','ignore','ipc'],execArgv:[],windowsHide:true,timeout:100000});
    child.once('message',resolve);
    child.once('error',reject);
    child.once('exit',()=>reject(Error('No check report')));
  });
}

// Both incoming traffic and the worker result have an explicit boundary.
// Share an in-flight run and briefly reuse its timestamped result.
export function createDemoCheck(run=runIsolated,clock=Date.now){
  let pending,previous,finished;
  async function perform(){
    try{
      const r=await run();
      if(r?.error)return {error:Object.hasOwn(exceptions,r.error)?exceptions[r.error]:exceptions.unavailable};
      if(!/^C[A-Z2-7]{55}$/.test(r.contract)||!Number.isFinite(Date.parse(r.checkedAt))||
          !(r.mode==='testnet'?Number.isSafeInteger(r.protocol)&&r.protocol>0:r.mode==='local'&&r.protocol===null)||
          ![r.day,r.leaves,r.roots,r.proofMs].every(n=>Number.isSafeInteger(n)&&n>=0)||
          !tests.every(key=>typeof r.checks?.[key]==='boolean'||r.checks?.[key]===null))throw Error('Malformed check report');
      const {contract,day,protocol,leaves,roots,proofMs}=r;
      const checks=Object.fromEntries(tests.map(key=>[key,r.checks[key]]));
      if(!measurements.every(key=>typeof r.comparison?.[key]==='boolean')||
          !Number.isSafeInteger(r.comparison.spent)||r.comparison.spent<0||r.comparison.spent>4)
        throw Error('Malformed slot comparison');
      const comparison=Object.fromEntries(measurements.map(key=>[key,r.comparison[key]]));
      comparison.spent=r.comparison.spent;
      if(checks.replay&&(!comparison.sameRoot||!comparison.differentTag||!comparison.sameTagAfterCopy||
        !comparison.freshProof||!comparison.secondAccepted||comparison.copyAccepted||comparison.spent!==2))
        checks.replay=false;
      const trial=r.sponsorship;
      let sponsorship;
      if(trial!=null){
        const {size,opened,withheld,reported}=trial;
        if(!Number.isSafeInteger(size)||size<3||size>leaves||typeof withheld!=='boolean'||
          ![opened,reported].every(value=>Number.isSafeInteger(value)&&value>=0&&value<=2))
          throw Error('Malformed sponsor demonstration');
        sponsorship={size,opened,withheld,reported};
      }
      return {contract,day,mode:r.mode,protocol,leaves,roots,proofMs,checks,comparison,...sponsorship&&{sponsorship},checkedAt:new Date(r.checkedAt).toISOString()};
    }catch{return {error:exceptions.unavailable}}
  }
  return async()=>{
    const now=clock();
    if(previous&&now-finished<15000&&Math.floor(now/86400000)===Math.floor(finished/86400000))
      return {...previous,cached:true};
    pending??=perform().then(result=>{
      previous=result;finished=clock();
      return {...result,cached:false};
    }).finally(()=>{pending=null});
    return pending;
  };
}
