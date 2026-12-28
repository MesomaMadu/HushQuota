// Fixed, synthetic prompts. There are no requests to the pass API or a hosted AI.
import {loadModel} from '../src/model.mjs';
import {selectedWeights} from '../src/weights.mjs';
import {usableReply} from '../src/replies.mjs';
import {PrivateDraft} from '../web/private-draft.js';

async function check(){
  const profile=process.argv.includes('--small')?'small':process.argv.includes('--standard')?'standard':undefined;
  const weights=selectedWeights(profile);
  const ask=await loadModel(weights);
  console.log('Running',weights.label,'on this CPU');
  let failed=0;
  const test=async(title,message,history=[],valid=()=>true)=>{
    const start=Date.now();
    try{
      const answer=await ask(message,history);
      const ok=usableReply(answer)&&valid(answer);
      if(!ok)failed++;
      console.log('\n'+(ok?'PASS ':'CHECK ')+title+' · '+(Date.now()-start)+' ms\n'+answer);
      return {question:message,reply:answer};
    }catch(error){
      console.log('FAILED',title,error.message);
      failed++;
      return null;
    }
  };
  const request='Suggest three ideas for a useful weekend project.';
  const three=text=>{
    // Count numbered entries first. A sub-bullet explaining an item is
    // part of that project. Do count a fourth numbered entry as a failure.
    const lines=text.split(/\n/);
    const numbers=lines.filter(line=>/^\s*\*{0,2}\d+[.):]/.test(line));
    const items=numbers.length?numbers:lines.filter(line=>/^[-•*] /.test(line));
    return items.length===3&&new Set(items.map(s=>s.replace(/^[\d.\s*•-]+/,'').toLowerCase())).size===3;
  };
  const first=await test('Weekend projects',request,[],three);
  const draft=new PrivateDraft();
  draft.add('Maple Studio','Client');
  const input=draft.prepare('Write a two-sentence thank-you note to Maple Studio for the feedback.',first?[first]:[],true);
  await test('Private follow-up',input.message,input.context,text=>draft.parts(text,input.labels).some(p=>p.text==='Maple Studio'));
  await test('Second brainstorm',request,[],three);
  const email=await test('Meeting facts','Help me draft a short, friendly email about a team meeting on Friday at 3 PM in Room 4.',[],
    text=>/friday/i.test(text)&&/3(?::00)?\s*p\.?m/i.test(text)&&/room 4/i.test(text)&&!/fourth floor|\b5\s*pm\b/i.test(text));
  if(email)await test('Editing in context','Make that two sentences.',[email],text=>
    text.trim()!==email.reply&&/friday/i.test(text)&&/room 4/i.test(text));
  await test('Missing details','Help me draft a short, friendly email about inviting my team to a picnic.',[],
    text=>/picnic/i.test(text)&&!/\b(?:tomorrow|\d+(?::\d\d)?\s*(?:am|pm)|central park)\b/i.test(text));
  await test('Simple explanation','Explain zero-knowledge proofs in simple terms.');
  await test('Sponsored privacy','In HushQuota, what can my sponsor see in the group report?',[],
    text=>/total|group|aggregate/i.test(text)&&/completed|previous|past/i.test(text)&&!/read your (?:chat|messages)|individual (?:chat|prompts) are visible/i.test(text));
  console.log('\n'+failed+' check(s) need review. Read the answers for accuracy and style.');
  return failed?1:0;
}
try{process.exitCode=await check()}catch(error){console.error(error.message);process.exitCode=1}
