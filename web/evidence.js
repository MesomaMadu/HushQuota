import manifest from '../docs/testnet.json';
import browserReport from '../docs/browser-check.json';
import simulation from '../docs/sponsor-simulation.json';

const $=id=>document.getElementById(id);
const text=(id,value)=>$(id).textContent=value;
const explorer='https://stellar.expert/explorer/testnet/';
const seconds=ms=>(ms/1000).toFixed(2)+' s';
const rows=()=>document.querySelectorAll('#check-list li');

function receipt(label,kind,id){
  if(!id)return;
  const link=document.createElement('a');
  link.href=explorer+kind+'/'+id;
  link.target='_blank';
  link.rel='noreferrer';
  link.title=id;
  const name=document.createElement('span');
  name.textContent=label;
  const short=document.createElement('code');
  short.textContent=id.slice(0,6)+'…'+id.slice(-5);
  const arrow=document.createElement('i');
  arrow.dataset.lucide='arrow-up-right';
  link.append(name,short,arrow);
  $('receipts-list').append(link);
}
function paint(row,status,label){
  const outcome=row.querySelector('.outcome');
  outcome.dataset.status=status;
  outcome.textContent=label;
}
function showComparison(comparison,passed){
  const panel=$('slot-results');
  panel.hidden=true;
  if(!comparison){
    text('slot-summary','Run the checks to compare two different slots with a fresh proof for the first slot. Both copies share the same five sessions.');
    return;
  }
  if(!comparison.sameRoot||!comparison.freshProof||!comparison.sameTagAfterCopy||!comparison.differentTag){
    text('slot-summary','The proofs did not show the expected tag pattern. Check the deployment and retry.');
    return;
  }
  text('other-tag','B');
  text('copy-tag','A');
  for(const [id,accepted] of [['other-result',comparison.secondAccepted],['copy-result',comparison.copyAccepted]]){
    text(id,accepted?'Accepted':'Blocked');
    $(id).dataset.accepted=String(accepted);
  }
  text('slot-summary',passed?
    comparison.spent+' of 5 sample sessions used. The copied pass made a new proof, but choosing the first slot again produced the same tag.':
    'Unexpected result. The test spent '+comparison.spent+' sample sessions. Check the replay result above.');
  panel.hidden=false;
}
function setCheckMode(mode){
  const local=mode==='local',testnet=mode==='testnet';
  text('check-mode',local?'Local sample · No ledger calls':testnet?'Stellar Testnet':'Pass verification');
  for(const row of [...rows()].slice(0,3)){
    row.querySelector('small').textContent=local?'Local verifier':testnet?'Testnet simulation':'Proof verification';
  }
}
function showReport(data){
  if(data.contract!==manifest.contract||!data.checks||!['local','testnet'].includes(data.mode))throw Error('Unexpected deployment');
  setCheckMode(data.mode);
  let passed=0;
  for(const row of rows()){
    const name=row.dataset.test,result=data.checks[name];
    if(result===true){
      passed++;
      paint(row,'ok',name==='valid'?'Accepted':'Blocked');
    }else if(result===false)paint(row,'fail','Unexpected');
    else paint(row,'idle','Not run');
  }
  showComparison(data.comparison,data.checks.replay);
  const trial=data.sponsorship;
  if(trial){
    const ok=trial.opened===2&&trial.withheld&&trial.reported===1;
    text('group-summary',ok?
      'A sample group of '+trial.size+' registry entries. Only the opted-in session appeared after the test clock crossed midnight. No chat or recipient names appear in the report.':
      'Unexpected reporting result. Review this test separately from the six access checks.');
    text('group-opened',trial.opened+' sessions');
    text('group-current',trial.withheld?'Total hidden':'Unexpected disclosure');
    text('group-completed',trial.reported+(trial.reported===1?' session reported':' sessions reported'));
    $('group-results').hidden=false;
  }else text('group-summary','Group trial unavailable. It needs at least three distinct registry entries.');
  text('check-score',passed+' of 6 passed');
  const when=new Date(data.checkedAt).toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit',second:'2-digit'});
  const source=data.mode==='local'?'Temporary local registry. No Testnet simulation.':
    'Protocol '+data.protocol+' · '+data.leaves+' registry entries';
  text('check-note',(data.cached?'Last run at ':'Checked at ')+when+' · '+source+' · Sample proof '+seconds(data.proofMs));
  $('check-score').dataset.state=passed===6?'ok':'partial';
}
async function runChecks(){
  const button=$('run-checks');
  if(button.disabled)return;
  button.disabled=true;
  $('check-panel').setAttribute('aria-busy','true');
  button.querySelector('span').textContent='Checking…';
  showComparison(null);
  $('group-results').hidden=true;
  text('group-summary','Testing optional reporting with a temporary database and clock…');
  text('slot-summary','Comparing two slots and a copied pass in a temporary database…');
  for(const row of rows())paint(row,'running','Testing');
  text('check-score','In progress');
  setCheckMode(null);
  text('check-note','Generating sample proofs and checking how the verifier handles each one. You can leave this tab open.');
  $('check-score').dataset.state='busy';
  let message='Couldn’t complete the checks. Check the connection and try again.';
  try{
    const r=await fetch('/api/demo-check',{method:'POST',credentials:'omit',cache:'no-store',
      headers:{'Content-Type':'application/json'},body:'{}',signal:AbortSignal.timeout(110000)});
    const data=await r.json();
    if(!r.ok){
      if(typeof data.error==='string')message=data.error;
      throw Error('Check unavailable');
    }
    showReport(data);
  }catch{
    for(const row of rows())paint(row,'idle','Not run');
    showComparison(null);
    setCheckMode(null);
    $('group-results').hidden=true;
    text('group-summary','Group trial unavailable. Try running the checks again.');
    text('check-score','Unavailable');
    $('check-score').dataset.state='partial';
    text('check-note',message);
  }finally{
    button.disabled=false;
    button.querySelector('span').textContent='Run again';
    $('check-panel').setAttribute('aria-busy','false');
  }
}

export function setupEvidence(){
  for(const row of rows()){
    const result=document.createElement('span');
    result.className='outcome';
    row.append(result);
    paint(row,'idle','Not run');
  }
  const tx=manifest.transactions;
  receipt('Pass contract','contract',manifest.contract);
  receipt('Contract deployment','tx',tx.deploy);
  receipt('1 XLM purchase','tx',tx.purchase);
  receipt('Public demo redemption','tx',tx['demo'+manifest.day]);
  $('copy-contract').onclick=async()=>{
    try{
      await navigator.clipboard.writeText(manifest.contract);
      text('copy-note','Contract ID copied.');
    }catch{text('copy-note',manifest.contract)}
  };
  if(browserReport.contract===manifest.contract){
    const date=new Date(browserReport.day*86400000).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
    text('browser-evidence','Recorded browser test on '+date+' UTC. A clean Chrome profile generated a sample proof in '+
      seconds(browserReport.provingMs)+'. This is one measured run. Device speed varies.');
  }
  if(simulation.contract===manifest.contract&&simulation.network==='Stellar Testnet'&&simulation.submittedTransactions===0){
    const when=new Date(simulation.checkedAt).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
    $('simulation-evidence').hidden=false;
    text('simulation-date',when+' UTC');
    text('simulation-before',String(simulation.registryBefore));
    text('simulation-after',String(simulation.registryAfter));
  }
  $('run-checks').onclick=runChecks;
}
export async function checkModel(){
  try{
    const r=await fetch('/api/health',{credentials:'omit',signal:AbortSignal.timeout(60000)});
    const state=await r.json();
    text('model-status',r.ok&&state.ready?(state.model||'Qwen')+' ready':'AI unavailable');
  }catch{text('model-status','AI unavailable')}
}

// Aggregate only. Keep proof material, IDs, message text and credentials out
// of this panel, storage and logs. Discard the panel on lock or pass switch.
export function showTrace(ms,signals,replies,priorTurns,reported=false){
  $('session-trace').hidden=false;
  text('trace-hint',reported?'This session included a second group proof for the daily total. Chat uses a temporary token.':'This tab used a proof to open a session. Chat uses a temporary token and needs no wallet signature.');
  text('trace-ms',seconds(ms));
  text('trace-signals',reported?'2 proofs + group details':'Proof + '+signals+' public values');
  text('trace-history',priorTurns===undefined?'No prompt yet':priorTurns+(priorTurns===1?' prior exchange':' prior exchanges'));
  text('trace-messages',replies+' of 3');
}
export function clearTrace(){
  $('session-trace').hidden=true;
  for(const id of ['trace-ms','trace-signals','trace-messages','trace-history'])text(id,'');
  text('trace-hint','Start a session in this tab to see the proof time and what the browser sent. This panel never displays your token or prompt.');
}
