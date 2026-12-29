import Lenis from 'lenis';
import {createIcons,Menu,ArrowUpRight,ArrowDown,PanelsTopLeft,ShieldCheck,CodeXml,CircleHelp,Ticket,
  MessageSquare,Trash2,Wallet,LockKeyhole,Sparkles,Orbit,Blocks,Binary,Cpu,Check,FileLock2,Download} from 'lucide';
import {artwork} from './art.js';
import {sampleLetter,openLetter} from './sealed.js';

const renderIcons=()=>createIcons({icons:{Menu,ArrowUpRight,ArrowDown,PanelsTopLeft,ShieldCheck,CodeXml,CircleHelp,
  Ticket,MessageSquare,Trash2,Wallet,LockKeyhole,Sparkles,Orbit,Blocks,Binary,Cpu,Check,FileLock2,Download}});
artwork();
document.getElementById('sample-expiry').textContent=new Date(Date.now()+29*86400000)
  .toLocaleDateString('en-GB',{timeZone:'UTC',day:'numeric',month:'short',year:'numeric'});
const $=s=>document.querySelector(s);
const reduce=matchMedia('(prefers-reduced-motion: reduce)');
let scroll,observer;
function motion(){
  scroll?.destroy();
  observer?.disconnect();
  const items=document.querySelectorAll('.strip,.vault-story,.vault-stage,.reveal>h2,.reveal>.lead,.bento article,.more,.illustration,.choices button,.pricing>div,#faq details,footer');
  items.forEach(el=>el.classList.remove('entering'));
  if(reduce.matches){scroll=null;return}
  scroll=new Lenis({autoRaf:true,lerp:0.066,wheelMultiplier:0.82,smoothWheel:true,syncTouch:false});
  if(!('IntersectionObserver' in window))return;
  observer=new IntersectionObserver(entries=>{
    for(const e of entries)if(e.isIntersecting){
      observer.unobserve(e.target);
      if(!e.target.matches(':focus-within'))e.target.classList.add('entering');
    }
  },{rootMargin:'0px 0px -3% 0px'});
  // Start at the viewport edge so the fade is visible even on slow wheel scrolls.
  for(const el of items)if(el.getBoundingClientRect().top>=innerHeight-20)observer.observe(el);
}
motion();
reduce.addEventListener('change',motion);

const menu=$('.menu');
function openMenu(open){
  menu.setAttribute('aria-expanded',String(open));
  $('#nav').classList.toggle('open',open);
}
menu.onclick=()=>openMenu(menu.getAttribute('aria-expanded')==='false');
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&$('#nav').classList.contains('open')){openMenu(false);menu.focus()}
});
document.addEventListener('click',e=>{if(!e.target.closest('header'))openMenu(false)});
for(const link of document.querySelectorAll('a[href^="#"]')){
  link.addEventListener('click',e=>{
    if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
    openMenu(false);
    if(!scroll)return;
    e.preventDefault();
    const dest=$(link.hash);
    if(location.hash!==link.hash)history.pushState(null,'',link.hash);
    scroll.scrollTo(dest,{offset:-24,duration:1.52,easing:t=>1-Math.pow(1-t,4),onComplete:()=>{
      dest.tabIndex=-1;dest.focus({preventScroll:true});
    }});
  });
}

const stages=[
 ['ticket','30-day pass','1 XLM on Stellar Testnet'],
 ['file-lock-2','Encrypted backup','hushquota-pass.json'],
 ['shield-check','Proof verified','One chat or sealed delivery']
];
function select(i){
  const [icon,title,body]=stages[i];
  for(const button of document.querySelectorAll('[data-step]'))button.setAttribute('aria-pressed',String(+button.dataset.step===i));
  $('#symbol').innerHTML='<i data-lucide="'+icon+'"></i>';
  $('#visual-title').textContent=title;
  $('#visual-body').textContent=body;
  renderIcons();
  if(!reduce.matches)$('.walkart').animate([{opacity:0,transform:'translateY(10px)'},{opacity:1,transform:'none'}],{duration:410,easing:'ease-out'});
}
for(const button of document.querySelectorAll('[data-step]'))button.onclick=()=>select(+button.dataset.step);
select(0);

const card=$('.vault-letter'),next=$('#vault-next'),example=$('#vault-example');
const draft=example.textContent;
let sample;
function sampleStep(state,count,role,value,action){
  card.dataset.state=state;
  $('#vault-count').textContent=count+' of 3';
  $('#vault-role').textContent=role;
  example.textContent=value;
  $('#vault-next span').textContent=action;
  if(!reduce.matches)example.animate([{opacity:0,transform:'translateY(6px)'},{opacity:1,transform:'none'}],
    {duration:360,easing:'ease-out'});
}
next.onclick=async()=>{
  next.disabled=true;
  try{
    if(card.dataset.state==='sealed'){
      const message=await openLetter(sample.inbox,sample.letter);
      sampleStep('opened',3,'Opened by the recipient',message,'Start over');
      sample=null;
    }else if(card.dataset.state==='opened'){
      sampleStep('draft',1,'Your draft',draft,'Seal sample');
    }else{
      sample=await sampleLetter(draft);
      sampleStep('sealed',2,'Encrypted text preview',sample.letter.ct.slice(0,72)+'…','Decrypt sample');
    }
  }catch{
    sample=null;
    sampleStep('draft',1,'Use a secure browser to try this sample',draft,'Try again');
  }finally{next.disabled=false}
};
