// Optional loopback sandbox. Builds only the Vault screen, with a synthetic
// pass shared by all practice senders. Never exposes a real wallet or fixture.
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {build} from 'esbuild';
import {localSample} from './sample.mjs';
import {groupCode,rosterMask} from '../src/sponsorship.mjs';
import {openGate,deployedPolicy} from '../src/redemption.mjs';
import {createHandler} from '../src/handler.mjs';

const port=Number(process.env.VAULT_PORT||4174);
const origin='http://127.0.0.1:'+port;
const {secret,expiry,leaves,roots}=await localSample(4);
const contract='practice-'+randomBytes(12).toString('hex');
const snapshot=async()=>[leaves,roots];
const gate=openGate(':memory:',{contract,vk:deployedPolicy().vk,snapshot});
const handler=createHandler({gate,snapshot,model:{ready:false}});
const group=await groupCode({id:randomBytes(32).toString('hex'),mask:rosterMask([0,1,2]),until:expiry},contract);
const shell=readFileSync('build/site/index.html','utf8');
const html=shell.slice(0,shell.indexOf('<body>')).replace('/app.js','/practice.js').replace('HushQuota · Private AI','HushVault · Local practice')+
  `<body><main class="wrap"><div class="sp-card"><h2>Local practice</h2>
  <p>Fictional group and pass. All practice senders share five slots. Nothing goes to Stellar or the live site.</p>
  <p>Open <a class="link" href="/?recipient" target="_blank" rel="noreferrer">My inbox in another tab</a> or visit this address in a second browser profile.
  The group code is filled in. Use a throwaway inbox password, then copy your invitation and fingerprint to the sender tab.</p>
  <p>Practice resets when this server stops. Only use made-up messages.</p></div>`+
  readFileSync('web/inbox.html','utf8').replace('id="vault" hidden','id="vault"')
    .replace('href="#privacy"','href="#hv-limits"').replace('class="hv-notes"','class="hv-notes" id="hv-limits"')
    .replace('<a href="#sponsors">Sponsors</a>','the practice sponsor')+'</main></body></html>';
const {outputFiles}=await build({stdin:{resolveDir:process.cwd(),contents:`
  import {setupVault} from './web/inbox.js';
  import {hasher} from './src/pass.mjs';
  import {matchUsage} from './src/usage.mjs';
  import {createIcons,LockKeyhole,ShieldCheck,PenLine} from 'lucide';
  const contract=${JSON.stringify(contract)},pass={secret:${JSON.stringify(String(secret))},expiry:${expiry}};
  document.getElementById('hv-group').defaultValue=${JSON.stringify(group)};
  const get=async path=>(await fetch('/api/'+path,{cache:'no-store'})).json();
  let hashing,working=false;
  const getHash=()=>hashing??=hasher();
  const syncUsage=async()=>pass.usage=await matchUsage(await getHash(),pass.secret,await get('usage'));
  const vault=setupVault({contract,storageKey:contract,activePass:()=>pass,working:()=>working,setBusy:x=>working=x,
    snapshot:()=>get('snapshot'),getHash,syncUsage,withPassLock:fn=>fn(),update:()=>vault.render(),
    saveFile(raw,name){
      const a=document.createElement('a');
      a.href=URL.createObjectURL(new Blob([raw],{type:'application/json'}));
      a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
    }});
  createIcons({icons:{LockKeyhole,ShieldCheck,PenLine}});
  if(location.search==='?recipient')document.getElementById('hv-recipient').click();
  await syncUsage();vault.render();
  window.addEventListener('focus',async()=>{if(!working){await syncUsage();vault.render()}});
`},write:false,bundle:true,format:'esm',minify:true,platform:'browser',
  alias:{circomlibjs:'./node_modules/circomlibjs/src/poseidon_wasm.js'}});

const files=new Set(['/api/vault','/api/usage','/api/snapshot','/style.css','/sponsors.css','/guide.css','/inbox.css',
  '/snark.js','/pass.wasm','/pass.zkey','/mark.svg','/manrope.woff2','/space.woff2']);
createServer((req,res)=>{
  if(req.headers.host!=='127.0.0.1:'+port||req.headers.origin&&req.headers.origin!==origin){
    res.writeHead(403);res.end();return;
  }
  const path=req.url.split('?')[0];
  if(files.has(path))return handler(req,res);
  if(req.method!=='GET'||!['/','/practice.js'].includes(path)){res.writeHead(404);res.end();return}
  res.writeHead(200,{'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',
    'Content-Security-Policy':"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'",
    'Content-Type':path==='/'?'text/html; charset=utf-8':'text/javascript; charset=utf-8'});
  res.end(path==='/'?html:outputFiles[0].contents);
}).listen(port,'127.0.0.1',()=>console.log('Local Vault practice',origin));
