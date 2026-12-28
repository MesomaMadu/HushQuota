import {test} from 'node:test';
import assert from 'node:assert/strict';
import {hasLoop,usableReply,generateReply} from '../src/replies.mjs';

const loop='1. **DIY\n'+'DIY'.repeat(140);
const run=(fn,signal=new AbortController().signal)=>generateReply(fn,signal);
const complete=responseText=>({responseText,stopReason:'eogToken'});

test('rejects the screenshot loop, spaced phrases, repeated lists and unusable output',()=>{
  for(const text of [
    loop,'Start. '+'do it now '.repeat(12)+'Stop.',
    'First, '.repeat(20),'今天好'.repeat(14),
    '1. Make a small wooden bookshelf\n2. Make a small wooden bookshelf',
    '', '   ','**...**','\uFFFD','Hello<|im_end|>'
  ])assert.equal(usableReply(text),false,text.slice(0,50));
});

test('keeps brief answers, natural repetition, code, formatting and multilingual text',()=>{
  for(const text of ['42','Yes.','DIY: make a DIY shelf.','Very, very good.',
    '1. Build a shelf.\n2. Bake a loaf.\n3. Start a garden.',
    'Tu peux écrire en français.','今天是晴天。','const x = 100000000000000000000n;',
    'A table\n-------------------------\nDone.'])assert.equal(usableReply(text),true,text);
  assert.equal(hasLoop('No, no, no.'),false);
});

test('halts a loop mid-stream and returns only the clean retry',async()=>{
  const attempts=[];
  const answer=await run(async ({retry,signal,onTextChunk})=>{
    attempts.push(retry);
    if(retry)return complete('Build a shelf.');
    let count=0;
    while(!signal.aborted&&count++<130)onTextChunk('DIY');
    assert(count<20);
    signal.throwIfAborted();
  });
  assert.deepEqual(attempts,[false,true]);
  assert.equal(answer,'Build a shelf.');
});

test('a truncated answer gets one retry, a second bad answer never leaves the model',async()=>{
  let calls=0;
  await assert.rejects(run(async()=>{
    if(++calls===1)return {responseText:'A project you might',stopReason:'maxTokens'};
    return complete(loop);
  }),/No complete response/);
  assert.equal(calls,2);
  const result=await run(async({retry})=>retry?{responseText:'A short reply.',stopReason:'stopGenerationTrigger'}:complete(' '));
  assert.equal(result,'A short reply.');
});

test('an unchanged rewrite is tried once more without spending a second credit',async()=>{
  const history='A long opening. A long conclusion.';
  const result=await generateReply(async({retry})=>complete(retry?'A short summary.':history),
    new AbortController().signal,text=>text!==history);
  assert.equal(result,'A short summary.');
});

test('user cancellation and unexpected model exceptions do not retry',async()=>{
  const cancel=new AbortController();
  let calls=0;
  await assert.rejects(run(async()=>{calls++;cancel.abort();return complete('Too late.')},cancel.signal),{name:'AbortError'});
  assert.equal(calls,1);
  await assert.rejects(run(async()=>{calls++;throw Error('model unavailable')}),/model unavailable/);
  assert.equal(calls,2);
});
