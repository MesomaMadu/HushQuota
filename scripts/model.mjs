import {existsSync,statSync,mkdirSync,createWriteStream,renameSync} from 'node:fs';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {setTimeout as wait} from 'node:timers/promises';
import {selectedWeights,verifyModel} from '../src/weights.mjs';

const requested=process.argv.includes('--small')?'small':process.argv.includes('--standard')?'standard':process.env.HUSHQUOTA_MODEL||'standard';
const artifact=selectedWeights(requested);
const {path,bytes,url,label}=artifact;
mkdirSync('.local',{recursive:true});
if(!existsSync(path)){
  const partial=path+'.partial';
  let failures=0;
  while(true){
    const start=existsSync(partial)?statSync(partial).size:0;
    if(start>=bytes)break;
    // A slow but progressing transfer is fine. Restart only stalled streams
    // and accept a resumed response only at the exact next byte.
    const stop=new AbortController();
    const timer=setTimeout(()=>stop.abort(),120000);
    try{
      console.log('Fetching',label,'from byte',start,'of',bytes);
      const response=await fetch(url,{headers:start?{Range:'bytes='+start+'-'}:{},signal:stop.signal});
      if(start?response.status!==206||response.headers.get('content-range')!=='bytes '+start+'-'+(bytes-1)+'/'+bytes:response.status!==200)
        throw Error('Unexpected model download response '+response.status);
      const stream=Readable.fromWeb(response.body);
      let received=start,last=start;
      stream.on('data',chunk=>{
        timer.refresh();
        received+=chunk.length;
        if(received-last>=64*1024*1024){
          console.log(label,Math.floor(100*received/bytes)+'%');
          last=received;
        }
      });
      await pipeline(stream,createWriteStream(partial,{flags:existsSync(partial)?'a':'wx'}));
      if(statSync(partial).size!==bytes)throw Error('Incomplete model file');
    }catch(error){
      stop.abort();
      if(++failures>=6)throw error;
      console.warn('Download interrupted. Resuming shortly.');
      await wait(3000);
    }finally{clearTimeout(timer)}
  }
  await verifyModel(artifact,partial);
  if(existsSync(path))throw Error('Another setup has already installed this model.');
  renameSync(partial,path);
}else await verifyModel(artifact);
console.log(label,'checksum verified');
