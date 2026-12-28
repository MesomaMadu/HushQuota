import {hosted} from '../src/hosted.mjs';
import {loadModel} from '../src/model.mjs';
import {selectedWeights} from '../src/weights.mjs';

const artifact=selectedWeights('standard');
let loading;
function prepare(){
  loading??=loadModel(artifact).catch(error=>{
    loading=undefined;
    // No prompts, pass data or request headers are logged.
    console.error('Unable to start hosted Qwen:',String(error.message).slice(0,280));
    throw error;
  });
  return loading;
}

// GET /api/health is routed to this function so the check actually warms
// the model. Chat and the verifier use separate function bundles.
export default hosted('chat',{model:{ready:true,label:artifact.label,prepare,
  async run(...args){return (await prepare())(...args)}
}});
