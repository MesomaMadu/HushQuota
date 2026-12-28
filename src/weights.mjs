import {createReadStream,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';

export const weights={
  standard:{
    label:'Qwen 2.5 1.5B',
    path:resolve('.local/qwen-1.5b.gguf'),
    url:'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/91cad51170dc346986eccefdc2dd33a9da36ead9/qwen2.5-1.5b-instruct-q4_k_m.gguf',
    bytes:1117320736,
    sha256:'6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e'
  },
  small:{
    label:'Qwen 2.5 0.5B',
    path:resolve('.local/qwen.gguf'),
    url:'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf',
    bytes:491400032,
    sha256:'74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db'
  }
};
export function selectedWeights(profile=process.env.HUSHQUOTA_MODEL){
  if(!profile)return existsSync(weights.standard.path)?weights.standard:weights.small;
  if(!Object.hasOwn(weights,profile))throw Error('HUSHQUOTA_MODEL must be standard or small');
  return weights[profile];
}
export async function verifyModel(artifact,path=artifact.path){
  const hash=createHash('sha256');
  for await(const data of createReadStream(path))hash.update(data);
  if(hash.digest('hex')!==artifact.sha256)throw Error(artifact.label+' checksum mismatch. Refusing to load these weights.');
}
