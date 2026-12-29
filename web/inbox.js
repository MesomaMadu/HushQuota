import {API_SERVICE,SLOTS,utcDay,witness} from '../src/pass.mjs';
import {parseGroup,rosterLeaves,validKey} from '../src/sponsorship.mjs';
import {verifyInvitation,TEXT_LIMIT,receiptId} from '../src/inbox.mjs';
import {createInbox,restoreInbox,sealLetter,openLetter,sampleLetter} from './sealed.js';

const $=id=>document.getElementById('hv-'+id);
async function request(data,key){
  const response=await fetch('/api/vault',{method:'POST',cache:'no-store',credentials:'omit',
    headers:{'Content-Type':'application/json',...key&&{Authorization:'Bearer '+key}},
    body:JSON.stringify(data),signal:AbortSignal.timeout(60000)});
  const result=await response.json();
  if(!response.ok)throw Object.assign(Error(result.error||'Vault unavailable.'),{status:response.status});
  return result;
}
const proof=input=>window.snarkjs.groth16.fullProve(input,'/pass.wasm','/pass.zkey');

export function setupVault({contract,storageKey,saveFile,snapshot,getHash,syncUsage,update,withPassLock,
  activePass,unlockSeat,working,setBusy}){
  const pendingKey=storageKey+':pending-letter';
  let recipient=null,backup=null,receiving=false,running=false,owner=null,sample=null;
  function say(message='',error=false){
    $('notice').textContent=message;
    $('notice').dataset.error=String(error);
  }
  function showReceipt(id){
    $('last').hidden=!id;
    $('receipt').textContent=id||'';
  }
  function render(){
    const pass=activePass();
    if(owner&&owner!==pass){
      $('compose').reset();$('bytes').textContent='0 / 1,022 bytes';
      if(!receiving)say();
      showReceipt(sessionStorage.getItem(pendingKey));
    }
    owner=pass;
    const count=pass?.usage?.day===utcDay()?SLOTS-pass.usage.slots.size:null;
    $('balance').textContent=!pass?'Sponsored pass required':count===null?'Check usage before sending':
      count+' of '+SLOTS+' slots left today';
    $('unlock').hidden=!!pass;
    $('submit').disabled=working()||running||!pass||count===0||!!sessionStorage.getItem(pendingKey);
  }
  function route(visible){
    if(visible)render();
    else{
      $('letters').replaceChildren();
      for(const id of ['password','pw','again'])$(id).value='';
    }
  }
  function role(next){
    receiving=next;
    $('recipient').setAttribute('aria-pressed',String(next));
    $('participant').setAttribute('aria-pressed',String(!next));
    $('send').hidden=next;$('receive').hidden=!next;
    if(!next){$('letters').replaceChildren();$('new').reset();$('import').reset()}
    say();render();
  }
  function handle(id,fn){
    const element=$(id);
    element.addEventListener(element.tagName==='FORM'?'submit':'click',async event=>{
      event.preventDefault();
      if(running||working())return;
      say();running=true;
      const controls=document.querySelectorAll('#vault button,#vault input,#vault textarea');
      for(const control of controls)control.disabled=true;
      try{await fn()}
      catch(error){say(error.message||'Check your connection and try again.',true)}
      finally{
        running=false;
        for(const control of controls)control.disabled=false;
        render();
      }
    });
  }
  $('recipient').onclick=()=>role(true);
  $('participant').onclick=()=>role(false);
  $('unlock').onclick=unlockSeat;
  $('text').oninput=()=>{
    const size=new TextEncoder().encode($('text').value).length;
    $('bytes').textContent=size.toLocaleString('en-US')+' / 1,022 bytes';
    $('text').setCustomValidity(size>TEXT_LIMIT?'Shorten your message to 1,022 bytes.':'');
  };
  const download=()=>saveFile(backup,'hushvault-inbox.json');
  function display(inbox,raw){
    recipient=inbox;backup=raw;
    $('setup').hidden=!!recipient;$('mail').hidden=!recipient;
    $('letters').replaceChildren();$('new').reset();$('import').reset();
    $('invite').value=inbox?.code||'';
    $('fingerprint').textContent=inbox?.fingerprint||'';
    $('until').textContent=inbox?'Accepts messages through '+new Date((inbox.policy.until-1)*86400000)
      .toLocaleDateString('en-GB',{timeZone:'UTC',day:'numeric',month:'short',year:'numeric'})+' UTC.':'';
  }
  handle('new',async()=>{
    const group=await parseGroup($('group').value,contract);
    const pw=$('pw').value;
    if(pw!==$('again').value)throw Error('The passwords don’t match.');
    if(group.until<=utcDay()||group.until>utcDay()+30)throw Error('This group is closed or has an invalid date.');
    say('Checking group and creating keys on this device…');
    rosterLeaves(group.mask,(await snapshot()).leaves);
    const {inbox,raw}=await createInbox(group,pw,contract);
    display(inbox,raw);download();
    say('Inbox ready. Keep the backup safe. Share only the invitation and confirm the fingerprint separately.');
  });
  handle('import',async()=>{
    const file=$('file').files[0];
    if(!file||file.size>2048)throw Error('Choose an encrypted inbox file.');
    const raw=await file.text();
    const inbox=await restoreInbox(raw,$('password').value,contract);
    display(inbox,raw);say('Inbox unlocked. Check for messages.');
  });
  $('save').onclick=download;
  $('lock').onclick=()=>{display(null,null);say('Inbox locked. Restore with the encrypted file and its password.')};
  $('copy').onclick=async()=>{
    try{await navigator.clipboard.writeText(recipient.code);say('Invitation copied. Confirm the fingerprint separately.')}
    catch{$('invite').select();say('Invitation selected. Copy it with your keyboard.')}
  };
  handle('refresh',async()=>{
    const inbox=recipient;
    $('letters').replaceChildren();
    const {letters}=await request({action:'read',policy:inbox.policy},inbox.readKey);
    if(document.getElementById('vault').hidden||inbox!==recipient)return;
    if(!letters.length)say('No messages in the last 24 hours.');
    for(const letter of letters){
      const row=document.createElement('div'),body=document.createElement('p'),button=document.createElement('button');
      body.textContent='Sealed receipt · '+letter.receipt.slice(0,12);
      button.textContent='Decrypt on this device';
      button.onclick=async()=>{
        button.disabled=true;
        try{body.textContent=await openLetter(inbox,letter)}
        catch(error){body.textContent=error.message}
        button.remove();
      };
      row.append(body,button);$('letters').append(row);
    }
  });

  function delivered(id){
    sessionStorage.removeItem(pendingKey);
    showReceipt(id);
    $('text').value='';$('text').oninput();
    say('Delivered. One shared slot used. The recipient can open this message for 24 hours.');
  }
  // Keep only an opaque receipt across a reload. Never silently try another
  // slot on a conflict, a timeout or a lost response.
  showReceipt(sessionStorage.getItem(pendingKey));
  handle('status',async()=>{
    const id=$('receipt').textContent;
    if(!validKey(id))throw Error('Invalid receipt.');
    const pending=sessionStorage.getItem(pendingKey)===id;
    const result=await request({action:'receipt',receipt:id});
    if(result.delivered){
      if(pending)delivered(id);else say('Delivery confirmed. This does not confirm it was read.');
    }else{
      say('No current record. Delivery may still be pending or the message may have expired. Check with the recipient before sending again.');
      if(pending&&confirm('No delivery found yet. A delayed write could still succeed. Clear the pending receipt and allow another send?'))
        sessionStorage.removeItem(pendingKey);
    }
    if(activePass())await syncUsage(activePass()).catch(()=>{});
    update();
  });
  handle('compose',async()=>{
    if(sessionStorage.getItem(pendingKey))throw Error('Check the pending receipt first.');
    const pass=activePass();
    if(!pass)throw Error('Unlock your sponsored pass first.');
    setBusy(true);
    try{
      await withPassLock(async()=>{
        const box=await verifyInvitation($('code').value,$('check').value,contract);
        const {policy,id}=box,day=utcDay();
        if(policy.until<=day||policy.until>pass.expiry)throw Error('Check the closing date and your pass.');
        say('Checking your group and today’s shared slots…');
        const [hash,{leaves},usage]=await Promise.all([getHash(),snapshot(),syncUsage(pass)]);
        const roster=rosterLeaves(policy.mask,leaves);
        if(!roster.some(value=>String(value)===String(hash(hash(pass.secret),pass.expiry))))
          throw Error('This pass isn’t part of the inbox group.');
        let slot=0;
        while(usage.slots.has(slot))slot++;
        if(slot>=SLOTS)throw Error('All five daily slots have been used.');
        const {enc,ct,receipt}=await sealLetter(box,$('text').value);
        const input={secret:pass.secret,expiry:pass.expiry,day,slot,service:API_SERVICE};
        say('Message sealed. Proving pass eligibility…');
        const {proof:access,publicSignals}=await proof(witness(hash,leaves,input));
        say('Proving group membership…');
        const membership=await proof(witness(hash,roster,input));
        if(activePass()!==pass||day!==utcDay()||day!==usage.day)throw Error('The pass or UTC day changed. Please retry.');
        sessionStorage.setItem(pendingKey,receipt);showReceipt(receipt);
        say('Sending the sealed message…');
        try{
          const result=await request({action:'send',id,policy,proof:access,publicSignals,membership:membership.proof,enc,ct});
          if(result.receipt!==receipt)throw Error();
          delivered(receipt);
        }catch(error){
          if([400,403,409,413,429,507].includes(error.status)){
            sessionStorage.removeItem(pendingKey);showReceipt(null);
            throw error;
          }
          throw Error('Delivery uncertain. Check your receipt before sending again.');
        }finally{await syncUsage(pass).catch(()=>{})}
      });
    }finally{setBusy(false);update()}
  });
  handle('example',async()=>{
    const {inbox,letter}=await sampleLetter($('original').textContent);
    $('sealed').textContent=letter.ct.slice(0,48)+'…';
    $('opened').textContent=await openLetter(inbox,letter);
    sample={inbox,letter};$('example').textContent='Encrypt again';$('tamper').hidden=false;
  });
  handle('tamper',async()=>{
    const {inbox,letter}=sample;
    const ct=(letter.ct[0]==='0'?'1':'0')+letter.ct.slice(1);
    const receipt=await receiptId(inbox.id,letter.enc,ct);
    $('sealed').textContent=ct.slice(0,48)+'…';
    try{$('opened').textContent=await openLetter(inbox,{...letter,ct,receipt})}
    catch{$('opened').textContent='Change detected. Decryption failed.'}
    $('tamper').hidden=true;
  });
  return {route,render};
}
