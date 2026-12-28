import {generateReply} from './replies.mjs';
import {selectedWeights,verifyModel} from './weights.mjs';

export async function loadModel(artifact=selectedWeights(),{hosted=false}={}){
  await verifyModel(artifact);
  const {getLlama,LlamaChatSession}=await import('node-llama-cpp');
  const llama=await getLlama({gpu:false,build:'never'});
  // On the single-CPU hosted instance, read the weights once at warm-up.
  // Don't fault model pages from the deployment filesystem during generation.
  const model=await llama.loadModel({modelPath:artifact.path,...hosted&&{useMmap:false}});
  return async (message,history=[],cancel)=>{
    const timeout=AbortSignal.timeout(hosted?100000:75000);
    const signal=cancel?AbortSignal.any([timeout,cancel]):timeout;
    const drafting=/\b(?:e-?mail|invitation|invite|memo|letter|thank[- ]you note|draft|write a (?:short )?note)\b/i.test(message);
    const hasLabels=/\[(?:Person|Client|Place|Detail) \d+\]/.test(message);
    const recipient=message.match(/\b(?:to|dear|thank)\s+(\[(?:Person|Client) \d+\])/i)?.[1];
    const addressed=recipient&&(drafting||/^thank\b/i.test(message))&&!/\b(?:omit|remove|hide|without|exclude|anonymi[sz]e)\b/i.test(message);
    const event=drafting&&/\b(?:invit\w*|meet\w*|picnic|party|event|workshop|conference|dinner)\b/i.test(message);
    const brief=/\b(?:shorten|shorter|condense|summari[sz]e|rewrite|make (?:it|that) (?:one|two|three|\d+) sentences?)\b/i.test(message);
    const proofQuestion=/\b(?:zero[ -]knowledge|zk proofs?)\b/i.test(message);
    const appQuestion=/\bhushquota\b/i.test(message);
    // Supply a short reference for the local model, without any user or pass data.
    const notes=[];
    if(proofQuestion)notes.push('A zero-knowledge proof lets you show that a claim is true without disclosing your secret. For example, you can prove you have a paid pass without showing the seller which pass you used.');
    if(appQuestion&&/\b(?:sponsor\w*|group|report\w*|organization)\b/i.test(message)){
      notes.push('HushQuota recipients keep their password and encrypted file. A sponsor pays for their public request code. Sponsors can see voluntary group totals for completed UTC days only. Reports need at least three funded passes. Sponsors do not see chat content through reports. The service sees the prompt and, if reporting is on, the group.');
    }else if(appQuestion)notes.push('In HushQuota one public payment of 1 Testnet XLM buys five AI sessions per UTC day for 30 days. The browser proves it knows a valid pass secret without sending the wallet address. A one-use tag stops the same slot being spent twice. The server sees prompts.');
    let prompt=notes.length?notes.join(' ')+'\n\n'+message:message;
    if(event)prompt+='\nFor missing fields only: [date], [time], [place], [name].';
    // Seed an explicitly requested salutation with only the placeholder.
    // The original name is never supplied to this process.
    const greeting=addressed?'Dear '+recipient+',\n\n':undefined;
    if(/\b(?:suggest|ideas?|brainstorm)\b/i.test(message)&&/\bprojects?\b/i.test(message))
      prompt+='\nWrite only a numbered list, one short sentence per project. Suggest practical things to make. Include a starting step in each sentence. Respect the requested time and budget.';
    // For an editing follow-up, give the small model the text being edited
    // once, immediately before the request. Otherwise preserve complete turns.
    const turns=[];
    const previous=history.at(-1)?.reply;
    if(brief&&previous&&model.tokenize(previous+prompt).length<3300){
      prompt='Text:\n'+previous+'\n\nTask: '+prompt+'\nGive only the revised text.';
    }else{
      let budget=3400-model.tokenize(prompt).length;
      for(const {question,reply} of history.slice(-2).reverse()){
        budget-=model.tokenize(question).length+model.tokenize(reply).length+32;
        if(budget<0)break;
        turns.unshift({type:'user',text:question},{type:'model',response:[reply]});
      }
    }
    const instruction=brief?'You summarize text. Keep the key details only.':
      drafting?'You are an editor. Write a friendly draft with a greeting and two short sentences unless asked otherwise. Use only supplied details.':
      notes.length?'Explain the supplied facts in two plain sentences. Use the pass as a concrete example. Avoid analogies.':
      'Answer directly in plain text. Stay under 85 words. For lists, give exactly the requested number of items, one practical idea per line.';
    return generateReply(async({retry,signal,onTextChunk})=>{
      const context=await model.createContext({contextSize:4096,threads:hosted?1:4,...hosted&&{batchSize:128}});
      try {
        const session=new LlamaChatSession({
          contextSequence:context.getSequence(),
          systemPrompt:instruction+(hasLabels?' Preserve every bracketed label exactly, including its number.':'')+
            (retry?' Give a fresh, shorter answer in under 45 words.':'')
        });
        if(turns.length)session.setChatHistory([...session.getChatHistory(),...turns]);
        return await session.promptWithMeta(prompt,{
          responsePrefix:greeting,
          maxTokens:retry?256:320,temperature:retry?0.35:brief||drafting||notes.length?0:0.55,topK:30,topP:0.9,
          repeatPenalty:{lastTokens:128,penalty:1.14,penalizeNewLine:false},
          dryRepeatPenalty:{strength:0.8,allowedLength:3,lastTokens:192},
          signal,onTextChunk,trimWhitespaceSuffix:true
        });
      } finally {await context.dispose()}
    },signal,text=>(!brief||!previous||text.trim()!==previous.trim())&&
      (!greeting||text.startsWith(greeting.trim())&&text.trim().length>greeting.length+4));
  };
}
