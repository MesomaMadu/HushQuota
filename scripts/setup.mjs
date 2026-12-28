import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

mkdirSync('build', {recursive:true});
if (existsSync('build/pass.zkey')) throw Error('Keep your deployed keys. Use a fresh build directory for a new setup.');
function run(script, ...args) {
  const result = spawnSync(script.endsWith(".exe") ? script : process.execPath, script.endsWith(".exe") ? args : [script, ...args], {stdio:'inherit'});
  if (result.status !== 0) throw Error('Failed: '+script+' '+args[0]);
}
const snark = (...args) => run('node_modules/snarkjs/build/cli.cjs', ...args);
const entropy = () => '-e='+randomBytes(48).toString('hex');
run(process.platform === 'win32' ? '.tools/circom.exe' : 'node_modules/circom2/cli.js','circuits/pass_check.circom','--r1cs','--wasm','--sym','--O2','-o','build');
// Single-machine ceremony for Testnet only. Never use these keys in production.
snark('powersoftau','new','bn128','12','build/start.ptau');
snark('powersoftau','contribute','build/start.ptau','build/contributed.ptau',entropy());
snark('powersoftau','prepare','phase2','build/contributed.ptau','build/prepared.ptau');
snark('groth16','setup','build/pass_check.r1cs','build/prepared.ptau','build/initial.zkey');
snark('zkey','contribute','build/initial.zkey','build/pass.zkey',entropy());
snark('zkey','export','verificationkey','build/pass.zkey','build/vk.json');
