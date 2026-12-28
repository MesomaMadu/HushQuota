import {Keypair,Networks,TransactionBuilder} from '@stellar/stellar-sdk';

export async function mockVarial(context,wallet){
  await context.exposeFunction('signFixture',(xdr,scenario)=>{
    const tx=TransactionBuilder.fromXdr(xdr,Networks.TESTNET);
    tx.sign(scenario==='wrong-signer'?Keypair.random():wallet);
    return tx.toXdr();
  });
  await context.addInitScript(({address,networkPassphrase})=>{
    window.scenario='missing';
    window.calls=[];
    window.addEventListener('message',async({data})=>{
      if(data?.source!=='FREIGHTER_EXTERNAL_MSG_REQUEST')return;
      const {type,messageId,transactionXdr}=data;
      const mode=window.scenario;
      window.calls.push(type);
      if(mode==='missing')return;
      const reply={source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:messageId};
      if(type==='REQUEST_CONNECTION_STATUS')reply.isConnected=true;
      if(type==='REQUEST_PUBLIC_KEY')reply.publicKey=mode==='switched'?'':address;
      if(type==='REQUEST_ACCESS'){
        if(mode==='denied')reply.apiError={message:'Rejected'};
        else reply.publicKey=address;
      }
      if(type==='REQUEST_NETWORK_DETAILS')reply.networkDetails={
        network:'TESTNET',networkPassphrase:mode==='wrong-network'?'other network':networkPassphrase};
      if(type==='SUBMIT_TRANSACTION'){
        if(mode==='cancel')reply.apiError={message:'cancelled'};
        else{
          if(data.accountToSign!==address||data.networkPassphrase!==networkPassphrase)throw Error('Bad signing request');
          reply.signedTransaction=await window.signFixture(transactionXdr,mode);
          reply.signerAddress=address;
        }
      }
      window.postMessage(reply,location.origin);
    });
  },{address:wallet.publicKey(),networkPassphrase:Networks.TESTNET});
}
