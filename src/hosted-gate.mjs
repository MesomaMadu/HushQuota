// A tiny private SQLite snapshot for the Testnet demo. Every mutation uses
// the version it read. A concurrent write discards the whole local transaction.
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {createHash} from 'node:crypto';
import {get,head,put,BlobPreconditionFailedError} from '@vercel/blob';
import {openGate} from './redemption.mjs';
import {usageKey} from './usage.mjs';

const maxSize=4*1024*1024;
const magic=Buffer.from('SQLite format 3\0');
const timeout=()=>AbortSignal.timeout(9000);

// Operators need to distinguish a failing RPC from unavailable quota storage.
// Only fixed stages and error classes reach diagnostics. No inputs or raw messages.
export function failureType(error){
  if(error?.message==='Quota store busy')return 'VersionConflict';
  if(error?.message==='No shared quota version')return 'MissingVersion';
  if(error?.message==='Invalid quota database')return 'InvalidDatabase';
  if(error?.message==='Quota store unavailable')return 'UnreadableStore';
  const code=error?.code??error?.cause?.code;
  if(typeof code==='string'&&/^(ERR_SQLITE_ERROR|ERR_INVALID_ARG_TYPE|ERR_INVALID_ARG_VALUE|ENOSPC|EACCES|EROFS|ETIMEDOUT|ECONNRESET|UND_ERR_CONNECT_TIMEOUT)$/.test(code))return code;
  const kind=error?.constructor?.name;
  if(typeof kind==='string'&&/^(Blob[A-Za-z]+Error|SqliteError|TypeError|RangeError|DOMException|AxiosError|ReferenceError)$/.test(kind))return kind;
  return 'Unavailable';
}

// The download uses an HTTP ETag, which can be quoted. Blob's metadata
// supplies the version in the form its conditional write API accepts.
// Compare the opaque values before using the metadata. Never attach a
// newer version to an older snapshot.
const version=value=>typeof value==='string'?value.replace(/^(?:W\/)?"([^"]+)"$/,'$1'):'';
export function privateStore(path,io={get,head,put}){
  const save=async(bytes,etag)=>{
    if(!Buffer.isBuffer(bytes)||bytes.length>maxSize||!bytes.subarray(0,16).equals(magic))throw Error('Invalid quota database');
    await io.put(path,bytes,{access:'private',addRandomSuffix:false,contentType:'application/octet-stream',
      abortSignal:timeout(),...(etag?{ifMatch:etag,allowOverwrite:true}:{allowOverwrite:false})});
  };
  return {
    async read(){
      const result=await io.get(path,{access:'private',useCache:false,abortSignal:timeout()});
      if(result===null)return null;
      if(result.statusCode!==200||!result.blob.etag||result.blob.size>maxSize)throw Error('Quota store unavailable');
      const bytes=Buffer.from(await new Response(result.stream).arrayBuffer());
      if(bytes.length>maxSize||!bytes.subarray(0,16).equals(magic))throw Error('Invalid quota database');
      return {bytes,etag:result.blob.etag};
    },
    initialize:bytes=>save(bytes),
    async commit(bytes,etag){
      if(!etag)throw Error('Missing quota version');
      const current=await io.head(path,{abortSignal:timeout()});
      if(!version(current.etag))throw Error('Missing quota version');
      if(version(current.etag)!==version(etag))return false;
      try{await save(bytes,current.etag);return true}
      catch(error){if(error instanceof BlobPreconditionFailedError)return false;throw error}
    }
  };
}

export function carryover(raw){
  if(!raw)return null;
  const data=JSON.parse(raw);
  if(!Number.isSafeInteger(data.day)||!Array.isArray(data.spent)||!data.spent.every(s=>/^[0-9a-f]{64}$/.test(s)))
    throw Error('Invalid usage import');
  return {day:data.day,spent:new Set(data.spent)};
}

// Import only hashed public usage markers, never the local wallet or session database.
export function hostedGate(policy,store,previous=null,report=()=>{}){
  const clock=policy.clock??Date.now;
  const today=()=>Math.floor(clock()/86400000);
  async function transact(method,...args){
    const dir=await mkdtemp(join(tmpdir(),'hq-'));
    const file=join(dir,'quota.sqlite');
    let stage='read';
    try{
      let image=await store.read();
      if(!image){
        // Only a blank database may be created without a version. Never grant
        // access until we have re-read a committed version from private storage.
        stage='initialize';
        openGate(file,policy).close();
        try{await store.initialize(await readFile(file))}
        catch(error){
          image=await store.read();
          if(!image)throw error;
        }
        image??=await store.read();
      }
      for(let attempt=0;attempt<5;attempt++){
        stage='database';
        if(!image?.etag||!image.bytes?.length)throw Error('No shared quota version');
        await writeFile(file,image.bytes,{mode:0o600});
        const db=openGate(file,policy);
        let result;
        stage='operation';
        try{result=await db[method](...args)}finally{db.close()}
        if(method==='usage'){
          if(previous?.day===result.day)result.spent=[...new Set([...result.spent,...previous.spent])].sort();
          return result;
        }
        if(['completedDays','readInbox','receipt'].includes(method)||(method==='consume'&&!result))return result;
        if(method==='redeem'||method==='submit'){
          const signals=args[0].publicSignals;
          if(Number(signals[1])!==today())throw Error('Day changed during verification');
          if(previous?.day===today()&&previous.spent.has(createHash('sha256').update(usageKey(signals[4])).digest('hex')))
            throw Error('Already redeemed');
        }
        stage='commit';
        if(await store.commit(await readFile(file),image.etag))return result;
        // Only explicit conflicts are safe to retry. An interrupted write
        // may already have been applied, in particular a debit or a refund.
        await wait(30*(attempt+1)+Math.floor(Math.random()*60));
        stage='read';
        image=await store.read();
      }
      stage='commit';
      throw Error('Quota store busy');
    }catch(error){
      if(stage!=='operation'||!/Already redeemed|Invalid proof|canonical|policy|Unknown registry|Day changed/.test(error.message)){
        report(method,stage,failureType(error));
        if(stage!=='operation')error.quotaStage=stage;
      }
      throw error;
    }finally{await rm(dir,{recursive:true,force:true})}
  }
  return {
    usage:()=>transact('usage'),
    completedDays:(key,group)=>transact('completedDays',key,group),
    redeem:proof=>transact('redeem',proof),
    submit:letter=>transact('submit',letter),
    readInbox:(policy,key)=>transact('readInbox',policy,key),
    receipt:id=>transact('receipt',id),
    consume:token=>transact('consume',token),
    refund:token=>transact('refund',token)
  };
}
