import {stopVoice} from '../core/voice-tools.js?v=voice1';
import {sensitive} from '../core/staff-chat-query.js';
import {addKoreanHints,koreanText,speechOptions} from '../core/staff-speech-ko.js?v=voice1';
import {learnTerms,voiceEvidence,vocabulary} from '../core/logistics-speech.js?v=voice1';

const messages={
 'not-allowed':'마이크 권한이 필요합니다. 위쪽 음성 설정에서 확인해 주세요.',
 'service-not-allowed':'브라우저가 음성 인식을 차단했습니다. 키보드로 입력해 주세요.',
 'audio-capture':'마이크 연결을 확인하거나 사용 중인 다른 앱을 닫아 주세요.',
 'no-speech':'목소리가 들리지 않았습니다. 마이크를 눌러 다시 말씀해 주세요.',
 'network':'음성 인식에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.',
 'language-not-supported':'한국어 인식을 지원하지 않습니다. 키보드로 입력해 주세요.'
};
const privacy='비밀번호·인증번호·개인 연락처는 입력할 수 없습니다.';
const prompt='인식된 질문을 확인하고 보내기를 눌러 주세요.';
const failed='음성 입력을 마치지 못했습니다. 다시 시도하거나 직접 입력해 주세요.';
function personal(text){
 const normalized=text.replace(/[공영일이삼사오육칠팔구]/g,c=>String('영일이삼사오육칠팔구'.indexOf(c==='공'?'영':c)));
 return sensitive(text)||sensitive(normalized.replace(/(\d)[ .-]+(?=\d)/g,'$1'))||
  /(?:비밀\s*번호|인증\s*(?:번호|코드)|패스워드|otp)\s*(?:는|은)?\s*[\d공영일이삼사오육칠팔구]/i.test(text);
}
export function inlineSpeech(host,usable){
 const get=s=>host.querySelector(s),input=get('.sc-compose textarea'),mic=get('.sc-mic'),send=get('.sc-send');
 const hint=get('.sc-feedback'),state=get('.sc-feedback span'),cancel=get('.sc-cancel'),choices=get('.sc-alternatives');
 let current=null,noHints=false,pending=null;
 function size(){
  input.rows=1;
  input.rows=Math.min(5,Math.max(1,Math.round((input.scrollHeight-16)/24)));
 }
 function message(value='',error=false){
  state.textContent=value;hint.hidden=!value;hint.classList.toggle('sc-problem',error);
 }
 function tidy(){choices.replaceChildren();message();size()}
 function put(value){input.value=value;size();input.scrollTop=input.scrollHeight}
 function sendState(busy){
  send.disabled=busy||!usable();
  mic.setAttribute('aria-pressed',String(busy));
  mic.title=busy?'말하기 끝':'질문 음성 입력';mic.setAttribute('aria-label',mic.title);
  input.readOnly=busy;cancel.hidden=!busy;
  host.classList.toggle('sc-listening',busy);
 }
 function end(restore=true,abort=true){
  const c=current;
  if(!c)return;
  current=null;
  clearTimeout(c.timer);
  c.rec.onresult=c.rec.onstart=c.rec.onend=c.rec.onerror=c.rec.onnomatch=null;
  if(abort)try{c.rec.abort()}catch{}
  if(restore)put(c.original);
  sendState(false);
 }
 function reset(){pending=null;end();tidy()}
 function confirm(text){
  const snapshot=pending;pending=null;
  if(!snapshot||personal(text)||!text.startsWith(snapshot.prefix))return;
  learnTerms('staff',snapshot.evidence,text.slice(snapshot.prefix.length));
 }
 function failure(text){end();message(text,true)}
 function commit(c,interim=false){
  if(c!==current)return;
  if(!usable())return reset();
  const [value,...others]=c.options;
  if(!value)return failure(messages['no-speech']);
  if(!interim)pending={prefix:c.prefix.trimStart(),evidence:voiceEvidence(c.options.map(v=>v.slice(c.prefix.length)))};
  end(false);
  put(value);message(interim?'마지막으로 들린 내용입니다. 확인 후 보내 주세요.':prompt);
  const alternative=(candidate,label)=>{
   const b=document.createElement('button');b.type='button';b.textContent=label;
   b.onclick=()=>{
    if(current||!usable())return;
    put(candidate);tidy();
    if(candidate!==c.original)message(prompt);else pending=null;
   };
   choices.append(b);
  };
  for(const option of others.slice(0,3))alternative(option,option.slice(c.prefix.length));
  alternative(c.original,'입력 취소');
 }
 function begin(useHints=true){
  if(!usable())return;
  reset();stopVoice();
  const Speech=window.isSecureContext&&(window.SpeechRecognition||window.webkitSpeechRecognition);
  const policy=document.permissionsPolicy||document.featurePolicy;
  if(!Speech)return message('음성 인식을 지원하지 않습니다. 휴대폰 키보드의 마이크를 이용하세요.',true);
  if(policy?.allowsFeature?.('microphone')===false)return message('사이트에서 마이크 연결을 제한하고 있습니다. 키보드로 입력해 주세요.',true);
  if(input.value.length>=input.maxLength)return message('질문은 100자까지 입력할 수 있습니다.',true);
  try{
   const rec=new Speech(),original=input.value;
   input.blur();
   const c=current={rec,original,prefix:original+(!original||/\s$/.test(original)?'':' '),options:[]};
   rec.lang='ko-KR';rec.continuous=false;rec.interimResults=true;rec.maxAlternatives=5;
   const profile=vocabulary('staff');
   const hinted=useHints&&!noHints&&addKoreanHints(rec,profile);
   sendState(true);message('마이크 연결 중…');
   c.timer=setTimeout(()=>{if(current===c)failure('시간이 초과됐습니다. 짧게 나눠 말씀해 주세요.')},30000);
   rec.onstart=()=>{if(current===c&&!c.stopping)message('듣고 있습니다. 마이크를 다시 누르면 멈춥니다.')};
   rec.onresult=e=>{
    if(current!==c)return;
    if(!usable())return reset();
    const results=Array.from(e.results);
    const final=results.every(r=>r.isFinal),raw=results.map(r=>r[0]?.transcript||'').join(' ').trim();
    if(!final&&raw===c.last)return;
    c.last=raw;
    const values=(final?speechOptions(results,profile):raw?[koreanText(raw)]:[]).map(v=>c.prefix+v);
    if(!values.length){c.options=[];put(original);return}
    if(personal(values[0])||personal(c.prefix+raw))return failure(privacy);
    if(values[0].length>input.maxLength)return failure('100자를 넘었습니다. 짧게 나눠 말씀해 주세요.');
    c.options=values.filter(v=>v.length<=input.maxLength&&!personal(v));
    if(final)commit(c);
    else if(input.value!==values[0])put(values[0]);
   };
   rec.onend=()=>{if(current===c)commit(c,true)};
   rec.onnomatch=()=>{if(current===c)failure(messages['no-speech'])};
   rec.onerror=e=>{
    if(current!==c)return;
    if(hinted&&e.error==='phrases-not-supported'&&!c.options.length&&!c.stopping){
     noHints=true;end();begin(false);return;
    }
    failure(messages[e.error]||failed);
   };
   try{rec.start()}catch(e){
    if(hinted&&e.name==='NotSupportedError'){noHints=true;end();begin(false);return}
    throw e;
   }
  }catch(e){failure(e.name==='NotAllowedError'?messages['not-allowed']:failed)}
 }
 mic.onclick=()=>{
  if(!current)return begin();
  const c=current;
  if(c.stopping)return;
  c.stopping=true;message('마지막 말을 확인하고 있습니다…');
  clearTimeout(c.timer);c.timer=setTimeout(()=>commit(c,true),2200);
  try{c.rec.stop()}catch{commit(c,true)}
 };
 cancel.onclick=reset;
 input.addEventListener('input',tidy);
 input.addEventListener('keydown',e=>{
  if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229){
   e.preventDefault();if(!current&&!send.disabled)input.form.requestSubmit();
  }
 });
 host.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&current){e.preventDefault();reset()}
 },true);
 host.addEventListener('click',e=>{
  if(!e.target.closest('.sc-bottom')||e.target.closest('.sc-tools,[data-plus]'))reset();
 },true);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)reset()});
 window.addEventListener('hashchange',reset);
 window.addEventListener('pagehide',reset,{once:true});
 return {reset,confirm,size,busy:()=>!!current};
}
