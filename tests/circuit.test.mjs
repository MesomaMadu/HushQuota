import test from 'node:test';
import assert from 'node:assert/strict';
import {groth16,wtns} from 'snarkjs';
import {hasher,witness,tree,canonical,FIELD,findExpiry} from '../src/pass.mjs';
import {prove,vk} from './proof-fixture.mjs';
import {alternate} from '../scripts/alternate.mjs';

const hash=await hasher();
const pass={secret:789456n,expiry:22030,day:22029,slot:4,service:1};
const leaf=hash(hash(pass.secret),pass.expiry);
const leaves=[3n,4n,5n,leaf,6n];
const make = changes=>witness(hash,leaves,{...pass,...changes});
const valid=make({});
const calculate = w=>wtns.calculate(w,'build/pass_check_js/pass_check.wasm',{type:'mem'});
test('positive boundary, public signal order and proof verification',async()=>{
  const p=await prove(valid);
  const altered=[...p.publicSignals];
  altered[4]=String(BigInt(altered[4])^1n);
  assert.equal(await groth16.verify(vk,altered,p.proof),false);
  const other=await alternate(valid);
  assert.equal(await groth16.verify(vk,other.publicSignals,other.proof),false);
});
test('all paths agree, including right children and padding',()=>{
  for(let i=0;i<leaves.length;i++) assert.equal(tree(hash,leaves,i).merkle_root,valid.merkle_root);
});
test('finds a pass from public leaves only, including first and last valid dates',()=>{
  const {secret,expiry}=pass;
  assert.equal(findExpiry(hash,leaves.map(String),secret,expiry-30),expiry);
  assert.equal(findExpiry(hash,leaves,secret,expiry-1),expiry);
  for(const day of [expiry-31,expiry,expiry+1])assert.equal(findExpiry(hash,leaves,secret,day),null);
  assert.equal(findExpiry(hash,leaves,secret+1n,expiry-1),null);
  assert.equal(findExpiry(hash,[],secret,expiry-1),null);
});
test('a new root preserves the same daily nullifier',()=>{
  const newer=witness(hash,[...leaves,7n],pass);
  assert.notEqual(newer.merkle_root,valid.merkle_root);
  assert.equal(newer.nullifier_hash,valid.nullifier_hash);
  for(const change of [{day:22028},{slot:0},{service:2}])
    assert.notEqual(make(change).nullifier_hash,valid.nullifier_hash);
});
test('public values must be canonical',()=>{
  for(const value of ['01','-1','',String(FIELD),5, '1e1'])
    assert.throws(()=>canonical(['0','1','5','1',value]));
});
for(const [label,invalid] of Object.entries({
  'slot equal to limit':make({slot:5}),
  'slot above limit':make({slot:6}),
  'expiry day':make({day:22030}),
  'after expiry':make({day:22031}),
  'larger quota':{...valid,max_slots:6},
  'wrong root':{...valid,merkle_root:'42'},
  'wrong secret':{...valid,secret:'18'},
  'wrong expiry':{...valid,expiry_epoch:22031},
  'non-bit direction':{...valid,path_indices:[2,...valid.path_indices.slice(1)]},
  'changed sibling':{...valid,merkle_path:['12',...valid.merkle_path.slice(1)]},
  'wrong nullifier':{...valid,nullifier_hash:'1'}
})) test('rejects '+label,async()=>{await assert.rejects(calculate(invalid),/assert|constraint/i)});
