import {createIcons,PanelsTopLeft,ShieldCheck,CodeXml,CircleHelp,Ticket,ArrowUpRight,RotateCcw,
  MessagesSquare,Clock3,MessageSquare,Trash2,Lightbulb,Sparkles,PenLine,ArrowUp,LockKeyhole,X,Blocks,Wallet,Copy,Play,EyeOff} from 'lucide';
import {artwork} from './art.js';
import {setupEvidence,checkModel,showTrace,clearTrace} from './evidence.js';
import {renderReply} from './reply.js';
import {buy,detectVarial,connectVarial,disconnectVarial,varialAccount} from './wallet.js';
import {matchUsage} from '../src/usage.mjs';
import {freshSecret,seal,unlock} from './vault.js';
import {PrivateDraft,showLocalDetails} from './private-draft.js';
import {hasher,utcDay,witness,SLOTS,API_SERVICE,findExpiry} from '../src/pass.mjs';
import {redeem,ask} from './client.js';
import {requestCode,rosterLeaves} from '../src/sponsorship.mjs';
import {setupSponsors,codeField} from './sponsors.js';
import {setupVault} from './inbox.js';
const $=id=>document.getElementById(id);
const contract=__CONTRACT__;
const onDevice=['localhost','127.0.0.1'].includes(location.hostname);
const query=new URLSearchParams(location.search);
const testing=query.get('fresh')==='1'||query.get('test')==='1';
const storageKey='hushquota:'+contract+(testing?':test':'');
// The developer demo keeps the original Main pass in place, including old backups.
// Entering it never replaces the choice between Varial and Sponsored.
const demoKey=storageKey;
const varialKey=storageKey+':varial';
const sponsoredKey=storageKey+':sponsored';
const selectedKey=storageKey+':selected';
const demoOpenKey=storageKey+':demoOpen';
const workspaceKey=()=>sessionStorage.getItem(selectedKey)==='sponsored'?sponsoredKey:varialKey;
let key=sessionStorage.getItem(demoOpenKey)==='1'?demoKey:workspaceKey();
const isDemo=()=>key===demoKey;
const demoIntro=$('demo-info').textContent;
const isSponsored=()=>key===sponsoredKey;
const isVarial=()=>key===varialKey;
$('test-mode').hidden=!testing;
if(query.get('fresh')==='1')window.history.replaceState(null,'','/app?test=1'+location.hash);
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
function enter(el,y=12,duration=370,delay=0){
  if(reduced.matches||!el.animate)return;
  el.animate([{opacity:0,transform:'translateY('+y+'px)'},{opacity:1,transform:'none'}],
    {duration,delay,fill:'backwards',easing:'cubic-bezier(.19,.72,.23,1)'});
}
const explorer='https://stellar.expert/explorer/testnet/';
const labels={};
const modal=$('modal');
const privateDraft=new PrivateDraft();
let current=null,session=null,history=[],guard=true,busy=false,locked=false;
let hashPromise;
const getHash=()=>hashPromise??=hasher().catch(()=>{
  hashPromise=null;
  throw Error('Couldn’t load the pass tools. Refresh the page and try again.');
});
const box=()=>localStorage.getItem(key);
// Derive the five candidate tags locally. Only spent slots are counted, even
// if another device redeemed them out of order or the backup was re-encrypted.
async function syncUsage(pass){
  if(pass.pending)return pass.pending;
  pass.pending=(async()=>{
    const [hash,r]=await Promise.all([getHash(),fetch('/api/usage',{
      credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(12000)
    })]);
    if(!r.ok)throw Error('Usage unavailable');
    const usage=await matchUsage(hash,pass.secret,await r.json());
    if(usage.day!==utcDay())throw Error('The UTC day changed. Check the device clock and retry.');
    pass.usage=usage;
    return usage;
  })();
  try{return await pass.pending}
  catch(e){
    pass.usage=null;
    throw Error('Couldn’t check today’s sessions. Check your connection and device clock, then retry.');
  }finally{pass.pending=null}
}
async function refreshUsage(){
  const pass=current;
  if(!pass||busy||locked||document.hidden||pass.expiry<=utcDay())return;
  try{await syncUsage(pass)}catch{}
  if(current===pass)update();
}
function withPassLock(fn){
  if(!navigator.locks)return fn();
  return navigator.locks.request(storageKey,{ifAvailable:true},lock=>{
    if(!lock)throw Error('Another tab is using this pass. Wait for it to finish.');
    return fn();
  });
}
const notice=s=>$('notice').textContent=s;
const icons=()=>createIcons({icons:{PanelsTopLeft,ShieldCheck,CodeXml,CircleHelp,Ticket,ArrowUpRight,RotateCcw,
  MessagesSquare,Clock3,MessageSquare,Trash2,Lightbulb,Sparkles,PenLine,ArrowUp,LockKeyhole,X,Blocks,Wallet,Copy,Play,EyeOff}});
function label(id,text){
  const el=$(id);
  labels[id]??=Array.from(el.childNodes).find(node=>node.nodeType===3&&node.nodeValue.trim());
  labels[id].nodeValue=text;
}
function route(){
  const page=['developers','privacy','guide','sponsors','vault'].includes(location.hash.slice(1))?location.hash.slice(1):'workspace';
  const changed=$(page).hidden;
  for(const section of document.querySelectorAll('main>section'))section.hidden=section.id!==page;
  if(changed){
    window.scrollTo(0,0);
    enter($(page),13,410);
    if(page==='workspace')requestAnimationFrame(()=>followThread(true));
  }
  for(const link of document.querySelectorAll('nav a'))link.classList.toggle('active',link.hash==='#'+page);
  if(page==='developers')checkModel();
  vault.route(page==='vault');
  if(page==='sponsors'){sponsors.renderRecords();sponsors.renderAccess()}
  if(location.hash==='#wallet'&&!modal.open&&!busy)walletDialog();
}
function update(){
  if(current&&current.expiry<=utcDay()){
    current=session=null;
    clearChat();
    notice('Your pass expired. Save your backup, then use the other pass or remove this one in Privacy.');
  }
  if(current?.report?.until<=utcDay())delete current.report;
  const active=!!current;
  const saved=!!box();
  if(session&&(!busy&&session.expires<=Date.now()||!session.left)){session=null;history=[]}
  $('badge').textContent=active?'ACTIVE':saved?'LOCKED':'30 DAYS';
  const usage=active&&current.usage?.day===utcDay()?current.usage:null;
  const available=usage?SLOTS-usage.slots.size:saved?'?':SLOTS;
  $('ticket-number').innerHTML=available+'<span> / '+(saved?SLOTS:'day')+'</span>';
  $('allowance').textContent=usage?'Sessions left today':active?'Usage unavailable':saved?'Unlock to check sessions':'Private AI sessions';
  const reset=new Date((utcDay()+1)*86400000).toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'});
  $('reset-time').textContent='Resets at '+reset+' local · 00:00 UTC';
  $('pass-picker').hidden=isDemo();
  $('demo-controls').hidden=!isDemo();
  const hasDemo=!!localStorage.getItem(demoKey);
  $('open-demo').querySelector('span').textContent=isDemo()?'Return to demo':hasDemo?'Open saved demo':'Open demo';
  $('demo-info').textContent=hasDemo?'Unlock your saved pass with its backup password. Your original Main pass still works here.':demoIntro;
  $('sponsored-pass').setAttribute('aria-pressed',String(isSponsored()));
  $('sponsored-options').hidden=!isSponsored();
  sponsors.renderAccess();
  vault.render();
  $('varial-pass').setAttribute('aria-pressed',String(isVarial()));
  $('wallet-label').textContent=varialAccount()?'Connected':'Connect Varial';
  $('price-label').textContent=active?'VALID THROUGH':saved?'ACCESS':isSponsored()?'PAID BY':'PASS PRICE';
  $('price').textContent=active?new Date((current.expiry-1)*86400000).toLocaleDateString('en-GB',{timeZone:'UTC',day:'numeric',month:'short',year:'numeric'}):saved?'Encrypted':isSponsored()?'Sponsor':'1 XLM';
  label('buy',active?(session?'Resume chat':'Start session'):saved?'Unlock pass':isSponsored()?'Request pass':isVarial()?'Buy with Varial':'Get demo pass');
  label('restore',saved?'Manage pass':'Restore pass');
  const minutes=session?Math.max(0,Math.ceil((session.expires-Date.now())/60000)):0;
  $('status').textContent=session?session.left+(session.left===1?' reply left':' replies left')+' · '+minutes+' min':onDevice?'Qwen 2.5 · Local':'Qwen 2.5 · Hosted';
  $('forget').hidden=!saved;
  $('forget').textContent='Remove '+(isDemo()?'demo':isSponsored()?'sponsored':'Varial')+' pass from this browser';
}
function setBusy(v){
  busy=v;
  for(const id of ['send','buy','clear','restore','forget','guard','hide-details','wallet','open-demo','exit-demo','varial-pass','sponsored-pass','request-seat','restore-seat','report-choice','review-funding','try-example'])$(id).disabled=v;
  $('prompt').readOnly=v;
}
function switchPass(next){
  if(busy||locked)return false;
  if(key===next)return true;
  if((session||$('messages').childElementCount||privateDraft.size||$('prompt').value.trim())&&!confirm('Switching clears this chat and draft and ends access to any open session. Switch passes?'))return false;
  key=next;
  if(isDemo())sessionStorage.setItem(demoOpenKey,'1');
  else{
    sessionStorage.removeItem(demoOpenKey);
    sessionStorage.setItem(selectedKey,isSponsored()?'sponsored':'varial');
  }
  session=current=null;
  clearChat();update();enter(document.querySelector('.ticket'));
  return true;
}
$('open-demo').onclick=()=>{
  if(!switchPass(demoKey))return;
  location.hash='workspace';
  requestAnimationFrame(()=>$('demo-controls').focus({preventScroll:true}));
};
$('exit-demo').onclick=()=>{
  if(switchPass(workspaceKey()))$(isSponsored()?'sponsored-pass':'varial-pass').focus({preventScroll:true});
};
$('varial-pass').onclick=()=>switchPass(varialKey);
$('sponsored-pass').onclick=()=>switchPass(sponsoredKey);
function close(){if(!locked)modal.close()}
function dialog(title,html){
  $('modal-title').textContent=title;
  $('body').innerHTML=html;
  $('error').textContent='';
  if(!modal.open)modal.showModal();
  enter($('body'),8,260);
}
function action(id,fn){
  const target=$(id);
  const handle=async event=>{
    event.preventDefault();
    if(locked)return;
    $('error').textContent='';
    locked=true;
    $('close').disabled=true;
    const buttons=[...$('body').querySelectorAll('button')];
    buttons.forEach(b=>b.disabled=true);
    try{await fn()}catch(e){$('error').textContent=e.message}
    finally{locked=false;$('close').disabled=false;buttons.forEach(b=>b.disabled=false);update()}
  };
  if(target instanceof HTMLFormElement)target.onsubmit=handle;
  else target.onclick=handle;
}
function saveFile(raw,filename){
  const file=new Blob([raw],{type:'application/json'});
  const link=document.createElement('a');
  link.href=URL.createObjectURL(file);
  link.download=filename;link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}
function download(){
  saveFile(box(),isSponsored()?'hushquota-pass-sponsored.json':isVarial()?'hushquota-pass-varial.json':'hushquota-pass.json');
}
const password='<label>Backup password<input id="pw" type="password" maxlength="256" autocomplete="off" placeholder="At least 12 characters"></label>';
const backupTip='<small>Keep the file and password separately. Both are required on a new device. We can’t reset your password.</small>';
const walletCheck='<div class="wallet-check"><div id="wallet-status" role="status">Checking for Varial…</div>'+
  '<button id="check-wallet" type="button">Connect Varial</button><button id="disconnect-wallet" type="button" hidden>Disconnect</button></div>';
function bindWalletCheck(){
  const status=$('wallet-status'),check=$('check-wallet'),disconnect=$('disconnect-wallet');
  let checking=false;
  function render(){
    const account=varialAccount();
    disconnect.hidden=!account;
    check.textContent=account?'Refresh account':'Connect Varial';
    if(account){
      const {address,available}=account;
      status.textContent='Connected to '+address.slice(0,5)+'…'+address.slice(-5)+' on Testnet. '+
        (available?'Account found.':'Couldn’t load this account. Check your connection or fund it in Varial.');
    }else status.textContent='Varial disconnected. Your passes are unchanged.';
    update();
  }
  if(varialAccount())render();
  else detectVarial().then(found=>{
    if(checking||!status.isConnected)return;
    status.textContent=found?'Varial detected. Connect to use your Testnet account.':
      'No response from Varial. Use the browser profile where it’s installed, allow access to this site and reload.';
    if(!found)check.textContent='Retry wallet check';
  });
  action('check-wallet',async()=>{
    checking=true;
    try{
      await connectVarial(text=>status.textContent=text);
      render();
    }catch(e){render();status.textContent=e.message}
  });
  action('disconnect-wallet',async()=>{
    checking=true;
    try{await disconnectVarial()}finally{render()}
  });
}
function openVarialPass(){
  if(!switchPass(varialKey))return;
  location.hash='workspace';
  if(!box())purchase();
  else if(!current)recover(false);
  else close();
}
function walletDialog(){
  dialog('Varial wallet','<p>Connect on Stellar Testnet to check your public account. Connecting won’t sign a payment or change the pass you’re using.</p>'+walletCheck+
    '<button id="use-varial" class="dark wide">'+(localStorage.getItem(varialKey)?'Open Varial pass':'Buy with Varial')+'</button>'+
    '<small>A new pass costs 1 Testnet XLM plus fees. Keep enough for the account reserve. You can disconnect and still use your passes.</small>');
  bindWalletCheck();
  $('use-varial').onclick=openVarialPass;
}
$('wallet').onclick=walletDialog;
function purchase(){
  const type=isDemo()?'demo':'varial';
  dialog(isDemo()?'Get a demo pass':'Buy a Varial pass',
    '<p>1 Testnet XLM buys five sessions per UTC day, starting today. '+
    (isVarial()?'Review the transaction in Varial before approving.</p>'+walletCheck:
      'A temporary wallet pays with free Testnet XLM. The purchase uses one public registry entry.</p>')+password+
    '<label>Confirm password<input id="again" type="password" maxlength="256" autocomplete="off"></label>'+
    (isVarial()?'<button class="dark wide" id="varial">Pay 1 Testnet XLM with Varial</button>':
      '<button id="demo" class="dark wide">Buy with free Testnet XLM</button>')+
    '<small id="progress">Your secret is generated and encrypted in this browser. The buyer, payment and pass commitment will be public.</small>');
  if(isVarial())bindWalletCheck();
  action(type,()=>withPassLock(async()=>{
    if(box())throw Error('A pass is already stored in this browser.');
    const pass=$('pw').value;
    if(pass!==$('again').value)throw Error('The passwords don’t match.');
    const secret=freshSecret(),backup=await seal(secret,pass,contract);
    const hash=await getHash();
    const progress=text=>$('progress').textContent=text;
    let signed=false,tx;
    try{
      const [,ledgerExpiry]=await buy({contract,commitment:hash(secret),type,progress,onSigned:id=>{
        // Persist the encrypted pass before submission so a lost response is recoverable.
        if(box())throw Error('Another tab saved a pass. No payment was submitted.');
        localStorage.setItem(key,backup);signed=true;tx=id;
      }});
      const expiry=Number(ledgerExpiry);
      if(!Number.isSafeInteger(expiry)||expiry<=0||expiry>0xffffffff)throw Error('Invalid pass expiry.');
      current={secret,expiry,usage:{day:utcDay(),slots:new Set()}};
      update();
      dialog('Your pass is ready','<p>Payment confirmed. '+(isVarial()?'You can disconnect your wallet. ':'')+'Download the encrypted pass before switching devices.</p>'+
        '<button class="dark wide" id="backup">Download encrypted backup</button><button class="plain" id="done">Continue to chat</button>'+backupTip+
        '<small><a href="'+explorer+'tx/'+tx+'" target="_blank" rel="noreferrer">View Testnet purchase</a></small>');
      $('backup').onclick=download;$('done').onclick=close;
    }catch(e){
      if(signed){
        dialog('Check payment status','<p>The encrypted pass is saved. Check your transaction before buying again. If confirmed, unlock the pass. If it failed, remove the pending pass in Privacy.</p><a href="'+explorer+'tx/'+tx+'" target="_blank" rel="noreferrer">View Testnet transaction</a>');
      }else{
        progress('No payment was submitted.');
        throw e;
      }
    }
  }));
}
async function snapshot(){
  const r=await fetch('/api/snapshot',{credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(45000)});
  if(!r.ok)throw Error('Testnet is unavailable. Try again.');
  return r.json();
}
function createRequest(){
  dialog('Request a sponsored pass','<p>Your browser creates a private pass. Choose your own password. You’ll share just the request code so someone else can pay on Testnet.</p>'+
    password+'<label>Confirm password<input id="again" type="password" maxlength="256" autocomplete="off"></label>'+
    '<button class="dark wide" id="create-request">Create request code</button>'+backupTip);
  action('create-request',()=>withPassLock(async()=>{
    if(!isSponsored()||box())throw Error('A pass is already saved. Unlock it first.');
    const pw=$('pw').value;
    if(pw!==$('again').value)throw Error('The passwords don’t match.');
    const secret=freshSecret();
    const raw=await seal(secret,pw,contract);
    if(!isSponsored()||box())throw Error('Another tab saved a pass. Unlock it first.');
    localStorage.setItem(key,raw);
    await showRequest(secret,raw);
  }));
}
async function showRequest(secret,raw){
  const hash=await getHash();
  const code=await requestCode(hash(secret),contract);
  if(!isSponsored()||raw!==box())throw Error('The pass changed. Unlock it again.');
  dialog('Waiting for funding','<p>Save your backup now. Share only this code with one trusted sponsor. They can match it to the public payment. A code alone can’t open a session.</p>'+
    '<div id="code-slot"></div><button class="dark wide" id="backup">Download encrypted backup</button>'+
    '<button class="plain" id="check-funding">Check funding</button>'+
    '<small>After payment, check here or unlock the Sponsored pass later. If an older pass expired, make a fresh pass instead of reusing its code.</small>');
  codeField('Request code',code);
  $('backup').onclick=()=>saveFile(raw,'hushquota-pass-sponsored.json');
  action('check-funding',()=>withPassLock(async()=>{
    const {leaves}=await snapshot();
    const expiry=findExpiry(hash,leaves,secret);
    if(!expiry)throw Error('No active payment yet. Confirm with your sponsor before trying again.');
    await activate({secret,expiry},raw,raw,true);
  }));
}
async function activate(pass,raw,original,keepDraft){
  await syncUsage(pass);
  if(original!==box())throw Error('The pass changed in another tab. Close this dialog and retry.');
  localStorage.setItem(key,raw);current=pass;session=null;
  clearChat({keepDraft});
  modal.close();
  const exhausted=pass.usage.slots.size===SLOTS;
  notice(exhausted?'Daily limit reached. Sessions reset at 00:00 UTC.':
    'Pass unlocked. Start a session or send a message.');
  // The button that opened the dialog now spends a session. Repeated Enter
  // must not activate it or send a draft the user was still editing.
  const draft=$('prompt');
  const ready=!exhausted&&!draft.value.trim()&&matchMedia('(pointer:fine)').matches;
  (ready?draft:$('notice')).focus({preventScroll:true});
}
function recover(fromFile){
  // Download the module while the visitor selects a backup or types a password.
  void getHash().catch(()=>{});
  dialog(fromFile?'Restore a pass':'Unlock this pass',
    '<form id="unlock-form" method="dialog">'+
    (fromFile?'<p>Restoring copies the pass. Both devices share the same five daily slots. The original stays usable.</p><label>Encrypted backup<input id="file" type="file" accept=".json,application/json"></label>':'<p>Unlock your encrypted pass locally. Your password stays in this browser.</p>')+
    password+'<button type="submit" class="dark wide" id="unlock">'+(fromFile?'Restore pass':'Unlock pass')+'</button></form>'+backupTip);
  const original=box();
  $('pw').enterKeyHint='go';
  $(fromFile?'file':'pw').focus();
  action('unlock-form',()=>withPassLock(async()=>{
    if(original!==box())throw Error('The pass changed in another tab. Close this dialog and retry.');
    const file=$('file')?.files[0];
    if(fromFile&&(!file||file.size>2048))throw Error('Select a HushQuota backup file.');
    const raw=fromFile?await file.text():box();
    const secret=await unlock(raw,$('pw').value,contract);
    const [hash,{leaves}]=await Promise.all([getHash(),snapshot()]);
    const expiry=findExpiry(hash,leaves,secret);
    if(original!==box())throw Error('The pass changed in another tab. Close this dialog and retry.');
    if(!expiry&&isSponsored()&&(!original||!fromFile)){
      localStorage.setItem(key,raw);
      return showRequest(secret,raw);
    }
    if(!expiry)throw Error('No active pass found. Check payment confirmation and expiry.');
    await activate({secret,expiry},raw,original,!fromFile||!original);
  }));
}
function manage(){
  dialog('Manage pass','<p>Download a separate backup for each pass. Restoring the same pass shares its daily allowance and keeps the original usable.</p>'+
    '<button id="backup" class="dark wide">Download encrypted backup</button>'+
    (current?'<button id="lock" class="plain">Lock pass and clear chat</button>':'')+
    '<button id="replace" class="plain">Restore another pass</button>'+backupTip);
  $('backup').onclick=download;
  if(current)$('lock').onclick=()=>{current=null;session=null;clearChat();close();update()};
  $('replace').onclick=()=>{
    if(confirm('This replaces only the selected pass once the backup is verified. Have you saved its backup?'))recover(true);
  };
}
function clearChat({keepDraft=false}={}){
  if(modal.open&&($('detail-value')||$('preview')))close();
  if(!session)clearTrace();
  history=[];$('messages').replaceChildren();$('welcome').hidden=false;notice('');
  if(!keepDraft){
    $('prompt').value='';
    privateDraft.clear();
    updateDetailButton();
  }
  enter($('welcome'));
}
async function startSession(){
  update();
  if(session&&session.expires>Date.now())return;
  session=null;history=[];
  if(!current||current.expiry<=utcDay())throw Error('Pass expired or locked. Check Manage pass.');
  const pass=current,raw=box(),day=utcDay();
  function stillActive(){
    if(pass!==current||raw!==box())throw Error('The pass changed. Unlock it again.');
    if(day!==utcDay())throw Error('The UTC day changed. Try again.');
  }
  stillActive();
  const usage=await syncUsage(pass);
  stillActive();
  update();
  if(usage.slots.size>=SLOTS)throw Error('Daily limit reached. Sessions reset at 00:00 UTC.');
  notice('Checking availability…');
  const health=await (await fetch('/api/health')).json();
  if(!health.ready)throw Error('The AI is still loading. Your session hasn’t been spent.');
  const [hash,{leaves}]=await Promise.all([getHash(),snapshot()]);
  for(let slot=0;slot<SLOTS;slot++){
    if(usage.slots.has(slot))continue;
    stillActive();
    notice('Generating proof in this browser…');
    const w=witness(hash,leaves,{...pass,service:API_SERVICE,day,slot});
    const began=performance.now();
    const result=await window.snarkjs.groth16.fullProve(w,'/pass.wasm','/pass.zkey');
    let report;
    if(pass.report){
      stillActive();
      notice('Proving group membership for your opt-in report…');
      const roster=rosterLeaves(pass.report.mask,leaves);
      const groupWitness=witness(hash,roster,{...pass,service:API_SERVICE,day,slot});
      const membership=await window.snarkjs.groth16.fullProve(groupWitness,'/pass.wasm','/pass.zkey');
      report={...pass.report,proof:membership.proof};
    }
    const proofMs=Math.round(performance.now()-began);
    stillActive();
    try{
      notice('Checking proof and daily slot…');
      const response=await redeem(result,report);
      stillActive();
      session={...response,left:3,proofMs,signalCount:result.publicSignals.length,reported:!!report};history=[];
      showTrace(proofMs,session.signalCount,0,undefined,session.reported);
    }catch(e){if(e.status!==409)throw e}
    stillActive();
    usage.slots.add(slot);update();
    if(session){notice('Session active. You have three replies.');return}
  }
  throw Error('All five sessions have been used today. Try again at 00:00 UTC.');
}
function followThread(instant=false){
  const el=$('thread');
  el.scrollTo({top:el.scrollHeight,behavior:instant||reduced.matches?'instant':'smooth'});
}
function append(role,text){
  $('welcome').hidden=true;
  const node=document.createElement('div');
  node.className='msg '+role;
  if(role==='pending'){
    node.setAttribute('aria-hidden','true');
    for(let i=0;i<3;i++)node.append(document.createElement('i'));
  }else if(role==='ai')renderReply(node,text);
  else node.textContent=text;
  $('messages').append(node);
  enter(node,role==='user'?11:8,role==='ai'?440:310,role==='pending'?100:0);
  return node;
}
async function run(prepared){
  if(busy)return;
  const message=prepared?.message;
  update();
  const draft=$('prompt').value;
  const pass=current;
  let outgoing,pending;
  setBusy(true);
  try{
    if(message){
      $('prompt').value='';
      outgoing=append('user',message);
      pending=append('pending');
      followThread();
    }
    if(!session||session.expires<=Date.now())await withPassLock(startSession);
    if(!message){$('prompt').focus();return}
    notice(onDevice?'Thinking locally…':'Qwen is writing a reply…');
    const active=session;
    // A preview can straddle session expiry. Keep earlier context out of
    // a newly opened session, even when the user approved an older preview.
    const context=prepared.session===active?prepared.context:[];
    const {reply}=await ask(active.token,message,context);
    if(pass!==current||active!==session)return;
    active.left--;
    showTrace(active.proofMs,active.signalCount,3-active.left,context.length,active.reported);
    const thread=$('thread');
    const nearEnd=thread.scrollHeight-thread.scrollTop-thread.clientHeight<100;
    pending.remove();
    const answer=append('ai',reply);
    showLocalDetails(answer,privateDraft,prepared.labels);
    history.push({question:message,reply:reply.slice(0,2200)});
    notice(active.left?'':'Session complete. Your next message starts a new session.');
    if(nearEnd){
      // Long answers should open at their first line, not at their last word.
      const top=answer.getBoundingClientRect().top-thread.getBoundingClientRect().top+thread.scrollTop-18;
      thread.scrollTo({top:Math.min(top,thread.scrollHeight-thread.clientHeight),behavior:reduced.matches?'instant':'smooth'});
    }
  }catch(e){
    if(e.status===401)session=null;
    if(pass===current){
      outgoing?.remove();
      $('welcome').hidden=!!$('messages').querySelector('.msg.user');
      $('prompt').value=draft;
      notice(e.message);
    }
  }finally{pending?.remove();setBusy(false);update()}
}
function access(){
  update();
  if(!box()){if(isSponsored())createRequest();else purchase()}
  else if(!current)recover(false);
  else return true;
}
$('buy').onclick=()=>{if(access())run()};
$('restore').onclick=()=>box()?manage():recover(true);
$('forget').onclick=()=>{
  if(confirm('Remove only the selected pass and its chat? Other passes stay saved. You need a backup and password to restore the removed pass.')){
    localStorage.removeItem(key);current=null;session=null;clearChat();update();location.hash='workspace';
  }
};
$('clear').onclick=()=>clearChat();
$('guard').onclick=()=>{
  guard=!guard;$('guard').setAttribute('aria-pressed',String(guard));
  $('guard').querySelector('span').textContent='Privacy Guard '+(guard?'on':'off');
};
function updateDetailButton(){
  const button=$('hide-details');
  button.querySelector('span').textContent=privateDraft.size?privateDraft.size+' hidden':'Hide details';
  button.classList.toggle('has-details',privateDraft.size>0);
}
$('hide-details').onclick=()=>{
  if(busy)return;
  const input=$('prompt');
  const selected=input.value.substring(input.selectionStart,input.selectionEnd).trim();
  dialog('Hide details from the AI',
    '<p>Choose a name, client or phrase. Your browser replaces matching text with a label such as [Person 1] in future requests, including recent context.</p>'+
    '<div id="detail-items"></div>'+
    '<label>Text to hide<input id="detail-value" type="text" autocomplete="off" spellcheck="false" placeholder="For example, Maple Studio"></label>'+
    '<label>Label<select id="detail-kind"><option>Person</option><option>Client</option><option>Place</option><option>Detail</option></select></label>'+
    '<button id="detail-add" class="dark wide">Hide this detail</button>'+
    '<button id="detail-done" class="plain">Back to draft</button>'+
    '<small>Only exact phrases match, ignoring case. Other spellings can get through. These labels work even with Privacy Guard off. Clear chat, lock the pass or refresh to forget them.</small>');
  function list(){
    updateDetailButton();
    const items=$('detail-items');
    items.replaceChildren();
    for(const {value,label} of privateDraft.items){
      const row=document.createElement('div');
      const phrase=document.createElement('span');
      phrase.textContent=value+' → '+label;
      const remove=document.createElement('button');
      remove.textContent='Remove';
      remove.setAttribute('aria-label','Remove '+label);
      remove.onclick=()=>{
        privateDraft.remove(label);
        $('error').textContent='';
        list();
      };
      row.append(phrase,remove);items.append(row);
    }
  }
  list();
  $('detail-value').value=selected;
  $('detail-value').focus();
  $('detail-add').onclick=()=>{
    try{
      privateDraft.add($('detail-value').value,$('detail-kind').value);
      updateDetailButton();
      close();
      input.focus();
    }catch(error){$('error').textContent=error.message}
  };
  $('detail-value').onkeydown=event=>{
    if(event.key==='Enter'&&!event.isComposing){event.preventDefault();$('detail-add').click()}
  };
  $('detail-done').onclick=close;
};
$('try-example').onclick=()=>{
  if(busy)return;
  const input=$('prompt');
  if(input.value.trim()&&!confirm('Replace your current draft with the example?'))return;
  input.value='Suggest three ideas for a useful weekend project.';
  location.hash='workspace';
  requestAnimationFrame(()=>input.focus());
};
$('composer').onsubmit=e=>{
  e.preventDefault();
  const raw=$('prompt').value.trim();
  if(!raw||busy)return;
  if(raw===$('email-example').dataset.prompt.trim()){
    notice('Add the topic of your email before sending.');
    $('prompt').focus();return;
  }
  if(!access())return;
  let prepared;
  try{prepared={...privateDraft.prepare(raw,history,guard),session}}
  catch(error){notice(error.message);return}
  if(prepared.message!==raw){
    dialog('Review your message','<p>The AI will receive this version of your prompt. The same filters apply to recent context in this session.</p><pre id="preview"></pre>'+
      (prepared.labels.length?'<small>We restore marked details on this device when the AI keeps the placeholders. Automatic redactions stay hidden.</small>':'')+
      '<button class="dark wide" id="redacted">Send redacted message</button><button class="plain" id="edit">Keep editing</button>');
    const owner=current;
    $('preview').textContent=prepared.message;
    $('redacted').onclick=()=>{close();if(current&&current===owner)run(prepared)};
    $('edit').onclick=close;
  }else run(prepared);
};
$('prompt').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();$('composer').requestSubmit()}};
for(const el of document.querySelectorAll('[data-prompt]'))el.onclick=()=>{if(!busy){$('prompt').value=el.dataset.prompt;$('prompt').focus()}};
$('close').onclick=close;
modal.oncancel=e=>{if(locked)e.preventDefault()};
modal.onclose=()=>{
  $('body').replaceChildren();$('error').textContent='';
  if(location.hash==='#wallet')window.history.replaceState(null,'','#workspace');
};
window.onhashchange=route;
window.onstorage=e=>{if(e.key===key||!e.key){current=null;session=null;clearChat();update()}};
const sponsors=setupSponsors({
  contract,storageKey:storageKey+':sponsor-records',dialog,action,withPassLock,getHash,snapshot,saveFile,update,
  activePass:()=>isSponsored()?current:null,hasBackup:()=>!!localStorage.getItem(sponsoredKey),
  openSeat:()=>{
    if(!switchPass(sponsoredKey))return;
    location.hash='workspace';
    if(access())requestAnimationFrame(()=>$('prompt').focus());
  },
  restoreSeat:()=>{
    if(!switchPass(sponsoredKey))return;
    location.hash='workspace';
    if(box())manage();else recover(true);
  }
});
const vault=setupVault({
  contract,storageKey,saveFile,snapshot,getHash,syncUsage,update,withPassLock,
  activePass:()=>isSponsored()?current:null,
  unlockSeat:()=>{
    if(!switchPass(sponsoredKey))return;
    if(box())recover(false);else recover(true);
  },
  working:()=>busy||locked,
  setBusy
});
setupEvidence();icons();artwork();route();update();
if(!isDemo()&&localStorage.getItem(demoKey)){
  const link=document.createElement('a');
  link.href='#developers';
  link.textContent='Developers';
  $('notice').append('Your demo pass is available in ',link,'.');
}
if(!$('workspace').hidden){
  enter(document.querySelector('.ticket'),14,500);
  enter(document.querySelector('.chat'),15,510,65);
  enter($('welcome'),10,440,145);
}
let lastDay=utcDay();
setInterval(()=>{
  update();
  if(utcDay()!==lastDay){lastDay=utcDay();refreshUsage();if(!$('sponsors').hidden)sponsors.renderRecords()}
},5000);
document.addEventListener('visibilitychange',refreshUsage);
window.addEventListener('focus',refreshUsage);
setInterval(refreshUsage,onDevice?30000:120000);
