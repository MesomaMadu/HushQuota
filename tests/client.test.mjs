import {test} from 'node:test';
import assert from 'node:assert/strict';
import {redeem,ask} from '../web/client.js';

const proof={proof:{protocol:'groth16'},publicSignals:['1','2','5','1','3']};
test('client separates proof and chat and omits browser credentials',async t=>{
  const requests=[];
  t.mock.method(globalThis,'fetch',async(path,options)=>{
    requests.push({path,...options,body:JSON.parse(options.body)});
    return Response.json(path==='/api/redeem'?{token:'sample',expires:123456}:{reply:'Ready.'});
  });
  const session=await redeem({...proof,extra:'ignore'});
  assert.deepEqual(await ask(session.token,'Hello'),{reply:'Ready.'});
  assert.equal(requests.length,2);
  for(const r of requests)assert.equal(r.credentials,'omit');
  assert.equal(requests[0].path,'/api/redeem');
  assert.equal(requests[0].headers.Authorization,undefined);
  assert.deepEqual(requests[0].body,proof);
  assert.equal(requests[1].path,'/api/chat');
  assert.equal(requests[1].headers.Authorization,'Bearer sample');
  assert.deepEqual(requests[1].body,{message:'Hello',history:[]});
});

test('the opt-in payload only forwards approved group fields and the second proof',async t=>{
  let request;
  t.mock.method(globalThis,'fetch',async(path,options)=>{
    request=JSON.parse(options.body);
    assert.equal(path,'/api/redeem');
    assert.equal(options.headers.Authorization,undefined);
    return Response.json({token:'temporary',expires:1250});
  });
  const report={id:'a'.repeat(64),mask:'b'.repeat(64),until:21101,proof:{protocol:'groth16'}};
  await redeem(proof,{...report,secret:'never include this',key:'private',address:'wallet'});
  assert.deepEqual(request,{...proof,report});
});

test('client never resubmits ambiguous requests or treats a broken response as an answer',async t=>{
  const replies=[
    ()=>{throw Error('socket closed')},
    ()=>new Response('<html>Unavailable</html>',{status:503}),
    ()=>Response.json({reply:'  '}),
    ()=>Response.json({expires:10}),
    ()=>Response.json({error:'Already redeemed'},{status:409})
  ];
  const fetch=t.mock.method(globalThis,'fetch',async()=>replies.shift()());
  await assert.rejects(redeem(proof),/confirm the session/);
  await assert.rejects(ask('sample','Hello'),/confirm the reply/);
  await assert.rejects(ask('sample','Hello'),/readable reply/);
  await assert.rejects(redeem(proof),/read the session/);
  await assert.rejects(redeem(proof),{status:409,message:'Already redeemed'});
  assert.equal(fetch.mock.callCount(),5);
});
