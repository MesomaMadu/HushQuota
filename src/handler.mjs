import {readFileSync} from 'node:fs';
import {usableReply} from './replies.mjs';
import {validKey} from './sponsorship.mjs';
import {exact,validPolicy} from './inbox.mjs';

const files=new Map(Object.entries({
  'inbox.css':'text/css','sponsors.css':'text/css','guide.css':'text/css','test-report':'application/json','sponsor-simulation':'application/json',
  'contract.rs':'text/plain; charset=utf-8','pass_check.circom':'text/plain; charset=utf-8',
  'verification-key.json':'application/json',
  'landing.html':'text/html; charset=utf-8','landing.css':'text/css','landing.js':'text/javascript',
  'inter.woff2':'font/woff2','sky.png':'image/png',
  'index.html':'text/html; charset=utf-8','style.css':'text/css','app.js':'text/javascript',
  'client.js':'text/javascript','snark.js':'text/javascript','poseidon.js':'text/javascript','mark.svg':'image/svg+xml',
  'manrope.woff2':'font/woff2','space.woff2':'font/woff2','pass.wasm':'application/wasm',
  'pass.zkey':'application/octet-stream','rules':'text/plain; charset=utf-8','receipts':'application/json'
}));
const guard=(condition,status,message)=>{if(!condition)throw Object.assign(Error(message),{status})};
async function read(req){
  guard(req.headers['content-type']?.split(';')[0]==='application/json',415,'Send JSON');
  guard(Number(req.headers['content-length']||0)<=20000,413,'Request too large');
  const parts=[];
  let length=0;
  for await(const chunk of req.iterator({destroyOnReturn:false})){
    length+=chunk.length;
    if(length>20000){req.resume();guard(false,413,'Request too large')}
    parts.push(chunk);
  }
  try {return JSON.parse(Buffer.concat(parts))} catch {guard(false,400,'Invalid JSON')}
}
function allowedProof(p){
  const coordinate=x=>typeof x==='string' && /^(0|[1-9][0-9]{0,76})$/.test(x);
  const point=(value,check)=>Array.isArray(value)&&value.length===3&&value.every(check);
  return p?.protocol==='groth16' && p.curve==='bn128' && point(p.pi_a,coordinate)
    &&point(p.pi_c,coordinate)&&point(p.pi_b,pair=>Array.isArray(pair)&&pair.length===2&&pair.every(coordinate))
    &&Object.keys(p).every(key=>['protocol','curve','pi_a','pi_b','pi_c'].includes(key));
}

export function createHandler({gate,snapshot,model,demoCheck,hosted}){
  // In production the route is fixed by the function entrypoint, never a query parameter.
  const hosts=hosted&&new Set(hosted.hosts.filter(Boolean));
  let busy=false,verifying=0;
  return async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Content-Security-Policy',[
      "default-src 'self'","script-src 'self' 'wasm-unsafe-eval'","worker-src 'self' blob:",
      "connect-src 'self' https://soroban-testnet.stellar.org https://friendbot.stellar.org",
      "frame-ancestors 'none'","base-uri 'none'","object-src 'none'","form-action 'self'"
    ].join('; '));
    const json=(status,data)=>{
      res.writeHead(status,{'Content-Type':'application/json'});
      res.end(JSON.stringify(data,(_,v)=>typeof v==='bigint'?String(v):v));
    };
    try {
      const host=req.headers.host;
      if(hosted){
        guard(hosts.has(host),403,'Unexpected host');
        guard(!req.headers.origin||req.headers.origin==='https://'+host,403,'Unexpected origin');
      }else{
        guard(['localhost','127.0.0.1'].includes(host?.split(':')[0]),403,'Local requests only');
        guard(!req.headers.origin||req.headers.origin==='http://'+host,403,'Unexpected origin');
      }
      const path=hosted?'/api/'+hosted.route:req.url.split('?')[0];
      const file=path==='/'?'landing.html':path==='/app'?'index.html':path.slice(1);
      if(!hosted&&req.method==='GET'&&files.has(file)){
        // Refresh cached resources only. Never clear pass storage or spent tags.
        if(path==='/app'&&new URLSearchParams(req.url.split('?')[1]).get('fresh')==='1')
          res.setHeader('Clear-Site-Data','"cache"');
        const bytes=readFileSync('build/site/'+file);
        res.writeHead(200,{'Content-Type':files.get(file)});res.end(bytes);return;
      }
      if(req.method==='GET'&&file==='api/snapshot'){
        const [leaves,roots]=await snapshot();return json(200,{leaves,roots});
      }
      if(req.method==='GET'&&file==='api/usage')return json(200,await gate.usage());
      if(req.method==='GET'&&(file==='api/health'||(hosted&&file==='api/chat'))){
        if(model.prepare)await model.prepare();
        return json(200,{ready:!!model.ready,model:model.label});
      }
      guard(req.method==='POST',404,'Not found');
      const data=await read(req);
      guard(data && typeof data==='object',400,'Invalid request');
      if(file==='api/demo-check'){
        guard(demoCheck,503,'This host has no sample verifier. See the recorded Testnet receipts.');
        guard(!Array.isArray(data)&&!Object.keys(data).length,400,'The sample check takes no inputs.');
        const report=await demoCheck();
        return json(report.error?503:200,report);
      }
      if(file==='api/sponsor/totals'){
        const key=/^Bearer ([0-9a-f]{64})$/.exec(req.headers.authorization||'')?.[1];
        guard(key,401,'A sponsor read key is required.');
        guard(Object.keys(data).length===2&&validKey(data.mask)&&Number.isSafeInteger(data.until)
          &&data.until>0&&data.until<=0xffffffff,400,'Invalid group.');
        return json(200,await gate.completedDays(key,data));
      }
      if(file==='api/vault'){
        if(data.action==='read'){
          const key=/^Bearer ([0-9a-f]{64})$/.exec(req.headers.authorization||'')?.[1];
          guard(key,401,'An inbox read key is required.');
          guard(exact(data,['action','policy'])&&validPolicy(data.policy),400,'Invalid inbox.');
          return json(200,await gate.readInbox(data.policy,key));
        }
        if(data.action==='receipt'){
          guard(exact(data,['action','receipt'])&&validKey(data.receipt),400,'Invalid receipt.');
          return json(200,await gate.receipt(data.receipt));
        }
        guard(data.action==='send'&&allowedProof(data.proof)&&allowedProof(data.membership)&&
          Array.isArray(data.publicSignals),400,'Both pass and group proofs are required.');
        guard(verifying<2,429,'Verifier is busy. Try again.');
        verifying++;
        try{return json(200,await gate.submit(data))}
        catch(e){
          if(e.message==='Already redeemed')return json(409,{error:'Slot already spent. No other slot was tried.'});
          if(/Invalid proof|canonical|policy|Unknown registry|Day changed/.test(e.message))
            return json(403,{error:'Pass or group check failed. Check your invitation and expiry.'});
          if(e.vaultError)throw e;
          return json(503,{error:'Delivery uncertain. Check your receipt before sending again.'});
        }finally{verifying--}
      }
      if(file==='api/redeem'){
        guard(model.ready,503,'The AI model is still loading. Please try again shortly.');
        const report=data.report;
        if(report!==undefined)guard(report&&Object.keys(report).length===4&&validKey(report.id)
          &&validKey(report.mask)&&Number.isSafeInteger(report.until)&&allowedProof(report.proof),400,'Malformed group proof');
        guard(allowedProof(data.proof)&&Array.isArray(data.publicSignals)&&
          Object.keys(data).length===(report===undefined?2:3),400,'Malformed proof');
        guard(verifying<2,429,'Verifier is busy. Try again.');
        verifying++;
        try{return json(200,await gate.redeem(data))}
        catch(e){
          if(e.message==='Already redeemed')return json(409,{error:'Already redeemed'});
          if(e.message==='Invalid group policy or proof')
            return json(403,{error:'Group proof failed. Review the code or turn off reporting in Sponsors. No session was spent.'});
          if(/Invalid proof|canonical|policy|Unknown registry|Day changed/.test(e.message))
            return json(403,{error:'Proof or policy check failed. Refresh your proof.'});
          if(e.quotaStage)return json(503,{error:e.quotaStage==='commit'?
            'Couldn’t confirm the session. Check your balance before trying again.':
            'Your balance is unavailable. Please try again shortly.'});
          return json(503,{error:'Unable to verify against Testnet. Try again.'});
        } finally{verifying--}
      }
      guard(file==='api/chat',404,'Not found');
      const {message,history=[]}=data;
      guard(typeof message==='string'&&message.trim()&&message.length<=1600,400,'Enter up to 1,600 characters');
      guard(Array.isArray(history)&&history.length<=2&&history.every(item=>typeof item?.question==='string'&&
        item.question.length<=1600&&typeof item.reply==='string'&&item.reply.length<=2200),400,'Invalid conversation');
      guard(model.ready,503,'AI model unavailable');
      guard(!busy,429,'The model is busy. Try again.');
      const token=/^Bearer ([\w-]{43})$/.exec(req.headers.authorization||'')?.[1];
      guard(token,401,'Session ended. Start another session.');
      busy=true;
      try{
        guard(await gate.consume(token),401,'Session ended. Start another session.');
      }catch(error){busy=false;throw error}
      const cancel=new AbortController();
      const abort=()=>cancel.abort();
      res.once('close',abort);
      try {
        const reply=await model.run(message,history,cancel.signal);
        guard(!res.destroyed&&usableReply(reply),503,'Incomplete response from local AI');
        return json(200,{reply});
      } catch {
        await gate.refund(token);
        if(!res.destroyed)return json(503,{error:'The AI couldn’t finish a clear answer. Your message credit was restored. Try a shorter request.'});
      } finally {res.off('close',abort);busy=false}
    }catch(e){
      if(res.destroyed||res.writableEnded)return;
      if(e.status===413)res.setHeader('Connection','close');
      json(e.status||503,{error:e.status?e.message:'Service temporarily unavailable. Try again.'});
    }
  };
}
