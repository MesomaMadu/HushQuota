import {createHandler} from './handler.mjs';
import {privateStore,hostedGate,carryover} from './hosted-gate.mjs';
import {deployedPolicy} from './redemption.mjs';

// Only Vercel-provided hostnames and the explicitly chosen production alias.
// No wildcards or trust in a client-provided forwarded host.
export function deploymentHosts(env){
  const production=env.VERCEL_ENV==='production';
  return [env.VERCEL_URL,env.VERCEL_BRANCH_URL,production&&env.VERCEL_PROJECT_PRODUCTION_URL,
    production&&'hushquota.vercel.app'].filter(name=>typeof name==='string'&&/^[a-z0-9][a-z0-9.-]+$/i.test(name));
}

export function hosted(route,{model={ready:true},demoCheck}={}){
  const policy=deployedPolicy();
  const production=process.env.VERCEL_ENV==='production';
  const prefix=production?'production':'preview';
  const gate=hostedGate(policy,privateStore('hushquota/'+prefix+'/sessions-v1.sqlite'),
    production?carryover(process.env.HUSHQUOTA_MIGRATED_USAGE):null,
    (method,stage,kind)=>console.error('Quota operation failed',method,stage,kind));
  const handler=createHandler({gate,model,demoCheck,snapshot:policy.snapshot,
    hosted:{route,hosts:deploymentHosts(process.env)}});
  // Bound bursts per warm instance, without storing IP addresses or cookies.
  const limit=({chat:36,redeem:30,vault:30,'demo-check':12,usage:120,snapshot:90})[route]??45;
  let start=0,requests=0;
  return (req,res)=>{
    const now=Date.now();
    if(now-start>=60000){start=now;requests=0}
    if(++requests>limit){
      res.writeHead(429,{'Cache-Control':'no-store','Content-Type':'application/json','Retry-After':'60'});
      res.end(JSON.stringify({error:'The demo is busy. Please retry in a minute.'}));
      return;
    }
    return handler(req,res);
  };
}
