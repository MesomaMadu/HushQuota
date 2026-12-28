import {Address, Asset, Keypair, Operation} from '@stellar/stellar-sdk';
import {createHash,randomBytes} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {API_SERVICE,DEMO_SERVICE,hasher,utcDay,witness} from '../src/pass.mjs';
import {address,call,network,proofArgs,receipt,scalar,send,server,simulate,vkArg} from '../src/stellar.mjs';
import {alternate} from './alternate.mjs';
import {prove,vk} from './prove.mjs';

mkdirSync('.local',{recursive:true});
const json = file => JSON.parse(readFileSync(file,'utf8'));
const save = (file,obj) => writeFileSync(file,JSON.stringify(obj,(_,v)=>typeof v==='bigint'?String(v):v,2)+'\n',{mode:0o600});
const sha = data => createHash('sha256').update(data).digest('hex');
const dir = '.local/testnet.json';
if (!existsSync(dir)) save(dir,{merchant:Keypair.random().secret(),buyer:Keypair.random().secret(),secret:randomBytes(31).toString('hex')});
const state = json(dir);
const merchant = Keypair.fromSecret(state.merchant), buyer=Keypair.fromSecret(state.buyer);
const secret = BigInt('0x'+state.secret);
const txs = state.txs ??= {};
async function fund(kp) {
  const id=kp.publicKey();
  const balance = await fetch('https://horizon-testnet.stellar.org/accounts/'+id);
  if (balance.ok) return;
  if (balance.status !== 404) throw Error('Horizon '+balance.status);
  console.log('Funding new Testnet account', id);
  const res = await fetch('https://friendbot.stellar.org/?addr='+id);
  if(!res.ok) throw Error('Friendbot '+res.status+' '+(await res.text()).slice(0,250));
  await wait(4500);
}
async function transact(label,user,op) {
  if(txs[label]) return receipt(txs[label]);
  return send(user,op,hash=>{txs[label]=hash;save(dir,state);console.log(label,hash)});
}

async function main() {
  const info = await server.getNetwork();
  assert.equal(info.passphrase,network);
  assert.equal(info.protocolVersion,30);
  await fund(merchant);
  await fund(buyer);
  if(process.argv.includes('--fund-only')) return;
  const wasm = readFileSync('target/wasm32v1-none/release/veilpass.wasm');
  const fingerprint = sha(Buffer.concat([wasm,readFileSync('build/vk.json')]));
  if (state.fingerprint && state.fingerprint!==fingerprint) throw Error('Existing deployment differs. Preserve it and start a fresh Testnet state.');
  state.fingerprint=fingerprint;
  const hash = await hasher();
  const upload = await transact('upload',merchant,Operation.uploadContractWasm({wasm}));
  assert.equal(Buffer.from(upload).toString('hex'),sha(wasm));
  const id = await transact('deploy',merchant,Operation.createCustomContract({
    address:new Address(merchant.publicKey()),wasmHash:upload,
    constructorArgs:[vkArg(vk),address(Asset.native().contractId(network)),address(merchant.publicKey())]
  }));
  console.log('Contract',id);
  const read = (fn,...args)=>simulate(merchant.publicKey(),call(id,fn,...args));
  const [index,expiry,root] = await transact('purchase',buyer,call(id,'purchase',address(buyer.publicKey()),scalar(hash(secret))));
  const [leaves,roots]=await read('snapshot');
  assert.equal(leaves[index],hash(hash(secret),expiry));
  assert(roots.includes(root));
  const inputs = {secret,expiry,day:utcDay(),slot:0,service:API_SERVICE};
  const w=witness(hash,leaves,inputs);
  assert(roots.includes(BigInt(w.merkle_root)));
  console.log('Registry and Poseidon match at leaf',index);
  const audit=await prove(w);
  const verify = obj => read('verify_pass',...proofArgs(obj));
  assert.equal(await verify(audit),true);
  console.log('Valid on-chain verification simulation passed');
  const altered = structuredClone(audit);
  altered.publicSignals[4] = String(BigInt(altered.publicSignals[4]) ^ 1n);
  assert.equal(await verify(altered),false);
  console.log('Altered public signal rejected');
  assert.equal(await verify(await alternate(w)),false);
  console.log('Independent proving key rejected');
  const demo=await prove(witness(hash,leaves,{...inputs,service:DEMO_SERVICE}));
  const demoArgs=proofArgs(demo);
  assert.equal(await transact('demo'+inputs.day,merchant,call(id,'redeem_demo',...demoArgs)),true);
  assert.equal(await read('redeem_demo',...demoArgs),false);
  console.log('Demo redemption confirmed and replay rejected');
  const evidence={network:'Testnet',contract:id,merchant:merchant.publicKey(),wasm:sha(wasm),vk:sha(readFileSync('build/vk.json')),transactions:txs,day:inputs.day};
  writeFileSync('docs/verification_key.json',readFileSync('build/vk.json'));
  save('docs/testnet.json',evidence);
  console.log('Saved public Testnet receipts');
}
main().then(()=>process.exit(0)).catch(err=>{console.error(err.message.slice(0,1600));process.exit(1)});
