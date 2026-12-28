// Build only text, emphasis and code elements. AI output is never HTML.
export function renderReply(target,value){
  const blocks=value.split(/\x60\x60\x60/);
  for(const [i,block] of blocks.entries()){
    if(i%2){
      const pre=document.createElement('pre');
      pre.textContent=block.replace(/^[\w+#-]*\r?\n/,'').trimEnd();
      target.append(pre);
      continue;
    }
    const plain=block.replace(/^[ \t]*#{1,5}\s+(.+)$/gm,'**$1**').replace(/^([ \t]*)[-*] /gm,'$1• ');
    let pos=0;
    for(const match of plain.matchAll(/\*\*([^*\n]+)\*\*|\x60([^\x60\n]+)\x60/g)){
      target.append(plain.slice(pos,match.index));
      const el=document.createElement(match[1]?'strong':'code');
      el.textContent=match[1]||match[2];
      target.append(el);
      pos=match.index+match[0].length;
    }
    target.append(plain.slice(pos));
  }
}
