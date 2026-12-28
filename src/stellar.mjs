import {Address, Contract, Networks, TransactionBuilder, nativeToScVal as sc, rpc, scValToNative} from '@stellar/stellar-sdk';
import {canonical} from './pass.mjs';

export const network = Networks.TESTNET;
export const server = new rpc.Server('https://soroban-testnet.stellar.org',{timeout:15000});
export const address = id => new Address(id).toScVal();
export const scalar = n => sc(BigInt(n), {type:'u256'});
const word = n => {
  if (!/^(0|[1-9][0-9]{0,77})$/.test(n) || BigInt(n) >= 1n<<256n) throw Error('Invalid coordinate');
  return Buffer.from(BigInt(n).toString(16).padStart(64,'0'),'hex');
};
const g1 = ([x,y,z]) => {
  if (z !== '1') throw Error('Expected affine G1');
  return Buffer.concat([word(x), word(y)]);
};
// snarkjs supplies [real, imaginary]. Soroban expects c1 || c0 for X and Y.
const g2 = ([x,y,z]) => {
  if (z[0] !== '1' || z[1] !== '0') throw Error('Expected affine G2');
  return Buffer.concat([word(x[1]),word(x[0]),word(y[1]),word(y[0])]);
};
// Soroban struct field names are symbols, not ScString values.
function struct(fields) {
  const type = Object.fromEntries(Object.keys(fields).map(k=>[k,['symbol',null]]));
  return sc(fields,{type});
}
export function vkArg(vk) {
  if (vk.curve !== 'bn128' || vk.protocol !== 'groth16' || vk.IC.length !== 6) throw Error('Unexpected VK');
  return struct({alpha:g1(vk.vk_alpha_1), beta:g2(vk.vk_beta_2), delta:g2(vk.vk_delta_2), gamma:g2(vk.vk_gamma_2), ic:vk.IC.map(g1)});
}
export function proofArgs({proof:p,publicSignals}) {
  return [struct({a:g1(p.pi_a),b:g2(p.pi_b),c:g1(p.pi_c)}),sc(canonical(publicSignals).map(scalar))];
}
export const call = (id, fn, ...args) => new Contract(id).call(fn,...args);
export async function prepare(source, op) {
  return new TransactionBuilder(await server.getAccount(source),{fee:'1000',networkPassphrase:network})
    .addOperation(op).setTimeout(120).build();
}
export async function simulate(source, op) {
  const result = await server.simulateTransaction(await prepare(source,op));
  if (!rpc.Api.isSimulationSuccess(result)) throw Error(result.error ?? 'Simulation failed');
  return scValToNative(result.result.retval);
}
export async function send(user, op, onSubmit) {
  const tx = await server.prepareTransaction(await prepare(user.publicKey(),op));
  tx.sign(user);
  const hash = Buffer.from(tx.hash()).toString('hex');
  onSubmit(hash);
  const response = await server.sendTransaction(tx);
  if (!['PENDING','DUPLICATE'].includes(response.status)) throw Error('Submission '+response.status+' '+hash);
  return receipt(hash);
}
export async function receipt(hash) {
  const tx = await server.pollTransaction(hash,{attempts:20,sleepStrategy:()=>1500});
  if (tx.status !== 'SUCCESS') throw Error('Transaction '+hash+' '+tx.status);
  return scValToNative(tx.returnValue);
}
