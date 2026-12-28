import {Address,Contract,Keypair,Networks,StrKey,TransactionBuilder,nativeToScVal as sc,rpc,scValToNative} from '@stellar/stellar-sdk';
import {isConnected,requestAccess,getAddress,getNetwork,signTransaction,disconnect} from '@stellar/varial-sdk';

const networkPassphrase=Networks.TESTNET;
const server=new rpc.Server('https://soroban-testnet.stellar.org',{timeout:15000});
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function within(promise,ms,message){
  let timer;
  try{
    return await Promise.race([promise,new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(Error(message)),ms);
    })]);
  }finally{clearTimeout(timer)}
}

// Retry only the read-only handshake. Never repeat a permission or signing prompt.
export async function detectVarial(){
  for(let attempt=0;attempt<2;attempt++){
    try{
      if((await within(isConnected(),3000,'No wallet response')).isConnected)return true;
    }catch{}
    if(!attempt)await wait(250);
  }
  return false;
}
async function checkNetwork(){
  const result=await within(getNetwork(),6000,'Varial didn’t report a network. Unlock it and retry.');
  if(result.error||!result.networkPassphrase)throw Error('Unlock Varial and allow access to this site.');
  if(result.networkPassphrase!==networkPassphrase)throw Error('Switch Varial to Stellar Testnet and try again.');
}
// Only keep the approved account in this page's memory. No wallet access
// is requested on startup, pass unlock, quota refresh or chat.
let approved=null;
export function varialAccount(){return approved}
export async function disconnectVarial(){
  approved=null;
  const result=await within(disconnect(),3000,'Disconnect timed out. Check site permissions in Varial.');
  if(result.error)throw Error('Disconnected locally. Check site permissions in Varial.');
}
async function confirmAccount(addr){
  await checkNetwork();
  const result=await within(getAddress(),5000,'Unlock Varial and reconnect.');
  if(result.error||!result.address||result.address!==addr){
    approved=null;
    throw Error('Varial was locked, disconnected or changed accounts. Reconnect before buying.');
  }
}
export async function connectVarial(progress){
  progress('Looking for Varial…');
  if(!await detectVarial()){
    approved=null;
    throw Error('Varial didn’t respond. Open this page in its browser profile, allow site access and reload.');
  }
  if(approved){
    await confirmAccount(approved.address);
  }else{
    progress('Unlock Varial and approve access in the extension.');
    const {address,error}=await within(requestAccess(),90000,'Access timed out. Close the old Varial prompt and try again.');
    if(error||!address)throw Error('Varial access wasn’t granted. Unlock the wallet and approve this site.');
    if(!StrKey.isValidEd25519PublicKey(address))throw Error('Select a Stellar account in Varial.');
    await checkNetwork();
    approved={address,available:false};
  }
  progress('Checking the account on Stellar Testnet…');
  try{await server.getAccount(approved.address);approved.available=true}
  catch{approved.available=false}
  return approved;
}
async function varialWallet(progress){
  const {address:addr}=approved||await connectVarial(progress);
  await confirmAccount(addr);
  return {addr,async sign(tx){
    await confirmAccount(addr);
    const result=await within(signTransaction(tx.toXdr(),{networkPassphrase,address:addr}),90000,
      'Signing timed out. Close the old Varial prompt before retrying.');
    if(result.error||!result.signedTxXdr)throw Error('Varial did not approve the signature.');
    const signed=TransactionBuilder.fromXdr(result.signedTxXdr,networkPassphrase);
    const signer=Keypair.fromPublicKey(addr);
    const expected=tx.hash();
    if((result.signerAddress&&result.signerAddress!==addr)||
        !signed.hash().every((byte,index)=>byte===expected[index])||
        !signed.signatures.some(s=>signer.verify(expected,s.signature)))
      throw Error('Varial returned a different account, transaction or signature. Check the selected account.');
    return signed;
  }};
}
async function demoWallet(progress){
  progress('Funding a disposable Testnet wallet…');
  const kp=Keypair.random();
  const addr=kp.publicKey();
  const res=await fetch('https://friendbot.stellar.org/?addr='+addr,{credentials:'omit',signal:AbortSignal.timeout(25000)});
  if(!res.ok)throw Error('Friendbot is unavailable. Try again or use a funded Varial Testnet wallet.');
  return {addr,sign:async tx=>{tx.sign(kp);return tx}};
}
// Reconcile an uncertain sponsor payment without signing or submitting again.
export async function purchaseStatus(tx){
  const result=await server.getTransaction(tx);
  if(result.status==='SUCCESS')return {status:'SUCCESS',value:scValToNative(result.returnValue)};
  return {status:result.status,latest:Number(result.latestLedgerCloseTime)};
}
export async function buy({contract,commitment,type,progress,onSigned}){
  async function purchase({addr,sign}){
    progress('Preparing a 1 XLM Testnet purchase…');
    let account;
    for(let i=0;i<(type==='demo'?8:1)&&!account;i++){
      try{account=await server.getAccount(addr)}catch{if(type==='demo')await wait(1500)}
    }
    if(!account)throw Error('The Testnet wallet is unavailable. Check its balance and your connection.');
    const op=new Contract(contract).call('purchase',new Address(addr).toScVal(),sc(commitment,{type:'u256'}));
    const tx=await server.prepareTransaction(new TransactionBuilder(account,{fee:'1000',networkPassphrase})
      .addOperation(op).setTimeout(120).build());
    progress(type==='demo'?'Signing locally…':'Approve the purchase in Varial.');
    const signed=await sign(tx);
    const id=Array.from(signed.hash(),x=>x.toString(16).padStart(2,'0')).join('');
    await onSigned(id,Number(signed.timeBounds?.maxTime));
    progress('Confirming on Stellar Testnet…');
    const submitted=await server.sendTransaction(signed);
    if(!['PENDING','DUPLICATE'].includes(submitted.status))throw Error('Submission status '+submitted.status);
    const r=await server.pollTransaction(id,{attempts:22,sleepStrategy:()=>1600});
    if(r.status!=='SUCCESS')throw Error('Payment status '+r.status);
    return scValToNative(r.returnValue);
  }
  if(type==='varial')return purchase(await varialWallet(progress));
  if(type!=='demo')throw Error('Select a supported wallet.');
  return purchase(await demoWallet(progress));
}
