import {build} from 'esbuild';
import {mkdirSync,copyFileSync,readFileSync,writeFileSync} from 'node:fs';
import {prepareProver} from './prepare-prover.mjs';

prepareProver();

const dir='build/site/';
mkdirSync(dir,{recursive:true});
const info=JSON.parse(readFileSync('docs/testnet.json'));
for(const file of ['landing.html','landing.css','sky.png','style.css','guide.css','sponsors.css','client.js','mark.svg'])copyFileSync('web/'+file,dir+file);
let appHtml=readFileSync('web/index.html','utf8');
for(const name of ['developers','guide','sponsors']){
  const marker='<!-- '+name+' -->';
  if(!appHtml.includes(marker))throw Error('Missing page marker for '+name);
  appHtml=appHtml.replace(marker,()=>readFileSync('web/'+name+'.html','utf8'));
}
writeFileSync(dir+'index.html',appHtml);
for(const [name,path] of Object.entries({
  'inter.woff2':'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  'manrope.woff2':'node_modules/@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2',
  'space.woff2':'node_modules/@fontsource-variable/space-grotesk/files/space-grotesk-latin-wght-normal.woff2',
  'pass.wasm':'build/pass_check_js/pass_check.wasm',
  'pass.zkey':'build/pass.zkey',
  'snark.js':'node_modules/snarkjs/build/snarkjs.min.js',
  'sponsor-simulation':'docs/sponsor-simulation.json',
  'test-report':'docs/browser-check.json','verification-key.json':'docs/verification_key.json',
  'contract.rs':'contracts/lib.rs','pass_check.circom':'circuits/pass_check.circom',
  'rules':'docs/CIRCOM_RULES.md','receipts':'docs/testnet.json'
})) copyFileSync(path,dir+name);
await build({entryPoints:['web/landing.js'],outfile:dir+'landing.js',bundle:true,platform:'browser',format:'esm',minify:true});
await build({entryPoints:['node_modules/circomlibjs/src/poseidon_wasm.js'],outfile:dir+'poseidon.js',
  bundle:true,platform:'browser',format:'esm',minify:true});
await build({entryPoints:['web/app.js'],outfile:dir+'app.js',bundle:true,platform:'browser',
  format:'esm',minify:true,define:{'__CONTRACT__':JSON.stringify(info.contract)},
  plugins:[{name:'browser-poseidon',setup(api){
    api.onResolve({filter:/^circomlibjs$/},()=>({path:'/poseidon.js',external:true}));
  }}]});
console.log('Built HushQuota for',info.contract);
