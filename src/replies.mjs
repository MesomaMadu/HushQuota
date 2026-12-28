// Check the small, bounded output, including loops with no word boundaries
// (e.g. a single token printed many times). Ignore ordinary punctuation runs.
export function hasLoop(text){
  const flat=text.toLowerCase().replace(/\s+/gu,' ');
  const limit=Math.min(128,Math.floor(flat.length/3));
  for(let period=1;period<=limit;period++){
    const required=Math.max(18,(period<10?5:3)*period);
    let matched=0;
    for(let i=period;i<flat.length;i++){
      if(flat[i]!==flat[i-period]){matched=0;continue}
      if(++matched+period===required&&/\p{L}/u.test(flat.slice(i-period+1,i+1)))return true;
    }
  }
  // A model can also repeat the same item with different list numbers.
  const seen=new Set();
  for(const line of text.split(/\n+/)){
    const item=line.trim().replace(/^(?:[-*•]|\d+[.)])\s+/,'').toLowerCase();
    if(item.length<24||!/\p{L}/u.test(item))continue;
    if(seen.has(item))return true;
    seen.add(item);
  }
  return false;
}

export function usableReply(value){
  return typeof value==='string'&&/[\p{L}\p{N}\p{Extended_Pictographic}]/u.test(value)&&
    !hasLoop(value)&&!value.includes('\uFFFD')&&!/<\|(?:im_start|im_end|endoftext)\|>/.test(value);
}

// Own the retry here, below session accounting. Neither a rejected draft nor
// a partial stream is returned to the browser or added to the next turn.
export async function generateReply(generate,signal,accept=()=>true){
  for(let attempt=0;attempt<2;attempt++){
    signal.throwIfAborted();
    const stop=new AbortController();
    const runSignal=AbortSignal.any([signal,stop.signal]);
    let tail='',sinceCheck=0;
    const onTextChunk=chunk=>{
      tail=(tail+chunk).slice(-512);
      sinceCheck+=chunk.length;
      if(sinceCheck<12)return;
      sinceCheck=0;
      if(hasLoop(tail))stop.abort();
    };
    try{
      const result=await generate({retry:attempt===1,signal:runSignal,onTextChunk});
      signal.throwIfAborted();
      if(!stop.signal.aborted&&['eogToken','stopGenerationTrigger'].includes(result.stopReason)&&
        usableReply(result.responseText)&&accept(result.responseText))return result.responseText.trim();
    }catch(error){
      signal.throwIfAborted();
      if(!stop.signal.aborted)throw error;
    }
  }
  throw Error('No complete response from the local model');
}
