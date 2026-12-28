import {redact} from './vault.js';

// Keep this dictionary in page memory only. The HTTP client receives strings
// with placeholders, never the dictionary or the locally restored reply.
const kinds=['Person','Client','Place','Detail'];
const token=/\[(?:Person|Client|Place|Detail) [1-9]\d*\]/giu;
const escapeRegex=value=>value.replace(/[.*+?^$()|[\]\\]/g,'\\$&');
const normalize=value=>value.normalize('NFC').toLowerCase();

export class PrivateDraft{
  #items=[];
  #next=1;
  get items(){return this.#items.map(entry=>({...entry}))}
  get size(){return this.#items.length}
  add(value,kind='Person'){
    const literal=value.trim().normalize('NFC');
    if(!kinds.includes(kind)||literal.length<2||literal.length>120||/[\r\n]/u.test(literal))
      throw Error('Choose a phrase of 2 to 120 characters on one line.');
    if(this.size>=8)throw Error('You can hide up to eight details in this chat.');
    if(literal.match(token)||this.#items.some(item=>normalize(item.value)===normalize(literal)))
      throw Error('Use a new detail, separate from your placeholders.');
    const entry={value:literal,label:'['+kind+' '+(this.#next++)+']'};
    this.#items.push(entry);
    return entry.label;
  }
  remove(label){this.#items=this.#items.filter(entry=>entry.label!==label)}
  clear(){this.#items=[];this.#next=1}

  prepare(raw,history,guard){
    if(guard&&/"ciphertext"\s*:/.test(raw)&&/"contract"\s*:/.test(raw))
      throw Error('That looks like an encrypted backup. Use Restore pass or Restore records instead of chat.');
    const sorted=[...this.#items].sort((a,b)=>b.value.length-a.value.length);
    const pattern=sorted.length?new RegExp(sorted.map(item=>escapeRegex(item.value)).join('|'),'giu'):null;
    const protect=text=>{
      // Auto-redact whole credentials first, including addresses that happen
      // to contain a name. Never expand an automatic redaction on the client.
      const safe=guard?redact(text):text;
      if(!pattern)return safe;
      return safe.normalize('NFC').replace(pattern,word=>{
        const entry=sorted.find(item=>normalize(item.value)===normalize(word));
        if(!entry)throw Error('Couldn’t hide a detail safely. Check the spelling and try again.');
        return entry.label;
      });
    };
    const message=protect(raw);
    const context=history.slice(-2).map(({question,reply})=>({question:protect(question),reply:protect(reply)}));
    if(!message.trim()||message.length>1600||context.some(item=>item.question.length>1600||item.reply.length>2200))
      throw Error('The protected message is too long. Shorten it or clear the chat before sending.');
    const strings=[message,...context.flatMap(item=>[item.question,item.reply])];
    const labels=this.#items.filter(item=>strings.some(text=>text.includes(item.label))).map(item=>item.label);
    return {message,context,labels};
  }

  // Expand only tokens included in this request. Never interpret values as
  // HTML or Markdown and never put the expanded text back into chat history.
  parts(text,labels){
    const result=[];
    let cursor=0;
    for(const match of text.matchAll(token)){
      const entry=this.#items.find(item=>labels.includes(item.label)&&normalize(item.label)===normalize(match[0]));
      if(!entry)continue;
      if(cursor<match.index)result.push({text:text.slice(cursor,match.index)});
      result.push({text:entry.value,label:entry.label});
      cursor=match.index+match[0].length;
    }
    if(cursor<text.length)result.push({text:text.slice(cursor)});
    return result;
  }
}

export function showLocalDetails(node,draft,labels){
  if(!labels.length)return;
  const walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT);
  const nodes=[];
  while(walker.nextNode())nodes.push(walker.currentNode);
  for(const child of nodes){
    const parts=draft.parts(child.data,labels);
    if(!parts.some(part=>part.label))continue;
    child.replaceWith(...parts.map(part=>{
      if(!part.label)return document.createTextNode(part.text);
      const mark=document.createElement('mark');
      mark.textContent=part.text;
      mark.title='Restored on this device from '+part.label;
      return mark;
    }));
  }
}
