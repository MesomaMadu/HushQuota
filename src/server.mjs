import {createServer} from 'node:http';
import {mkdirSync} from 'node:fs';
import {loadModel} from './model.mjs';
import {selectedWeights} from './weights.mjs';
import {createHandler} from './handler.mjs';
import {createDemoCheck} from './demo.mjs';

export function createApp(options){
  return createServer({requestTimeout:30000,headersTimeout:15000},createHandler(options));
}

export async function start(){
  const {deployedPolicy,openGate}=await import('./redemption.mjs');
  const policy=deployedPolicy();
  mkdirSync('.local',{recursive:true});
  const gate=openGate('.local/hushquota.sqlite',policy);
  const artifact=selectedWeights();
  const model={ready:false,label:artifact.label};
  loadModel(artifact).then(run=>{model.run=run;model.ready=true;console.log(artifact.label+' ready on CPU')})
    .catch(e=>console.error('Model unavailable:',e.message));
  const port=Number(process.env.PORT||4173);
  return createApp({gate,snapshot:policy.snapshot,model,demoCheck:createDemoCheck()}).listen(port,'127.0.0.1',()=>{
    console.log('HushQuota http://127.0.0.1:'+port);
  });
}
