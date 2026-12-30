// Read only the summary supplied by each screen, never the document or form contents.
import {mountMicrophone} from './voice-permission.js?v=voice1';
import {learningPanel} from './logistics-speech.js?v=voice1';
const speaker='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="20" height="20" aria-hidden="true"><path d="M11 4 5 9H2v6h3l6 5zM15 8a5 5 0 0 1 0 8m3-11a9 9 0 0 1 0 14"/></svg>';
const rates=[0.8,1,1.2,1.5];
let rate=1,active=null;
try{const saved=Number(localStorage.getItem('mm.voice.rate'));if(rates.includes(saved))rate=saved}catch{}
const unsupported='이 브라우저는 음성 출력을 지원하지 않습니다. 다른 브라우저에서 열어 주세요.';
const noVoice='기기에서 한국어 음성을 찾지 못했습니다. 기기의 음성 합성 설정에서 한국어 음성을 설치하고 다시 시도하세요.';
function localVoice(engine){
 return engine.getVoices().find(v=>v.localService===true&&/^ko(?:[-_]|$)/i.test(v.lang));
}
export function lastDigits(value){
 const end=String(value||'').trim().match(/[a-z0-9]{4}$/i)?.[0];
 return end?'끝번호 '+end.split('').join(' '):'';
}
function phrases(value){
 const clean=String(value||'')
  .replace(/https?:\/\/[^\s]+|\S+@\S+\.\S+/gi,'')
  .replace(/(?:\+82[-. ]?|0)(?:1[016789]|2|[3-6][1-5]|70)[-. ]?\d{3,4}[-. ]?\d{4}\b/g,'연락처 생략')
  .replace(/\b[A-HJ-NPR-Z0-9]{17}\b/gi,lastDigits)
  .replace(/→/g,'에서 ').replace(/·/g,', ').replace(/KGM/gi,'케이지엠')
  .replace(/\b([A-FW])-(\d{2})\b/g,(_,zone,n)=>zone+' 구역 '+n.split('').join(' '))
  .replace(/\s+/g,' ').trim();
 // Short segments keep long notices playable on mobile synthesis engines.
 const parts=[];
 let tail=clean;
 while(tail.length>100){
  const head=tail.slice(0,100);
  let cut=Math.max(head.lastIndexOf('. '),head.lastIndexOf('? '),head.lastIndexOf('! '))+1;
  if(cut<35)cut=head.lastIndexOf(' ')+1;
  if(cut<20)cut=100;
  parts.push(tail.slice(0,cut).trim());tail=tail.slice(cut).trim();
 }
 if(tail)parts.push(tail);
 return parts;
}
export function stopVoice(){active?.stop()}
function play(button,getText){
 const same=active?.button===button;
 stopVoice();
 if(same||document.hidden||!button.isConnected)return;
 if(button.nextElementSibling?.classList.contains('mm-voice-message'))button.nextElementSibling.remove();
 const output=document.createElement('span');
 output.className='mm-voice-message';output.setAttribute('role','status');
 button.after(output);
 function message(t){output.textContent=t;setTimeout(()=>output.remove(),9500)}
 const engine=window.speechSynthesis;
 if(!engine||!window.SpeechSynthesisUtterance){message(unsupported);return}
 const text=getText(),parts=phrases(text);
 if(!parts.length){message('지금 읽을 안내가 없습니다.');return}
 const original=button.innerHTML;
 const invalid=()=>!button.isConnected||button.disabled||!button.getClientRects().length||getText()!==text;
 let timer,current,voice;
 const watch=new MutationObserver(()=>{if(invalid())stop()});
 const onHide=()=>{if(document.hidden)stop()};
 function stop(error){
  if(active?.stop!==stop)return;
  active=null;clearTimeout(timer);watch.disconnect();
  document.removeEventListener('visibilitychange',onHide);
  window.removeEventListener('pagehide',stopVoice);
  window.removeEventListener('hashchange',stopVoice);
  engine.removeEventListener?.('voiceschanged',ready);
  if(current){
   current.onend=current.onerror=null;
   try{engine.cancel()}catch{}
  }
  button.innerHTML=original;button.setAttribute('aria-pressed','false');
  if(error)message(error);else output.remove();
 }
 active={button,stop};
 button.innerHTML='<span aria-hidden="true">■</span> 읽기 중지';
 button.setAttribute('aria-pressed','true');
 watch.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','disabled','open']});
 document.addEventListener('visibilitychange',onHide);
 window.addEventListener('pagehide',stopVoice);
 window.addEventListener('hashchange',stopVoice);
 const fail=()=>stop('음성을 재생할 수 없습니다. 기기 음량과 한국어 음성 설정을 확인한 뒤 다시 시도하세요.');
 function next(){
  clearTimeout(timer);
  if(active?.stop!==stop)return;
  if(!parts.length||invalid()){stop();return}
  try{
   const u=new SpeechSynthesisUtterance(parts.shift());
   current=u;u.lang='ko-KR';u.voice=voice;u.rate=rate;
   u.onerror=fail;u.onend=()=>{current=null;next()};
   timer=setTimeout(fail,60000);
   engine.speak(u);
  }catch{fail()}
 }
 function ready(){
  if(voice||active?.stop!==stop)return;
  try{voice=localVoice(engine)}catch{stop(unsupported);return}
  if(voice)next();
 }
 engine.addEventListener?.('voiceschanged',ready);
 timer=setTimeout(()=>stop(noVoice),1800);
 ready();
}
function buttonFor(label){
 const b=document.createElement('button');
 b.type='button';b.className='mm-voice';b.innerHTML=speaker;
 b.append(document.createTextNode(label));
 return b;
}
export function readButton(getText,label='읽어주기'){
 const b=buttonFor(label);
 b.setAttribute('aria-pressed','false');
 b.onclick=()=>play(b,getText);
 return b;
}
export function voiceSettings(compact=false){
 const button=buttonFor(compact?'':'음성 설정');
 button.classList.add('mm-voice-settings');
 button.setAttribute('aria-label','음성 설정');button.title='음성 설정';
 button.setAttribute('aria-haspopup','dialog');
 button.onclick=()=>{
  stopVoice();
  const box=document.createElement('dialog');
  box.className='mm-voice-dialog';
  box.setAttribute('aria-labelledby','mm-voice-title');
  box.innerHTML='<header><h2 id="mm-voice-title">음성 설정</h2><button type="button" autofocus>닫기</button></header>'+
   '<h3>한국어 읽어주기</h3><p>읽어주기를 누르면 기기에 설치된 음성으로 재생합니다. 주변에 사람이 있을 때는 이어폰을 이용하세요.</p>'+
   '<div class="mm-voice-rate"><label>읽기 속도 <select></select></label></div><div data-mic-panel></div>';
  const select=box.querySelector('select');
  for(const n of rates)select.add(new Option(n+'배',n,false,n===rate));
  select.onchange=()=>{
   stopVoice();rate=Number(select.value);
   try{localStorage.setItem('mm.voice.rate',String(rate))}catch{}
  };
  select.parentElement.after(readButton(()=>'안녕하세요. 엠앤엠통운 음성 안내입니다.','미리 듣기'));
  learningPanel(box);
  document.body.append(box);
  const preview=box.querySelector('.mm-voice-rate button');
  const mic=mountMicrophone(box.querySelector('[data-mic-panel]'),{beforeTest:stopVoice,onBusy:v=>{preview.disabled=v}});
  const watch=new MutationObserver(()=>{if(!button.isConnected||button.hidden)close()});
  function close(){
   if(!box.isConnected)return;
   stopVoice();mic.destroy();watch.disconnect();
   window.removeEventListener('hashchange',close);window.removeEventListener('pagehide',close);
   box.close();box.remove();
  }
  box.querySelector('header button').onclick=close;
  box.oncancel=e=>{e.preventDefault();close()};box.onclose=close;
  watch.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden']});
  window.addEventListener('hashchange',close);window.addEventListener('pagehide',close);
  try{box.showModal()}catch{close()}
 };
 return button;
}
