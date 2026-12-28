import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,copyFileSync,mkdirSync,existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {prepareProver} from '../scripts/prepare-prover.mjs';

function workspace(t){
  const base=resolve(tmpdir());
  const root=mkdtempSync(join(base,'hushquota-prover-'));
  t.after(()=>{
    if(resolve(root).startsWith(join(base,'hushquota-prover-')))rmSync(root,{recursive:true,force:true});
  });
  for(const folder of ['public-prover','docs'])mkdirSync(join(root,folder));
  for(const name of ['docs/testnet.json','docs/verification_key.json',
    'public-prover/pass.wasm','public-prover/pass.zkey','public-prover/alternate.zkey'])
    copyFileSync(name,join(root,name));
  return root;
}

test('a clean installation prepares the public prover without a deployment or user secrets',t=>{
  const root=workspace(t);
  prepareProver(root);
  prepareProver(root);
  assert.equal(existsSync(join(root,'.local')),false);
  for(const [source,target] of [
    ['public-prover/pass.wasm','build/pass_check_js/pass_check.wasm'],
    ['public-prover/pass.zkey','build/pass.zkey'],
    ['public-prover/alternate.zkey','build/alternate.zkey'],
    ['docs/verification_key.json','build/vk.json']
  ])assert(readFileSync(join(root,target)).equals(readFileSync(source)));
});

test('a conflicting proving key stops setup before any file can be overwritten',t=>{
  const root=workspace(t);
  mkdirSync(join(root,'build'));
  const target=join(root,'build/pass.zkey');
  writeFileSync(target,'existing');
  assert.throws(()=>prepareProver(root),/Unexpected build/);
  assert.equal(readFileSync(target,'utf8'),'existing');
  assert.equal(existsSync(join(root,'build/vk.json')),false);
});

test('reject a mismatched published artifact even on first run',t=>{
  const root=workspace(t);
  writeFileSync(join(root,'public-prover/pass.wasm'),'wrong');
  assert.throws(()=>prepareProver(root),/Unexpected public-prover/);
  assert.equal(existsSync(join(root,'build')),false);
});
