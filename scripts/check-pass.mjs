// Read-only judge run. It accepts no visitor data and sends no transactions.
// Keep the disposable test identity and generated proofs in this process.
import {existsSync,readFileSync} from 'node:fs';
import {groth16,wtns} from 'snarkjs';
import {fixtureFile,localSample,testnetSample} from './sample.mjs';
import {API_SERVICE,SLOTS,utcDay,witness} from '../src/pass.mjs';
import {call,network,proofArgs,server,simulate} from '../src/stellar.mjs';
import {deployedPolicy,openGate} from '../src/redemption.mjs';
import {alternate} from './alternate.mjs';
import {prove} from './prove.mjs';
import {groupTrial} from './check-group.mjs';

const read=file=>JSON.parse(readFileSync(file,'utf8'));
async function rejectsWitness(inputs){
  try{
    await wtns.calculate(inputs,'build/pass_check_js/pass_check.wasm',{type:'mem'});
    return false;
  }catch(error){
    if(/assert|constraint/i.test(error.message))return true;
    throw error;
  }
}

async function check(){
  const manifest=read('docs/testnet.json');
  const policy=deployedPolicy();
  const local=process.argv.includes('--local')||!fixtureFile();
  if(local&&process.argv.includes('--testnet'))return {error:'fixture'};
  const info=local?null:await server.getNetwork();
  if(!local&&info.passphrase!==network)return {error:'network'};
  const fixture=local?await localSample(4):await testnetSample(policy);
  if(!fixture)return {error:'fixture'};
  const {hash,secret,expiry,day,leaves,roots}=fixture;
  const make=changes=>witness(hash,leaves,{secret,expiry,day,slot:SLOTS-1,service:API_SERVICE,...changes});
  const valid=make({});
  if(!roots.includes(BigInt(valid.merkle_root)))return {error:'registry'};
  const start=performance.now();
  const sample=await prove(valid);
  const proofMs=Math.round(performance.now()-start);
  const verify=proof=>local?
    groth16.verify(policy.vk,proof.publicSignals,proof.proof):
    simulate(manifest.merchant,call(manifest.contract,'verify_pass',...proofArgs(proof)));
  const checks={};
  checks.valid=(await verify(sample))===true;
  // Keep the day, root and policy valid. Change only the public single-use tag.
  const edited=structuredClone(sample);
  edited.publicSignals[4]=String(BigInt(edited.publicSignals[4])^1n);
  checks.changed=(await verify(edited))===false;
  // Never generate or replace key material in response to an HTTP request.
  checks.otherKey=existsSync('build/alternate.zkey')?(await verify(await alternate(valid)))===false:null;

  // The normal gate, pinned key and real registry, but a separate, throwaway
  // replay database. No token leaves this process, even on the first use.
  const gate=openGate(':memory:',{vk:policy.vk,snapshot:async()=>[leaves,roots]});
  let comparison,sponsorship;
  try{
    await gate.redeem(sample);
    const second=await prove(make({slot:SLOTS-2}));
    const copy=await prove(make({}));
    sponsorship=await groupTrial(policy.vk,fixture,sample,second);
    // Show only equality, never the tag, token or proof. A fresh proof of
    // the original slot must still collide with its first redemption.
    const attempt=async proof=>{
      try{await gate.redeem(proof);return true}
      catch(error){if(error.message==='Already redeemed')return false;throw error}
    };
    const secondAccepted=await attempt(second);
    const copyAccepted=await attempt(copy);
    const identicalAccepted=await attempt(sample);
    comparison={
      sameRoot:[second,copy].every(p=>p.publicSignals[0]===sample.publicSignals[0]),
      differentTag:second.publicSignals[4]!==sample.publicSignals[4],
      sameTagAfterCopy:copy.publicSignals[4]===sample.publicSignals[4],
      freshProof:JSON.stringify(copy.proof)!==JSON.stringify(sample.proof),
      secondAccepted,copyAccepted,spent:gate.usage().spent.length
    };
    checks.replay=!identicalAccepted&&!copyAccepted&&comparison.sameRoot&&comparison.differentTag&&
      comparison.sameTagAfterCopy&&comparison.freshProof&&secondAccepted&&comparison.spent===2;
  }finally{gate.close()}
  checks.slot=await rejectsWitness(make({slot:SLOTS}))&&await rejectsWitness(make({slot:SLOTS+1}));
  checks.expiry=await rejectsWitness(make({day:expiry}))&&await rejectsWitness(make({day:expiry+1}));
  if(day!==utcDay())return {error:'midnight'};
  return {contract:manifest.contract,day,checkedAt:new Date().toISOString(),
    mode:local?'local':'testnet',protocol:info?.protocolVersion??null,
    leaves:leaves.length,roots:roots.length,proofMs,checks,comparison,sponsorship};
}

// Only the fixed report is published. Library diagnostics may include internals.
let report;
try{report=await check()}catch{report={error:'unavailable'}}
const trial=report.sponsorship;
const badGroup=trial&&(trial.opened!==2||!trial.withheld||trial.reported!==1);
const exit=report.error||badGroup||Object.values(report.checks).some(result=>result!==true)?1:0;
if(process.send)process.send(report,()=>process.exit(exit));
else process.stdout.write(JSON.stringify(report,null,2)+'\n',()=>process.exit(exit));
