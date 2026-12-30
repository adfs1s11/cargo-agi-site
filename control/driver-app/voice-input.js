import {mic,openDictation} from '../assets/js/core/voice-dictation.js';
import {connectFreightSpeech} from '../assets/js/core/logistics-speech.js?v=voice1';
import {sessionOwner,syncVoiceTerms} from './api.js';
import {lastDigits,readButton,voiceSettings} from '../assets/js/core/voice-tools.js?v=voice1';
// Only these driver fields accept dictation. Login, VIN verification, staff views and
// report actions are deliberately outside this module.
const fieldSelector=[
 '.yard-list input[type="search"]','#nc-search','input[type="search"][data-search]',
 'input[type="search"][aria-label="정보 게시판 검색"]',
 'textarea[data-note]','textarea[name="note"]','textarea[name="description"]'
].join(',');
function fieldName(field){
 if(field.id==='nc-search')return '공지 검색';
 if(field.hasAttribute('data-search'))return '차량 번호 검색';
 if(field.closest('.yard-list'))return '내 배차 검색';
 if(field.type==='search')return '정보 게시판 검색';
 if(field.name==='description')return '고장 증상';
 return field.name==='note'?'요청 답변':'점검 메모';
}
const usable=field=>field.isConnected&&!field.matches(':disabled,[readonly]')&&!field.closest('[hidden],[inert]')&&!!field.closest('#app #content');
function attach(field){
 if(field.dataset.dictationReady)return;
 const isSearch=field.type==='search';
 const button=document.createElement('button');
 button.type='button';button.className='driver-mic';
 button.setAttribute('aria-label',fieldName(field)+' 음성 입력');
 button.title='음성 입력';
 button.innerHTML=mic+(isSearch?'':'음성 입력');
 button.onclick=()=>openDictation(field,{title:fieldName(field),usable});
 field.dataset.dictationReady='true';
 const label=field.closest('label');
 if(isSearch){
  const anchor=label||field;
  const row=document.createElement('div');row.className='driver-voice-search';
  anchor.before(row);row.append(anchor,button);
 }else{
  (label||field).after(button);
 }
}
function attachReaders(host){
 const identity=host.parentElement.querySelector('.driver-identity');
 if(!identity||identity.querySelector('.tag'))return;
 if(!identity.querySelector('.mm-voice-settings')){
  const live=sessionOwner()&&!identity.previousElementSibling?.matches('.notice');
  connectFreightSpeech(live?syncVoiceTerms:null);
  identity.append(voiceSettings());
 }
 for(const title of host.querySelectorAll('.run-group h3:not([data-read])')){
  const group=title.closest('.run-group');
  title.dataset.read='yes';
  title.append(readButton(()=>{
   const lines=[title.firstChild.textContent,title.querySelector('small').textContent];
   for(const row of group.querySelectorAll('.yard-jump')){
    lines.push([lastDigits(row.querySelector('.yard-end').textContent),row.querySelector('small').textContent,
     '도착지 '+row.querySelector('b').textContent,row.querySelector('.yard-slot').textContent].filter(Boolean).join(', '));
   }
   return lines.join('. ');
  },'회전 듣기'));
 }
 for(const card of host.querySelectorAll('.run-card:not([data-read])')){
  const route=card.querySelector('.run-route');
  if(!route)continue;
  card.dataset.read='yes';
  const value=s=>card.querySelector(s)?.textContent;
  route.after(readButton(()=>[value('.run-meta span'),value('.goods-model'),lastDigits(value('.goods-vin')),
   value('.run-route'),value('.location strong')||value('.location'),value('.location small'),
   value('.route-note div')].filter(Boolean).join('. '),'배차 듣기'));
 }
 for(const body of host.querySelectorAll('.nc-body:not([data-read])')){
  const title=body.parentElement.querySelector(':scope > h1');
  if(!title)continue;
  body.dataset.read='yes';
  body.before(readButton(()=>title.textContent+'. '+body.textContent,'내용 듣기'));
 }
}
const root=document.querySelector('body.mm-driver #app');
if(root&&typeof HTMLDialogElement!=='undefined'){
 const sync=()=>{
  const host=root.querySelector('#content');
  if(!host)return;
  attachReaders(host);
  for(const field of host.querySelectorAll(fieldSelector)){
   if(!field.dataset.dictationReady)attach(field);
   const anchor=field.closest('label')||field;
   const button=anchor.nextElementSibling;
   const hide=!usable(field);
   if(button?.classList.contains('driver-mic')&&button.hidden!==hide)button.hidden=hide;
  }
 };
 const watch=new MutationObserver(sync);
 watch.observe(root,{subtree:true,childList:true,attributes:true,attributeFilter:['disabled','readonly','hidden','inert']});
 sync();
}
