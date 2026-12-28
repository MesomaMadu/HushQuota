import {hosted} from '../src/hosted.mjs';
import {loadModel} from '../src/model.mjs';
import {selectedWeights} from '../src/weights.mjs';

const artifact=selectedWeights('standard');
let loading;
function prepare(){
  loading??=loadModel(artifact,{hosted:true}).catch(error=>{
    loading=undefined;
    // No prompts, pass data or request headers are logged.
    console.error('Unable to start hosted Qwen');
    throw error;
  });
  return loading;
}

// GET /api/health is routed to this function so the check actually warms
// the model. Chat and the verifier use separate function bundles.
export default hosted('chat',{model:{ready:true,label:artifact.label,prepare,
  async run(...args){
    const generate=await prepare();
    try{return await generate(...args)}
    catch(error){
      const outcome=error?.name==='TimeoutError'?'timed out':
        error?.name==='AbortError'?'canceled':
        error?.message==='No complete response from the local model'?'incomplete':'failed';
      console.error('Qwen generation',outcome);
      throw error;
    }
  }
}});
