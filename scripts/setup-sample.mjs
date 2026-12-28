// Optional, explicit Testnet action for a standalone judge installation.
// Never imported by the HTTP API. The normal startup and six checks are read-only.
import {Keypair} from '@stellar/stellar-sdk';
import {randomBytes} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
import {hasher} from '../src/pass.mjs';
import {address,call,network,scalar,send,server} from '../src/stellar.mjs';
import {deployedPolicy} from '../src/redemption.mjs';
import {fixtureFile,purchaseFile,testnetSample} from './sample.mjs';

async function main(){
  const {contract}=JSON.parse(readFileSync('docs/testnet.json','utf8'));
  const policy=deployedPolicy();
  const info=await server.getNetwork();
  if(info.passphrase!==network)throw Error('Expected Stellar Testnet. Stopping.');
  if(fixtureFile()){
    if(await testnetSample(policy)){
      console.log('An active sample is already present. No new payment.');
      return;
    }
    throw Error('A sample file already exists but no active entry was found. Check its receipt before any new purchase.');
  }
  if(!process.argv.includes('--buy-with-testnet-xlm')){
    console.log('No sample is configured. The app can run its local checks without a payment.');
    console.log('To buy one disposable sample with free Testnet XLM, run npm run sample:testnet.');
    return;
  }
  // Keep only a disposable pass, never a wallet seed or a browser backup.
  mkdirSync('.local',{recursive:true});
  const wallet=Keypair.random(),buyer=wallet.publicKey();
  const hash=await hasher(),secret=randomBytes(31).toString('hex');
  const response=await fetch('https://friendbot.stellar.org/?addr='+buyer,{signal:AbortSignal.timeout(30000)});
  if(!response.ok)throw Error('Testnet funding failed. No pass payment was submitted.');
  let funded=false;
  for(let attempt=0;attempt<8&&!funded;attempt++){
    try{await server.getAccount(buyer);funded=true}catch{await wait(1500)}
  }
  if(!funded)throw Error('Funded account not visible yet. No pass payment was submitted.');
  const op=call(contract,'purchase',address(buyer),scalar(hash(BigInt('0x'+secret))));
  await send(wallet,op,transaction=>{
    // Record the signed transaction ID first. An ambiguous response must
    // never turn into an automatic second payment.
    writeFileSync(purchaseFile,JSON.stringify({contract,transaction,secret}),{flag:'wx',mode:0o600});
    console.log('Testnet receipt https://stellar.expert/explorer/testnet/tx/'+transaction);
  });
  if(!await testnetSample(policy))throw Error('Sample not visible yet. Check the existing receipt.');
  console.log('Sample ready. Keep .local private. Run npm run test:demo to verify it.');
}

try{await main()}catch(error){console.error(error.message);process.exitCode=1}
