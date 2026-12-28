import {constants,copyFileSync,existsSync,mkdirSync,readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {dirname,join} from 'node:path';

// Public artifacts matching the published Testnet deployment. The alternate
// proving key exists solely to generate a wrong-key proof in a negative test.
const deployment='CBEVXBVYX56LERGKU3ROE5QCUQ6FUQRGWEDQSEIZPB7VYPJWOY25MGFF';
const files=[
  ['public-prover/pass.zkey','build/pass.zkey','69988362c78af116fe88b5b9fd9bf81a5e17b5afb6800018471749192d76c43a'],
  ['public-prover/alternate.zkey','build/alternate.zkey','119603baff91396626587ac8be7eb5eeea3d9bdce5e64584c5360c35f9bc7aee'],
  ['public-prover/pass.wasm','build/pass_check_js/pass_check.wasm','20cc658d6710e62d553faf28bcdab5f121f2d7238ff93398dcd2d0a394d857f4'],
  ['docs/verification_key.json','build/vk.json','be699cd77f22a1f2a38d1609f63a9877213fcbf28d88568b007414d39955f8a0']
];
const sha=path=>createHash('sha256').update(readFileSync(path)).digest('hex');

export function prepareProver(root='.'){
  const info=JSON.parse(readFileSync(join(root,'docs/testnet.json'),'utf8'));
  if(info.network!=='Testnet'||sha(join(root,'docs/verification_key.json'))!==info.vk)
    throw Error('Wrong network or public verification key.');
  if(info.contract!==deployment){
    // A new build has its own keys. Do not install the original demo here.
    if(sha(join(root,'build/vk.json'))!==info.vk)throw Error('Local proving setup does not match the deployment.');
    return;
  }
  // Check every existing file before writing anything. Never overwrite keys.
  for(const [source,target,digest] of files){
    for(const file of [source,target]){
      const path=join(root,file);
      if(file===target&&!existsSync(path))continue;
      if(sha(path)!==digest)throw Error('Unexpected '+file+'. Use a clean checkout or the matching deployment.');
    }
  }
  for(const [source,target] of files){
    const path=join(root,target);
    if(existsSync(path))continue;
    mkdirSync(dirname(path),{recursive:true});
    copyFileSync(join(root,source),path,constants.COPYFILE_EXCL);
  }
}
