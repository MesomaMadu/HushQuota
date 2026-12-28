import {FIELD,utcDay} from '../src/pass.mjs';
import {CAPACITY,MIN_GROUP,registration,rosterMask,validKey,newReportKey} from '../src/sponsorship.mjs';

const validIndex=n=>Number.isInteger(n)&&n>=0&&n<CAPACITY;
const positive=n=>Number.isSafeInteger(n)&&n>0&&n<=0xffffffff;
const distinct=values=>new Set(values).size===values.length;

// This device records public purchase receipts and secret read keys for
// aggregate totals. Recipient pass secrets and wallet keys never enter it.
export function parseBook(raw,contract){
  if(raw===null)return {version:1,contract,receipts:[],groups:[]};
  try{
    const {version,contract:target,receipts,groups}=JSON.parse(raw);
    if(version!==1||target!==contract||!Array.isArray(receipts)||receipts.length>CAPACITY||
      !Array.isArray(groups)||groups.length>Math.floor(CAPACITY/MIN_GROUP))throw Error();
    const checked=receipts.map(({tx,commitment,maxTime,index,expiry})=>{
      if(!validKey(tx)||typeof commitment!=='string'||!/^[1-9][0-9]{0,76}$/.test(commitment)||
        BigInt(commitment)>=FIELD||!positive(maxTime))throw Error();
      if(index===null&&expiry===null)return {tx,commitment,maxTime,index,expiry};
      if(!validIndex(index)||!positive(expiry))throw Error();
      return {tx,commitment,maxTime,index,expiry};
    });
    const paid=checked.filter(r=>r.index!==null);
    if(!distinct(checked.map(r=>r.tx))||!distinct(checked.map(r=>r.commitment))||
      !distinct(paid.map(r=>r.index)))throw Error();
    const seen=new Set();
    const reports=groups.map(({key,indices,until})=>{
      if(!validKey(key)||!Array.isArray(indices)||!positive(until))throw Error();
      rosterMask(indices);
      const expiries=indices.map(i=>{
        if(seen.has(i))throw Error();
        seen.add(i);
        return paid.find(r=>r.index===i)?.expiry;
      });
      if(until!==Math.min(...expiries))throw Error();
      return {key,indices,until};
    });
    return {version,contract,receipts:checked,groups:reports};
  }catch{throw Error('Can’t read these sponsor records. Check the file and deployment before funding another pass.')}
}

export function checkFunding(book,hash,leaves,commitment,day=utcDay()){
  if(leaves.length>=CAPACITY)throw Error('This Testnet registry is full. No payment was submitted.');
  const previous=book.receipts.find(r=>r.commitment===commitment);
  if(previous)throw Error(previous.index===null?'Payment is pending. Check the existing transaction first.':
    'This request was already funded. Ask for a new request for each pass.');
  if(registration(hash,leaves,commitment,day))throw Error('This request already has an active pass. No payment is needed.');
}

export function confirmed(receipt,value){
  const index=Number(value[0]),expiry=Number(value[1]);
  if(!validIndex(index)||!positive(expiry))throw Error('Unexpected purchase result. Check the transaction.');
  return {...receipt,index,expiry};
}

export function eligibleReceipts(book,day=utcDay()){
  const used=new Set(book.groups.flatMap(g=>g.indices));
  return book.receipts.filter(r=>r.index!==null&&r.expiry>day&&!used.has(r.index));
}

export function createGroup(book,hash,leaves,day=utcDay()){
  const funded=eligibleReceipts(book,day);
  const indices=funded.map(r=>r.index);
  rosterMask(indices);
  for(const r of funded){
    if(String(hash(r.commitment,r.expiry))!==String(leaves[r.index]))
      throw Error('A purchase hasn’t appeared in this registry. Refresh and try again.');
  }
  return {key:newReportKey(),indices,until:Math.min(...funded.map(r=>r.expiry))};
}

// A lost network response is ambiguous. Never retry a signed payment here.
// A release only removes a pending record after definitive failure or after
// the transaction window has closed on the ledger and the pass is absent.
export function reconcile(receipt,status,hash,leaves,day=utcDay()){
  if(receipt.index!==null)return receipt;
  if(status.status==='SUCCESS'){
    const result=confirmed(receipt,status.value);
    if(String(hash(result.commitment,result.expiry))!==String(leaves[result.index]))
      throw Error('Waiting for the registry to catch up. Check again shortly.');
    return result;
  }
  if(status.status==='FAILED')return null;
  if(status.status==='NOT_FOUND'&&status.latest>receipt.maxTime){
    const existing=registration(hash,leaves,receipt.commitment,day);
    if(!existing)return null;
    throw Error('A pass exists but the transaction is unavailable. Check the receipt before doing anything else.');
  }
  throw Error('Still waiting for Stellar. Check again shortly. No payment was repeated.');
}
