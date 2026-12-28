// Keep proof creation in the browser. Only chat carries a bearer token.
async function post(path,data,token) {
  const headers={'Content-Type':'application/json'};
  const chat=path==='/api/chat';
  if(chat)headers.Authorization='Bearer '+token;
  let response,body;
  try{
    response=await fetch(path,{
      method:'POST',headers,credentials:'omit',body:JSON.stringify(data),
      signal:AbortSignal.timeout(chat?135000:45000)
    });
    body=await response.json();
  }catch{
    // The server may have processed the request before the connection failed.
    // Do not automatically send another prompt or spend a second slot.
    throw Error(chat?'Couldn’t confirm the reply. Check your connection before retrying.':
      'Couldn’t confirm the session. Check your connection and today’s usage before retrying.');
  }
  if(!response.ok){
    const message=typeof body?.error==='string'?body.error:'Request failed. Try again.';
    throw Object.assign(new Error(message),{status:response.status});
  }
  if(chat){
    if(typeof body?.reply!=='string'||!body.reply.trim())throw Error('No readable reply arrived. Check the session before retrying.');
  }else if(typeof body?.token!=='string'||!body.token||!Number.isSafeInteger(body.expires)){
    throw Error('Couldn’t read the session. Check today’s usage before retrying.');
  }
  return body;
}
export const redeem=({proof,publicSignals},report)=>post('/api/redeem',{proof,publicSignals,
  ...report&&{report:{id:report.id,mask:report.mask,until:report.until,proof:report.proof}}});
export const ask=(token,message,history=[])=>post('/api/chat',{message,history},token);
