import {mountMicrophone} from './voice-permission.js?v=voice1';
import {stopVoice} from './voice-tools.js?v=voice1';
import {learnTerms,voiceEvidence,vocabulary,installHints} from './logistics-speech.js?v=voice1';
import {speechOptions} from './staff-speech-ko.js?v=voice1';
// Audio is handled by the browser's recognition service. Never store audio or draft text.
export const mic='<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M9 22h6"/></svg>';
const problems={
 'not-allowed':'마이크 권한을 확인하고 아래 안내에 따라 다시 시도하세요.',
 'service-not-allowed':'브라우저에서 음성 인식이 차단되어 있습니다. 키보드로 입력해 주세요.',
 'audio-capture':'마이크를 사용할 수 없습니다. 다른 앱에서 사용 중인지 확인하세요.',
 'no-speech':'음성이 들리지 않았습니다. 마이크 가까이에서 다시 말씀해 주세요.',
 'network':'음성 인식 서비스에 연결되지 않았습니다. 인터넷 연결을 확인하세요.',
 'language-not-supported':'이 기기에서 한국어 음성 인식을 지원하지 않습니다. 키보드로 입력해 주세요.'
};
const unsupported='이 브라우저에서는 음성 인식을 사용할 수 없습니다. 아래 칸에 직접 입력하거나 휴대폰 키보드의 마이크를 이용하세요.';
const speechError='음성 인식을 마치지 못했습니다. 다시 시도하거나 직접 입력하세요.';

let current=null,noHints=false;
export function cancelDictation(field){
 if(current?.field===field)current.close();
}
export function openDictation(field,{title,usable,chat=false,agent=false,sensitive=()=>false}){

 if(current||!usable(field))return;
 stopVoice();
 const Speech=window.isSecureContext&&(window.SpeechRecognition||window.webkitSpeechRecognition);
 const search=field.type==='search',original=field.value;
 const mode=chat?'staff':!search?'note':agent?'inspection':'search';
 const separator=!search&&original&&!/\s$/.test(original)?' ':'';
 const box=document.createElement('dialog');
 box.className=chat||agent?'sc-dictation':'driver-dictation';
 box.setAttribute('aria-labelledby','dictation-heading');
 box.innerHTML=`<div class="dictation-title">${mic}<h2 id="dictation-heading"></h2></div>
  <p class="dictation-hint"></p>
  <p class="dictation-state" role="status" aria-live="polite"></p>
  <button type="button" data-listen autofocus>말하기 시작</button>
  <div data-mic-panel></div>
  <label>인식 내용 확인·수정<textarea rows="3" placeholder="여기에 직접 입력할 수도 있습니다." spellcheck="false"></textarea></label>
  <div class="mm-speech-options" aria-label="인식 후보"></div>
  <p class="dictation-limit"></p>
  <div class="dictation-actions"><button type="button" data-cancel>취소</button><button type="button" data-apply disabled></button></div>`;
 const q=s=>box.querySelector(s),listen=q('[data-listen]'),editor=q('textarea'),apply=q('[data-apply]'),status=q('[role=status]');
 q('h2').textContent=title+' 음성 입력';
 q('.dictation-hint').textContent=Speech?(chat||agent?'':'안전하게 정차한 뒤 이용하세요. ')+'브라우저가 음성을 외부 인식 서비스로 보낼 수 있습니다. 비밀번호와 개인정보는 말하지 마세요.':unsupported;
 const panel=q('[data-mic-panel]');
 const setup=mountMicrophone(panel,{compact:true,onBusy:v=>{listen.disabled=v}});
 listen.hidden=!Speech||!!setup.restricted;
 if(setup.restricted)q('.dictation-hint').textContent='';
 else if(Speech)q('.dictation-hint').append(' 사전 용어 집계는 음성 설정에서 끌 수 있습니다.');
 status.textContent=!listen.hidden?(chat?'인식한 문구는 질문란에만 입력됩니다. 직접 보내기를 눌러 주세요.':search?'검색어 또는 차량 끝번호를 말씀해 주세요.':'내용을 확인한 뒤 입력하면 기존 글 뒤에 추가됩니다.'):'';
 apply.textContent=chat?'질문란에 넣기':search?'검색하기':'내용 추가';
 let session=null,timer,closed=false,evidence=null;
 const choices=q('.mm-speech-options');
 const value=()=>chat?editor.value.trim().replace(/\s+/g,' '):editor.value.trim();
 const candidate=()=>search?value():original+separator+value();
 function validate(){
  const length=candidate().length;
  const blocked=chat&&sensitive(candidate());
  const over=field.maxLength>=0&&length>field.maxLength;
  q('.dictation-limit').textContent=blocked?'인증번호·비밀번호·개인 연락처는 입력할 수 없습니다.':over?'입력 한도를 '+(length-field.maxLength)+'자 초과했습니다. 내용을 줄여 주세요.':'';
  apply.disabled=!!session||!value()||over||blocked||!usable(field);
 }
 function detach(abort){
  clearTimeout(timer);
  const old=session;session=null;
  if(!old)return;
  old.onstart=old.onend=old.onresult=old.onerror=old.onnomatch=null;
  if(abort)try{old.abort()}catch{}
 }
 function finish(message,abort=true){
  if(closed)return;
  detach(abort);
  panel.hidden=false;editor.readOnly=false;listen.disabled=false;listen.textContent='다시 말하기';
  status.textContent=message;
  box.classList.remove('listening');
  validate();
 }
 function close(){
  if(closed)return;
  closed=true;detach(true);setup.destroy();current=null;
  watch.disconnect();
  document.removeEventListener('visibilitychange',onVisibility);
  window.removeEventListener('pagehide',close);
  window.removeEventListener('hashchange',close);
  box.close();box.remove();
 }
 const watch=new MutationObserver(()=>{if(!usable(field))close()});
 const onVisibility=()=>{if(document.hidden)close()};
 current={field,close};
 box.oncancel=e=>{e.preventDefault();close()};
 box.onclose=close;
 q('[data-cancel]').onclick=close;
 editor.oninput=()=>{choices.replaceChildren();validate()};
 apply.onclick=()=>{
  validate();
  if(apply.disabled||closed)return;
  if(field.value!==original){
   status.textContent='원래 입력 내용이 바뀌었습니다. 취소한 뒤 다시 열어 주세요.';return;
  }
  const text=candidate();
  const selected=value();
  close();
  if(!usable(field))return;
  field.value=text;
  if(field.value===text)learnTerms(mode,evidence,selected);
  field.dispatchEvent(new Event('input',{bubbles:true}));
 };
 function start(){
  if(!Speech||listen.hidden||closed||!usable(field))return;
  if(session){
   listen.disabled=true;status.textContent='말씀하신 내용을 확인하고 있습니다.';
   clearTimeout(timer);
   timer=setTimeout(()=>finish(speechError),5000);
   try{session.stop()}catch{finish(speechError)}
   return;
  }
  let rec,hinted=false;
  choices.replaceChildren();evidence=null;
  const profile=vocabulary(mode);
  const fallback=()=>{
   noHints=true;detach(true);
   if(!closed&&usable(field))start();
  };
  try{
   stopVoice();panel.hidden=true;
   rec=new Speech();session=rec;
   rec.lang='ko-KR';rec.continuous=false;rec.interimResults=true;rec.maxAlternatives=5;
   hinted=!noHints&&installHints(rec,profile);
   editor.readOnly=true;apply.disabled=true;listen.textContent='말하기 끝';
   status.textContent='마이크 연결 중…';box.classList.add('listening');
   timer=setTimeout(()=>finish('인식 시간이 지났습니다. 짧게 나눠서 말씀해 주세요.'),30000);
   rec.onstart=()=>{if(session===rec)status.textContent='듣고 있습니다. 말씀해 주세요.'};
   rec.onresult=e=>{
    if(session!==rec||!usable(field))return;
    const results=Array.from(e.results);
    if(!results.every(r=>r.isFinal)){
     const text=results.map(r=>r[0]?.transcript||'').join(' ').trim()||'듣고 있습니다.';
     if(status.textContent!==text)status.textContent=text;
     return;
    }
    const options=speechOptions(results,profile,mode);
    if(!options.length){finish(problems['no-speech']);return}
    editor.value=options[0];
    evidence=voiceEvidence(options);
    for(const item of options.slice(1,4)){
     if(chat&&sensitive(item))continue;
     const button=document.createElement('button');
     button.type='button';button.textContent=item;
     button.onclick=()=>{
      if(closed||session||!usable(field))return;
      editor.value=item;choices.replaceChildren();validate();
     };
     choices.append(button);
    }
    finish('인식한 내용을 확인해 주세요. 틀린 부분은 직접 수정할 수 있습니다.');
   };
   rec.onnomatch=()=>{if(session===rec)finish(problems['no-speech'])};
   rec.onerror=e=>{
    if(session!==rec)return;
    if(hinted&&e.error==='phrases-not-supported'&&!listen.disabled)return fallback();
    finish(problems[e.error]||speechError);
    if(['not-allowed','service-not-allowed','audio-capture'].includes(e.error))setup.blocked();
   };
   rec.onend=()=>{if(session===rec)finish(problems['no-speech'],false)};
   rec.start();
  }catch(e){
   if(hinted&&e.name==='NotSupportedError')return fallback();
   finish(e.name==='NotAllowedError'?problems['not-allowed']:speechError);
   if(e.name==='NotAllowedError')setup.blocked();
  }
 }
 listen.onclick=start;
 document.body.append(box);
 watch.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['disabled','readonly','hidden','inert']});
 document.addEventListener('visibilitychange',onVisibility);
 window.addEventListener('pagehide',close);
 window.addEventListener('hashchange',close);
 try{box.showModal()}catch{close()}
}
