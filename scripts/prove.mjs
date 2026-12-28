import {readFileSync} from 'node:fs';
import {groth16} from 'snarkjs';
import {publicInputs} from '../src/pass.mjs';
import assert from 'node:assert/strict';

export const vk = JSON.parse(readFileSync('build/vk.json','utf8'));
export async function prove(w) {
  const result = await groth16.fullProve(w,'build/pass_check_js/pass_check.wasm','build/pass.zkey');
  assert.deepEqual(result.publicSignals, publicInputs(w));
  assert.equal(await groth16.verify(vk,result.publicSignals,result.proof),true);
  return result;
}
