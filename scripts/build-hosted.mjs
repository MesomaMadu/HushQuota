import {mkdirSync,copyFileSync,readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';

// Publish an explicit set of static files. No server scripts, .local data,
// alternate proving key, model weights or setup material belong on the CDN.
const files=[
  'landing.html','index.html','app.js','landing.js','landing.css','style.css','guide.css','sponsors.css','inbox.css',
  'mark.svg','sky.png','client.js','inter.woff2','manrope.woff2','space.woff2',
  'pass.wasm','pass.zkey','snark.js','poseidon.js','sponsor-simulation','test-report','verification-key.json',
  'contract.rs','pass_check.circom','rules','receipts'
];
const out='build/hosted-site';
const mapped=name=>name==='landing.html'?'index.html':name==='index.html'?'app.html':name;
mkdirSync(out,{recursive:true});
for(const file of files)copyFileSync(join('build/site',file),join(out,mapped(file)));
assert.deepEqual(readdirSync(out).sort(),files.map(mapped).sort(),'Unexpected file in public output');
assert.match(readFileSync(join(out,'app.html'),'utf8'),/id="open-demo"/);
assert.match(readFileSync(join(out,'index.html'),'utf8'),/class="hero"/);
console.log('Hosted build verified. Public files:',files.length);
