import {randomBytes} from 'node:crypto';
import {existsSync} from 'node:fs';
import {zKey, groth16} from 'snarkjs';
export async function alternate(w) {
  const path = 'build/alternate.zkey';
  if (!existsSync(path)) await zKey.contribute('build/initial.zkey',path,'Testnet negative fixture',randomBytes(48).toString('hex'));
  const vk = await zKey.exportVerificationKey(path);
  const other = await groth16.fullProve(w,'build/pass_check_js/pass_check.wasm',path);
  if (!await groth16.verify(vk,other.publicSignals,other.proof)) throw Error('Invalid alternate fixture');
  return other;
}
