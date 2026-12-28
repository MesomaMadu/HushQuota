import {build} from 'esbuild';
import {chromium} from 'playwright-core';
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {wtns} from 'snarkjs';
import {deployedPolicy,openGate} from '../src/redemption.mjs';
import {hasher,utcDay,witness,findExpiry} from '../src/pass.mjs';
import {call,simulate,proofArgs} from '../src/stellar.mjs';
import {readFixture} from './sample.mjs';

async function main() {
  const fixture=readFixture();
  assert(fixture!==null,'No disposable test pass. See the sample setup in README.');
  const manifest=JSON.parse(readFileSync('docs/testnet.json'));
  const policy=deployedPolicy();
  const [leaves,roots]=await policy.snapshot();
  const hash=await hasher(),secret=String(fixture);
  const expiry=findExpiry(hash,leaves,secret);
  assert(expiry,'The disposable test pass expired or the registry changed.');
  const inputs={secret,expiry,day:utcDay(),slot:4,service:1};
  const make=changes=>witness(hash,leaves,{...inputs,...changes});
  const wasm='build/pass_check_js/pass_check.wasm';
  const expected=make({});
  assert(roots.includes(BigInt(expected.merkle_root)));
  // Check the negative witnesses against the actual purchased leaf. Their
  // nullifiers are recomputed so the intended comparison is what fails.
  for (const change of [{slot:5},{slot:6},{day:expiry},{day:expiry+1}]) {
    await assert.rejects(wtns.calculate(make(change),wasm,{type:'mem'}),/assert|constraint/i);
    console.log('Testnet leaf, local circuit rejected',change);
  }
  const bundle=await build({entryPoints:['src/pass.mjs'],write:false,platform:'browser',
    alias:{circomlibjs:'./node_modules/circomlibjs/src/poseidon_wasm.js'},bundle:true,format:'iife',globalName:'HushQuota'});
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL || 'chrome',headless:true});
  try {
    const page=await browser.newPage();
    // A private in-memory test page. All requests are intercepted locally.
    const files=new Map([['/pass.wasm',wasm],['/pass.zkey','build/pass.zkey']]);
    await page.route('**/*',route=>{
      const url=new URL(route.request().url());
      if(url.origin!=='http://localhost') return route.abort();
      if(url.pathname==='/') return route.fulfill({body:'<!doctype html><title>HushQuota prover test</title>',contentType:'text/html'});
      if(files.has(url.pathname)) return route.fulfill({path:files.get(url.pathname),contentType:'application/octet-stream'});
      return route.abort();
    });
    await page.goto('http://localhost/');
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    await page.addScriptTag({path:'node_modules/snarkjs/build/snarkjs.min.js'});
    const response=await page.evaluate(async ({leaves,inputs})=>{
      const start=performance.now();
      const hash=await HushQuota.hasher();
      const w=HushQuota.witness(hash,leaves,inputs);
      const {proof,publicSignals}=await snarkjs.groth16.fullProve(w,'/pass.wasm','/pass.zkey');
      return {proof,publicSignals,ms:Math.round(performance.now()-start)};
    },{leaves:leaves.map(String),inputs});
    assert.equal(response.publicSignals[0],expected.merkle_root);
    console.log('Browser proof generated in',response.ms,'ms');
    // No user secret, leaf index or Merkle path is passed to the gate.
    // This isolated test store must never issue real production sessions.
    const gate=openGate(':memory:',policy);
    try {
      const session=await gate.redeem(response);
      assert(gate.consume(session.token));
      await assert.rejects(gate.redeem(response),/Already redeemed/);
    } finally {gate.close()}
    const verify=async obj=>simulate(manifest.merchant,call(manifest.contract,'verify_pass',...proofArgs(obj)));
    // This is an explicit audit using a dummy proof, separate from normal redemption.
    assert.equal(await verify(response),true);
    const changed=structuredClone(response);
    changed.publicSignals[1]=String(expiry+1);
    assert.equal(await verify(changed),false);
    console.log('Browser proof, local redemption, replay and Testnet audit checks passed');
    writeFileSync('docs/browser-check.json',JSON.stringify({
      contract:manifest.contract,day:inputs.day,browser:browser.version(),provingMs:response.ms,
      local:['slot=5 rejected','slot=6 rejected','day=expiry rejected','day>expiry rejected','SQLite issue and reject replay'],
      testnetSimulation:['accept browser proof','reject altered day']
    },null,2)+'\n');
  } finally { await browser.close(); }
}
main().then(()=>process.exit(0)).catch(e=>{console.error(e);process.exit(1)});
