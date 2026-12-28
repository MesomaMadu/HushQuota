import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PrivateDraft} from '../web/private-draft.js';

test('marked phrases become placeholders in the prompt and both sides of the previous turns',()=>{
  const draft=new PrivateDraft();
  draft.add('Maple Studio','Client');
  draft.add('Jo (A.)','Person');
  const prepared=draft.prepare('Email Jo (A.) about MAPLE STUDIO at jo@example.org.',[
    {question:'Older',reply:'Older'},
    {question:'Maple Studio',reply:'Ask Jo (A.) for the address.'},
    {question:'old@example.org',reply:'Reach maple studio.'}
  ],true);
  assert.equal(prepared.message,'Email [Person 2] about [Client 1] at [email].');
  assert.equal(prepared.context.length,2);
  assert.deepEqual(prepared.context[0],{question:'[Client 1]',reply:'Ask [Person 2] for the address.'});
  assert.deepEqual(prepared.context[1],{question:'[email]',reply:'Reach [Client 1].'});
  assert.doesNotMatch(JSON.stringify(prepared),/maple|jo \(|example\.org/i);
  assert.deepEqual(draft.parts('Hi [person 2] from [Client 1]!',prepared.labels),[
    {text:'Hi '},{text:'Jo (A.)',label:'[Person 2]'},{text:' from '},{text:'Maple Studio',label:'[Client 1]'},{text:'!'}
  ]);
});

test('labels stay local, favor a longer phrase, respect punctuation and work with the automatic guard off',()=>{
  const draft=new PrivateDraft();
  draft.add('Maple');
  draft.add('Maple & Co.','Client');
  draft.add('Élodie','Person');
  const p=draft.prepare('Maple & Co. sent Maple to E\u0301lodie. me@example.com',[],false);
  assert.equal(p.message,'[Client 2] sent [Person 1] to [Person 3]. me@example.com');
  assert.equal(draft.prepare('hello',[],true).labels.length,0);
  assert.deepEqual(draft.parts('[Person 1]',[]),[{text:'[Person 1]'}]);
  assert.equal(JSON.stringify(draft),'{}');
  draft.remove('[Person 1]');
  assert.equal(draft.add('New Name'),'[Person 4]');
  assert.equal(draft.parts('[Person 1]',p.labels)[0].text,'[Person 1]');
  draft.clear();
  assert.equal(draft.size,0);
  assert.equal(draft.prepare('Maple & Co.',[],false).message,'Maple & Co.');
});

test('no replacement reinterprets a phrase as HTML, a pattern or a second replacement',()=>{
  const draft=new PrivateDraft();
  const odd='<b>$1.*[]</b>';
  draft.add(odd,'Detail');
  const p=draft.prepare(odd+' then '+odd,[],true);
  assert.equal(p.message,'[Detail 1] then [Detail 1]');
  assert.equal(draft.parts(p.message,p.labels).map(p=>p.text).join(''),odd+' then '+odd);
  assert.throws(()=>draft.add('[Person 1]'));
  assert.throws(()=>draft.add('name','Other'));
  assert.throws(()=>draft.add('hi\nline'));
  assert.throws(()=>draft.add('  '));
  assert.throws(()=>draft.add(odd.toUpperCase()));
});

test('label expansion stops oversize requests and never sends the unprotected draft',()=>{
  const draft=new PrivateDraft();
  draft.add('AB');
  assert.throws(()=>draft.prepare('AB'.repeat(500),[],false),/too long/);
  for(let i=0;i<7;i++)draft.add('Value '+i);
  assert.throws(()=>draft.add('extra'),/eight/);
});
