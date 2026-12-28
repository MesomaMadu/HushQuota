import {buy,purchaseStatus} from './wallet.js';
import {sealRecords,unlockRecords} from './vault.js';
import {utcDay} from '../src/pass.mjs';
import {CAPACITY,MIN_GROUP,parseRequest,reportId,rosterMask,rosterLeaves,groupCode,parseGroup} from '../src/sponsorship.mjs';
import {parseBook,eligibleReceipts,createGroup,checkFunding,confirmed,reconcile} from './sponsor-book.js';

const $=id=>document.getElementById(id);
const date=day=>new Date(day*86400000).toLocaleDateString('en-GB',{timeZone:'UTC',day:'numeric',month:'short',year:'numeric'});
const detail=(parent,tag,text,className)=>{
  const element=document.createElement(tag);
  if(text!==undefined)element.textContent=text;
  if(className)element.className=className;
  parent.append(element);
  return element;
};
function receiptLink(parent,tx){
  const a=detail(parent,'a','View Testnet receipt');
  a.href='https://stellar.expert/explorer/testnet/tx/'+tx;
  a.target='_blank';a.rel='noreferrer';
}
export function codeField(label,code){
  const box=detail($('code-slot'),'textarea',undefined,'sp-code');
  box.setAttribute('aria-label',label);
  box.readOnly=true;box.spellcheck=false;
  box.rows=code.length>100?5:3;
  box.id='shared-code';
  box.value=code;
  box.onclick=()=>box.select();
  const copy=detail($('code-slot'),'button','Copy '+label.toLowerCase(),'plain');
  copy.id='copy-code';
  copy.onclick=async()=>{
    try{await navigator.clipboard.writeText(code);copy.textContent='Copied'}
    catch{box.focus();box.select();copy.textContent='Selected. Copy with your keyboard.'}
  };
}
export async function groupDescriptor(group){
  return {id:await reportId(group.key),mask:rosterMask(group.indices),until:group.until};
}

export function setupSponsors({contract,storageKey,dialog,action,withPassLock,getHash,snapshot,
  activePass,hasBackup,openSeat,restoreSeat,saveFile,update}){
  const raw=()=>localStorage.getItem(storageKey);
  const book=()=>parseBook(raw(),contract);
  function save(records,original){
    if(raw()!==original)throw Error('Sponsor records changed in another tab. Review them before continuing.');
    const next=JSON.stringify(parseBook(JSON.stringify(records),contract));
    localStorage.setItem(storageKey,next);
    renderRecords();
    return next;
  }
  function feedback(text,error=false){
    const message=$('sp-feedback');
    message.hidden=!text;message.textContent=text;message.dataset.error=String(error);
  }
  function renderAccess(){
    const pass=activePass(),report=pass?.report;
    $('request-seat').textContent=pass?'Open sponsored chat':hasBackup()?'Unlock or check funding':'Create a request';
    $('restore-seat').hidden=hasBackup();
    $('report-mode').textContent=report?'Reporting is on for this unlock':'Group reporting is off';
    $('report-help').textContent=report?'New sessions count toward the group total through '+date(report.until-1)+'. Locking, switching or refreshing turns it off.':
      pass?'You can opt in with an HQG1 code. Only future sessions count. You can keep chatting without joining.':
      'After funding, unlock your sponsored pass to opt in with a group code. You can chat without reporting.';
    $('report-choice').hidden=!pass;
    $('report-choice').textContent=report?'Turn off reporting':'Enter a group code';
    $('sponsored-options').textContent=report?'Group reporting on · Manage':'Group reporting off · Sponsors';
  }
  $('request-seat').onclick=openSeat;
  $('restore-seat').onclick=restoreSeat;
  $('report-choice').onclick=()=>{
    const pass=activePass();
    if(!pass)return;
    if(pass.report){delete pass.report;update();return}
    dialog('Share session totals?','<p>Use the same group code as the other recipients. The verifier will see this group when you start a session. The sponsor sees daily totals after midnight UTC. In a small group, people may still guess who used it.</p>'+
      '<label>Group code<textarea id="join-code" class="sp-code" rows="4" maxlength="200" autocomplete="off" spellcheck="false" placeholder="HQG1-"></textarea></label>'+
      '<button class="dark wide" id="join-report">Count my future sessions</button>'+
      '<small>This applies to this unlock only. Turn it off anytime in Sponsors. Already counted sessions stay counted.</small>');
    action('join-report',async()=>{
      const group=await parseGroup($('join-code').value,contract);
      const [hash,{leaves}]=await Promise.all([getHash(),snapshot()]);
      const roster=rosterLeaves(group.mask,leaves);
      if(group.until<=utcDay()||group.until>pass.expiry)throw Error('Group unavailable. Check the code and end date with your sponsor.');
      const leaf=String(hash(hash(pass.secret),pass.expiry));
      if(!roster.some(value=>String(value)===leaf))throw Error('This pass is outside the group. Check the code with your sponsor.');
      if(activePass()!==pass)throw Error('Unlock the sponsored pass and retry.');
      pass.report=group;
      $('modal').close();
    });
  };
  function review(){
    const input=$('fund-code').value;
    dialog('Review sponsorship','<p id="fund-review" role="status">Checking the request and available space on Stellar Testnet…</p>'+
      '<div id="fund-actions" hidden><button class="dark wide" id="fund-varial">Pay 1 Testnet XLM with Varial</button>'+
      '<button class="plain" id="fund-demo">Pay with free Testnet XLM</button>'+
      '<small>Varial asks you to sign. The free option uses a disposable test wallet. This is a public payment. Never pay twice for the same code.</small></div>'+
      '<small role="status" id="fund-progress"></small>');
    const line=$('fund-review');
    (async()=>{
      const commitment=await parseRequest(input,contract);
      const [hash,{leaves}]=await Promise.all([getHash(),snapshot()]);
      if(!line.isConnected)return;
      checkFunding(book(),hash,leaves,commitment);
      line.textContent='Request ending '+input.trim().slice(-8)+' · 1 Testnet XLM plus fees for one 30-day pass. '+
        (CAPACITY-leaves.length)+' of '+CAPACITY+' registry positions remain. Only the person with the pass secret can use it.';
      $('fund-actions').hidden=false;
      for(const type of ['varial','demo']){
        action('fund-'+type,()=>withPassLock(()=>fund(type,commitment,hash)));
      }
    })().catch(error=>{if(line.isConnected){line.textContent='No payment was submitted.';$('error').textContent=error.message}});
  }
  $('review-funding').onclick=review;
  async function fund(type,commitment,hash){
    const progress=text=>$('fund-progress').textContent=text;
    const records=book();
    let original=raw(),pending;
    checkFunding(records,hash,(await snapshot()).leaves,commitment);
    try{
      const result=await buy({contract,commitment:BigInt(commitment),type,progress,onSigned:async(tx,maxTime)=>{
        // The wallet can be open for minutes. Check again and save the exact
        // transaction before it can be submitted to Stellar.
        const {leaves}=await snapshot();
        checkFunding(records,hash,leaves,commitment);
        const entry={tx,commitment,maxTime,index:null,expiry:null};
        records.receipts.push(entry);
        original=save(records,original);
        pending=entry;
      }});
      const paid=confirmed(pending,result);
      records.receipts[records.receipts.indexOf(pending)]=paid;
      save(records,original);
      $('fund-code').value='';
      feedback('One pass funded. The recipient can check funding and unlock their pass now.');
      dialog('Pass funded','<p>The payment is confirmed. Ask the recipient to choose Check funding or unlock their sponsored pass. Their access runs through '+date(paid.expiry-1)+' UTC.</p>'+
        '<div id="fund-receipt"></div><button class="dark wide" id="fund-done">Done</button>');
      receiptLink($('fund-receipt'),paid.tx);
      $('fund-done').onclick=()=>$('modal').close();
    }catch(error){
      if(!pending){progress('No payment was submitted.');throw error}
      $('fund-code').value='';
      dialog('Check this transaction','<p>The payment result is uncertain. Open Sponsor records and choose Check status. Don’t pay again.</p><div id="fund-receipt"></div>');
      receiptLink($('fund-receipt'),pending.tx);
    }
  }
  function checkPending(tx){
    dialog('Check payment status','<p>Read this transaction from Stellar. This never signs or sends another payment.</p>'+
      '<button id="confirm-status" class="dark wide">Check on Testnet</button>');
    action('confirm-status',()=>withPassLock(async()=>{
      const original=raw(),records=book(),index=records.receipts.findIndex(r=>r.tx===tx);
      if(index<0||records.receipts[index].index!==null)throw Error('This record changed. Refresh the page.');
      const status=await purchaseStatus(tx);
      const [hash,{leaves}]=await Promise.all([getHash(),snapshot()]);
      const paid=reconcile(records.receipts[index],status,hash,leaves);
      if(paid)records.receipts[index]=paid;
      else records.receipts.splice(index,1);
      save(records,original);
      feedback(paid?'Payment confirmed. The recipient can unlock their pass.':'This payment failed or expired. Review the request again to retry.');
      $('modal').close();
    }));
  }

  async function showGroup(group){
    const code=await groupCode(await groupDescriptor(group),contract);
    dialog('Share one code with the group','<p>Send the same code to all '+group.indices.length+' recipients. They can enter it in Sponsors after unlocking, or keep reporting off. The last reporting day is '+date(group.until-1)+' UTC.</p>'+
      '<div id="code-slot"></div><small>Keep your sponsor records private. Only share this HQG1 code.</small>');
    codeField('Group code',code);
  }
  $('new-group').onclick=()=>{
    const original=raw(),available=eligibleReceipts(book());
    if(available.length<MIN_GROUP)return;
    dialog('Create a reporting group?','<p>This includes all '+available.length+' ungrouped active passes in your records. Membership is fixed so you can’t isolate someone later by removing other members. Additional passes need a separate group.</p>'+
      '<p>The group closes when its first pass expires. Recipients choose whether to count their sessions. Only completed UTC days appear here.</p>'+
      '<button id="create-group" class="dark wide">Create code for '+available.length+' passes</button>');
    action('create-group',()=>withPassLock(async()=>{
      const [hash,{leaves}]=await Promise.all([getHash(),snapshot()]);
      const records=book();
      if(eligibleReceipts(records).length!==available.length)throw Error('The eligible passes changed. Review the group again.');
      const group=createGroup(records,hash,leaves);
      records.groups.push(group);
      save(records,original);
      await showGroup(group);
    }));
  };
  async function loadTotals(group,box,button){
    button.disabled=true;
    box.replaceChildren();
    const hint=detail(box,'small','Loading completed UTC days…');
    try{
      const {mask,until}=await groupDescriptor(group);
      const r=await fetch('/api/sponsor/totals',{method:'POST',credentials:'omit',cache:'no-store',
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+group.key},
        body:JSON.stringify({mask,until}),signal:AbortSignal.timeout(12000)});
      if(!r.ok)throw Error();
      const {today,days}=await r.json();
      if(!Number.isSafeInteger(today)||!Array.isArray(days)||!days.every(({day,sessions})=>
        Number.isSafeInteger(day)&&day<today&&day<until&&Number.isSafeInteger(sessions)&&sessions>0))throw Error();
      hint.textContent=(days.length?'Reported session starts. ':'No reported sessions for completed days. ')+
        'The latest available date is '+date(Math.min(today,until)-1)+' UTC.';
      if(!days.length)return;
      const table=detail(box,'table');
      const headings=detail(detail(table,'thead'),'tr');
      detail(headings,'th','UTC day');detail(headings,'th','Session starts');
      const body=detail(table,'tbody');
      for(const {day,sessions} of days){
        const row=detail(body,'tr');
        detail(row,'td',date(day));detail(row,'td',String(sessions));
      }
    }catch{hint.textContent='Totals unavailable. Check the connection to this HushQuota server and try again.'}
    finally{button.disabled=false}
  }
  function renderRecords(){
    const list=$('sp-receipt-list'),waiting=$('sp-waiting'),groups=$('group-list');
    list.replaceChildren();waiting.replaceChildren();groups.replaceChildren();
    let records;
    try{records=book()}catch(error){
      feedback(error.message,true);
      for(const id of ['sp-confirmed','sp-pending','sp-total'])$(id).textContent='Unavailable';
      for(const id of ['new-group','sp-export','sp-receipts'])$(id).hidden=true;
      $('sp-import').hidden=false;
      return;
    }
    const {receipts}=records;
    const count=receipts.filter(r=>r.index!==null).length;
    $('sp-confirmed').textContent=String(count);
    $('sp-pending').textContent=String(receipts.length-count);
    $('sp-total').textContent=count+' XLM';
    $('sp-export').hidden=!receipts.length;
    $('sp-import').hidden=!!receipts.length;
    $('sp-receipts').hidden=!count;
    for(const r of [...receipts].reverse()){
      const pending=r.index===null;
      const row=detail(pending?waiting:list,'div',undefined,'sp-line');
      detail(row,'span',pending?'Pending · '+r.tx.slice(-8):'Pass '+(r.index+1)+' · '+(r.expiry<=utcDay()?'Expired':'Valid through')+' '+date(r.expiry-1));
      receiptLink(row,r.tx);
      if(pending)detail(row,'button','Check status','sp-link').onclick=()=>checkPending(r.tx);
    }
    const size=eligibleReceipts(records).length;
    $('new-group').hidden=size<MIN_GROUP;
    $('sp-progress').textContent=size<MIN_GROUP?
      'A new group needs at least three active funded passes. You have '+size+' ungrouped. Only opt-in sessions from completed UTC days appear in a report.':
      'You can group '+size+' funded passes. Create one shared code when everyone has a pass. You can’t add people to an existing group.';
    records.groups.forEach((group,i)=>{
      const panel=detail(groups,'div',undefined,'sp-group');
      const bar=detail(panel,'div',undefined,'sp-heading');
      detail(bar,'h3','Group '+(i+1)+' · '+group.indices.length+' passes');
      const buttons=detail(bar,'div',undefined,'row');
      if(group.until>utcDay())detail(buttons,'button','Show group code','sp-link').onclick=()=>showGroup(group);
      const read=detail(buttons,'button','View totals','sp-link');
      detail(panel,'small',(group.until>utcDay()?'Reporting through ':'Reporting ended ')+date(group.until-1)+' UTC');
      const box=detail(panel,'div',undefined,'sp-results');
      box.setAttribute('role','status');
      read.onclick=()=>loadTotals(group,box,read);
    });
  }
  const password='<label>Sponsor backup password<input id="record-password" type="password" maxlength="256" autocomplete="off" placeholder="At least 12 characters"></label>';
  $('sp-export').onclick=()=>{
    dialog('Save sponsor records','<p>Encrypt your purchase records and private report keys. This file contains no wallet key, chat or recipient password. Keep it separate from your password.</p>'+
      password+'<label>Confirm password<input id="record-confirm" type="password" maxlength="256" autocomplete="off"></label>'+
      '<button class="dark wide" id="save-records">Download encrypted records</button>');
    action('save-records',async()=>{
      const pw=$('record-password').value;
      if(pw!==$('record-confirm').value)throw Error('The passwords don’t match.');
      const encrypted=await sealRecords(JSON.stringify(book()),pw,contract);
      saveFile(encrypted,'hushquota-sponsor-records.json');
      $('modal').close();
    });
  };
  $('sp-import').onclick=()=>{
    const original=raw();
    if(original){
      try{if(book().receipts.length)return}
      catch{if(!confirm('These local sponsor records are unreadable. Replace them with a verified backup?'))return}
    }
    dialog('Restore sponsor records','<p>Restore an encrypted sponsor file. Your passes and chats stay separate. To see the same totals, use the original server.</p>'+
      '<label>Sponsor file<input id="record-file" type="file" accept=".json,application/json"></label>'+password+
      '<button class="dark wide" id="load-records">Restore sponsor records</button>');
    action('load-records',()=>withPassLock(async()=>{
      const file=$('record-file').files[0];
      if(!file||file.size>196608)throw Error('Select a HushQuota sponsor backup.');
      const decrypted=await unlockRecords(await file.text(),$('record-password').value,contract);
      const records=parseBook(decrypted,contract);
      save(records,original);
      feedback('Sponsor records restored. No payment was submitted.');
      $('modal').close();
    }));
  };
  window.addEventListener('storage',event=>{
    if(event.key===storageKey||event.key===null)renderRecords();
  });
  return {renderRecords,renderAccess};
}
