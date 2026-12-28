// Two related line drawings. The ticket uses a printed rosette and
// the chat illustration follows the cross sections of a twisted ring.
const svg=(box,paths)=>'<svg aria-hidden="true" viewBox="'+box+'" fill="none" xmlns="http://www.w3.org/2000/svg">'+paths+'</svg>';
export function artwork(){
  let lines='';
  for(let i=0;i<79;i++){
    const u=i/78;
    lines+='<ellipse cx="'+(284+39*u)+'" cy="'+(132+40*u)+'" rx="'+(57+88*u)+'" ry="'+(32+58*u)+'" transform="rotate('+(-57+126*u)+' 281 145)" stroke="#335a27" stroke-opacity=".58" stroke-width=".65"/>';
  }
  document.querySelector('#ticket-art').innerHTML=svg('0 0 310 307',lines);
  const stamp=document.querySelector('#proof-art');
  if(stamp)stamp.innerHTML=svg('172 18 260 246',lines);
  let rings='';
  for(let i=0;i<106;i++){
    const theta=i/106*2*Math.PI;
    const x=76+36*Math.cos(theta),y=70+34*Math.sin(theta);
    const tilt=theta*180/Math.PI+29*Math.sin(3*theta);
    const radius=22+8*Math.sin(3*theta+.9);
    rings+='<ellipse cx="'+x+'" cy="'+y+'" rx="'+radius+'" ry="13" transform="rotate('+tilt+' '+x+' '+y+')" stroke="#274c23" stroke-width=".85" fill="#caf885" fill-opacity=".16"/>';
  }
  document.querySelector('#orb').innerHTML=svg('0 0 152 140',rings);
}
