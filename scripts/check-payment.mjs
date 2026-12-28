// Public Testnet simulation only. No wallet key, signature or submission.
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {TransactionBuilder} from '@stellar/stellar-sdk';
import {address,call,network,scalar,server,simulate} from '../src/stellar.mjs';
import {deployedPolicy} from '../src/redemption.mjs';
import {hasher,tree,utcDay} from '../src/pass.mjs';
import {CAPACITY,requestCode,parseRequest,registration} from '../src/sponsorship.mjs';
import {freshSecret} from '../web/vault.js';

const {contract,merchant,transactions}=JSON.parse(readFileSync('docs/testnet.json'));
const info=await server.getNetwork();
assert.equal(info.passphrase,network);
const policy=deployedPolicy();
const [hash,[leaves]]=await Promise.all([hasher(),policy.snapshot()]);
assert(leaves.length<CAPACITY,'No remaining Testnet positions.');
const secret=freshSecret();
const code=await requestCode(hash(secret),contract);
const commitment=await parseRequest(code,contract);
assert.equal(registration(hash,leaves,commitment),null);
// The contract disallows self-payment. Read the original public purchase
// receipt to select a funded demo source without accessing any signing key.
const receipt=await server.getTransaction(transactions.purchase);
assert.equal(receipt.status,'SUCCESS','The original Testnet purchase receipt is unavailable at this RPC.');
const buyer=TransactionBuilder.fromXdr(receipt.envelopeXdr,network).source;
assert.notEqual(buyer,merchant);
const [index,expiry,root]=await simulate(buyer,call(contract,'purchase',address(buyer),scalar(commitment)));
assert.equal(index,leaves.length,'The registry changed during simulation. Refresh the snapshot.');
assert.equal(expiry,utcDay()+30);
const simulated=[...leaves,hash(hash(secret),expiry)];
assert.equal(tree(hash,simulated,index).merkle_root,String(root));
assert.deepEqual(registration(hash,simulated,commitment),{index,expiry});
const [after]=await policy.snapshot();
assert.equal(registration(hash,after,commitment),null);
const evidence={
  network:'Stellar Testnet',protocol:info.protocolVersion,contract,
  checkedAt:new Date().toISOString(),mode:'Read-only RPC simulation',
  method:'purchase',submittedTransactions:0,
  registryBefore:leaves.length,registryAfter:after.length,capacity:CAPACITY,
  remaining:CAPACITY-after.length,
  checks:{
    requestDecoded:commitment===String(hash(secret)),
    expectedPosition:index===leaves.length,
    expiryMatches:expiry===utcDay()+30,
    merkleRootMatches:tree(hash,simulated,index).merkle_root===String(root),
    recipientCanFindSimulatedPass:registration(hash,simulated,commitment)?.index===index,
    simulatedPassAbsentFromLedger:registration(hash,after,commitment)===null
  }
};
assert(Object.values(evidence.checks).every(Boolean));
if(process.argv.includes('--record')){
  writeFileSync('docs/sponsor-simulation.json',JSON.stringify(evidence,null,2)+'\n');
}
console.log('Testnet protocol',info.protocolVersion,'passed the read-only request, expiry and registry-root check.');
console.log('Registry positions remaining:',CAPACITY-after.length,'of',CAPACITY,'No payment was signed or submitted.');
