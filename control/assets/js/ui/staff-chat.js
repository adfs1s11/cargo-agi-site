import {inlineSpeech} from './staff-speech.js';
import {mic} from '../core/voice-dictation.js';
import {readButton,voiceSettings,stopVoice} from '../core/voice-tools.js?v=voice1';
import {canOpenPage,operationsRole} from '../core/workspace-access.js';
import {allowedGroups} from './menu-catalog.js';
import {workspaceAction,workspaceRpc} from '../core/supabase-session.js';
import {connectFreightSpeech} from '../core/logistics-speech.js?v=voice1';
import {understand,labels,koreaDay,fields,validDate,sensitive} from '../core/staff-chat-query.js';
const paths={
 delivery:'M2 5h12v12H8M2 17h1m11-9h4l4 5v4h-2m-6 0h1M2 9h6M2 13h3 M8 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0m12 0a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
 products:'M4 11l2-6h12l2 6M3 16v3h3v-2h12v2h3v-7l-2-2H5l-2 2v4Zm4-3h1m8 0h1',
 drivers:'M15 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M3 20v-1a6 6 0 0 1 6-5h4a6 6 0 0 1 6 5v1M18 6l2 2 3-4',
 equipment:'M4 16V7h11v10h-5m5-6h4l3 3v3h-2m-4 0h-1M6 10h6M6 13h4M9 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0m11 0a2 2 0 1 1-4 0 2 2 0 1 1 4 0M7 4h6',
 manual:'M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14M5 9h4m-4 4h3m7-4h4m-4 4h3',
 health:'M2 12h5l3-8 4 16 3-8h5M5 5h1m12 14h1',
 send:'M12 20V4m-7 7 7-7 7 7', reset:'M3 11a9 9 0 1 1 3 8M3 4v7h7', more:'M4 6h16M4 12h16M4 18h16',
 back:'M15 5l-7 7 7 7',next:'M9 5l7 7-7 7', plus:'M5 12h14M12 5v14', close:'M5 5l14 14M19 5 5 19',
 check:'M12 2l8 3v6q0 6-8 11-8-5-8-11V5zM8 11l3 3 5-5',due:'M5 13V9a7 7 0 0 1 14 0v4l2 4H3zM10 21h4',
 bot:'M5 9a7 7 0 0 1 14 0M4 10h16v9H4zM2 12v4m20-4v4M9 14h.01m6 0h.01M10 19v2h4'
};
const svg=name=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[name]+'"/></svg>';
const roles={admin:'관리자',dispatch:'배차',settlement:'정산',safety:'차량·안전',finance:'재무',executive:'경영진',forwarding:'포워딩',kgm_closing:'KGM 마감',field_inspector:'현장검차'};
const hints={kgm:'운송일 · 권역 · 도착지',equipment:'차량번호 · 보험 · 제원',drivers:'이름 · 차량번호',delivery:'운송일 · 차대번호',manual:'업무 절차 · 사용법',products:'브랜드 · 모델별 제원',health:'접속 · 이상 여부'};
const prompts={drivers:'기사 이름이나 차량번호를 입력해 주세요.',equipment:'운송차량 번호를 입력해 주세요. 끝 네 자리로도 찾을 수 있습니다.',products:'브랜드나 차종을 입력해 주세요. 예를 들어 “BYD” 또는 “모델 Y”로 찾을 수 있습니다.',manual:'궁금한 업무를 입력해 주세요. 권한에 맞는 직원 매뉴얼에서 찾아드립니다.'};
const errors={date:'갱신일은 오늘 이후 날짜로, 기존 만료일보다 늦게 입력해 주세요.',weight:'최대 적재중량은 총중량을 넘을 수 없습니다.',invalid:'입력 형식과 단위를 확인해 주세요.',same:'기존 값과 같습니다. 바꿀 값만 입력해 주세요.',stale:'다른 변경이 있거나 수정할 수 없는 차량입니다. 다시 조회해 주세요.',locked:'현재 원장 저장이 중지돼 있습니다.',expired:'확인 시간이 지났거나 다른 변경을 검토했습니다. 다시 조회해 주세요.'};
const status={active:'활동',idle:'대기',inactive:'비활동',retired:'퇴직·운행 종료',assigned:'배정',normal:'일반',pending:'대기',completed:'완료',delivered:'배송 완료',postponed:'연기',notshipped:'미출고',maintenance:'정비'};
const text=(...vs)=>vs.filter(Boolean).join(' · ');
const ktime=x=>{const t=Date.parse(x);return Number.isFinite(t)?new Date(t+32400000).toISOString().slice(5,16).replace('T',' '):'기록 없음'};
const format=(k,v)=>v==null||v===''?'미등록':fields[k]?.[2]?Number(v).toLocaleString('ko-KR')+' '+fields[k][2]:String(v);
function el(parent,tag,cls,value){
 const n=document.createElement(tag);n.className=cls||'';if(value!=null)n.textContent=value;parent.append(n);return n;
}
function btn(parent,label,act,cls='',icon=''){
 const b=el(parent,'button',cls,label);b.type='button';if(icon)b.insertAdjacentHTML('afterbegin',svg(icon));b.onclick=act;return b;
}
export function mountStaffChat(view,{profile,request,logout,back,demo=false}){
 connectFreightSpeech(demo?null:p=>workspaceRpc('mm_voice_terms',{p:{...p,app:'staff'}},{timeoutMs:5000}));
 const host=el(view,'div','sc-app');
 view.replaceChildren(host);
 host.innerHTML='<header class="sc-top"><button data-back aria-label="업무 화면으로 돌아가기">'+svg('back')+'</button><img src="assets/logo.png" alt="M&M통운"><div><h1>업무 챗봇</h1><small></small></div><button data-reset aria-label="대화 지우고 새로 시작">'+svg('reset')+'</button><button data-menu aria-label="내 메뉴" aria-expanded="false">'+svg('more')+'</button></header><div class="sc-drawer" hidden></div><div class="sc-scroll" role="log" aria-label="업무 대화" aria-live="polite" tabindex="0"></div><div class="sc-bottom"><div class="sc-tools"></div><div class="sc-feedback" role="status" hidden><span></span><button type="button" class="sc-cancel" hidden>취소</button></div><div class="sc-alternatives" aria-label="인식 후보"></div><form class="sc-compose"><button type="button" data-plus aria-label="업무 선택">'+svg('plus')+'</button><textarea rows="1" maxlength="100" autocomplete="off" enterkeyhint="send" placeholder="업무를 물어보세요" aria-label="질문 입력"></textarea><button type="button" class="sc-mic" disabled title="음성 입력" aria-label="질문 음성 입력" aria-pressed="false" aria-describedby="sc-privacy">'+mic+'</button><button class="sc-send" type="submit" aria-label="보내기">'+svg('send')+'</button></form><small id="sc-privacy">음성은 브라우저가 외부에서 처리할 수 있습니다. 개인정보는 말하지 마세요.</small></div>';
 const $=s=>host.querySelector(s),log=$('.sc-scroll'),bar=$('.sc-tools'),input=$('.sc-compose textarea'),drawer=$('.sc-drawer');
 let caps=[],waiting=false,serial=0,ctx={},activeForm=null,editBox=null,inactive,started=false;
 const voice=$('.sc-mic');
 if(!demo)$('#sc-privacy').append(' 사전 용어 집계는 음성 설정에서 끌 수 있습니다.');
 const settings=voiceSettings(true);
 $('[data-reset]').before(settings);
 const canDictate=()=>started&&!waiting&&!activeForm&&host.isConnected&&!view.hidden&&!document.hidden&&!host.closest('[inert]')&&!input.disabled;
 const speech=inlineSpeech(host,canDictate);
 function syncVoice(){
  settings.hidden=!started||view.hidden;
  voice.disabled=!canDictate();
  if(voice.disabled)speech.reset();
  $('.sc-send').disabled=voice.disabled||speech.busy();
 }
 const fieldStaff=!demo&&(operationsRole(profile.role)||profile.role==='admin');
 const has=k=>caps.includes(k)||fieldStaff&&(k==='work'||k==='dashboard'&&canOpenPage(profile.role,k));
 function jump(box,label,hash){
  btn(box,label,()=>{if(!waiting&&!demo){back();location.hash=hash}},'sc-action');
 }
 function workMenu(box){
  for(const group of allowedGroups(id=>canOpenPage(profile.role,id),true,true)){
   el(box,'p','',group.group);
   for(const item of group.items)jump(box,item.label,item.hash);
  }
 }
 function brief(box,k,res){
  if(k==='dashboard'){
   el(box,'p','',res.date+' 수입차 운송');
   el(box,'strong','','총 '+res.units+'대 · 배정 '+res.assignedUnits+'대 · 미배차 '+res.pendingUnits+'대');
   jump(box,'수입차 대시보드 열기','#/dashboard?date='+res.date);
   if(canOpenPage(profile.role,'board'))jump(box,'배차판 열기','#/board?date='+res.date);
  }else{
   el(box,'p','',res.day+' 안전사고 '+res.total+'건');
   for(const item of res.rows)el(box,'p','',text(item.driver,item.plate,item.type,status[item.status]||item.status));
   jump(box,'사고 조회·등록·수정','#/incidents');
  }
 }
 const menu=['delivery','products','drivers','equipment','manual','health'];
 const label=roles[profile.role]||'직원';
 const header=$('header small');
 header.textContent=demo?'체험용 · 가상 자료':'접속 권한 확인 중';
 function lock(state){
  waiting=state;host.setAttribute('aria-busy',String(state));
  syncVoice();
 }
 function clear(){
  stopVoice();
  serial++;ctx={};speech.reset();input.value='';speech.size();lock(false);input.placeholder='업무를 물어보세요';
  log.replaceChildren();bar.replaceChildren();activeForm=null;editBox=null;
  drawer.hidden=true;$('[data-menu]').setAttribute('aria-expanded','false');
 }
 function atEnd(n){
  requestAnimationFrame(()=>{if(n?.isConnected)log.scrollTop=Math.min(log.scrollHeight-log.clientHeight,n.offsetTop-10);});
 }
 function bubble(value='',byMe=false){
  const row=el(log,'div',byMe?'sc-user':'sc-reply');
  if(!byMe)el(row,'span','sc-avatar').innerHTML=svg('bot');
  const box=el(row,'div','sc-bubble');
  if(value)el(box,'p','',value);
  atEnd(row);return box;
 }
 // Only read the assistant's display fields. Omit questions, editable forms,
 // names, full vehicle identifiers, incident details and action labels.
 function spokenReply(box,k){
  if(!started||!box.isConnected)return '';
  const lines=[];
  const add=s=>{if(s)lines.push(s)};
  for(const item of box.children){
   if(item.matches('strong,h4,p,small')){
    if(item.classList.contains('sc-total'))add(item.textContent.replace(/^.*”\s*·?\s*/,''));
    else if(k!=='incidents'||!lines.length)add(item.textContent);
   }else if(item.matches('article.sc-result')){
    if(k!=='drivers'&&k!=='equipment'&&k!=='due')add(item.querySelector('h4,.sc-book')?.textContent);
    else if(k==='drivers')add('기사 정보');
    else add('운송차량');
    add(item.querySelector('.sc-article,.sc-excerpt')?.textContent);
    for(const row of item.querySelectorAll('.sc-line')){
     const title=row.firstElementChild.textContent;
     if(!['차대번호','기사 · 차량','운송차량','소속'].includes(title))add(title+' '+row.lastElementChild.textContent);
    }
   }
  }
  return lines.join('. ');
 }
 function again(box,call,label='다시 조회'){btn(box,label,call,'sc-action','reset')}
 function reset(){if(waiting&&activeForm?.dataset.saving)return;clear();start()}
 function navigation(){
  drawer.hidden=!drawer.hidden;$('[data-menu]').setAttribute('aria-expanded',String(!drawer.hidden));
 }
 $('[data-menu]').onclick=navigation;
 $('[data-back]').onclick=()=>demo?reset():back();
 $('[data-reset]').onclick=reset;
 btn(drawer,'새 대화',reset,'','reset');
 if(!demo){btn(drawer,'업무 화면',back);btn(drawer,'로그아웃',()=>{clear();logout()})}
 function tools(){
  bar.replaceChildren();
  if(!started)return;
  btn(bar,'업무 선택',()=>showChoices(),'sc-pill');
  if(fieldStaff)btn(bar,'현업 메뉴',()=>ask({op:'work'},'업무 바로가기'),'sc-pill');
  if(has('dashboard'))btn(bar,'수입차 현황',()=>ask({op:'dashboard',day:koreaDay()},'오늘 수입차 현황'),'sc-pill');
  if(has('incidents'))btn(bar,'안전사고',()=>ask({op:'incidents',day:koreaDay()},'오늘 안전사고'),'sc-pill');
  if(has('delivery'))btn(bar,'오늘 배송',()=>ask({op:'delivery',day:koreaDay()},'오늘 배송'),'sc-pill');
  if(has('kgm'))btn(bar,'KGM 배송',()=>ask({op:'kgm',day:koreaDay()},'KGM 배송'),'sc-pill');
  if(has('due'))btn(bar,'만료 차량',()=>ask({op:'due'},'보험·검사 만료 차량'),'sc-pill');
  btn(bar,'매뉴얼',()=>ask({op:'manual'},'업무 매뉴얼'),'sc-pill');
  btn(bar,'시스템 상태',()=>ask({op:'health'},'시스템 상태'),'sc-pill');
 }
 function choices(parent){
  const grid=el(parent,'div','sc-grid');
  for(const k of menu.map(x=>x==='delivery'&&!has(x)?'kgm':x).filter(has)){
   const b=btn(grid,'',()=>ask({op:k},labels[k]),'sc-tile sc-'+k);
   el(b,'span','sc-icon').innerHTML=svg(k==='kgm'?'delivery':k);
   const block=el(b,'span','sc-label');el(block,'b','',labels[k]);el(block,'small','',hints[k]);
  }
 }
 function showChoices(){
  if(waiting||!started)return;
  discard();ctx={};input.placeholder='업무를 물어보세요';choices(bubble('어떤 업무를 도와드릴까요?'));
 }
 $('[data-plus]').onclick=showChoices;
 function greet(){
  const area=el(log,'div','sc-welcome');
  const intro=el(area,'div','sc-intro');
  el(intro,'span','sc-shield',demo?'가상 자료로 체험 중':label+' · 개인 인증 완료').insertAdjacentHTML('afterbegin',svg('check'));
  const hi=el(intro,'h2','',profile.name?profile.name+'님, 안녕하세요.':'안녕하세요.');
  el(hi,'span','','무엇을 도와드릴까요?');
  choices(area);
  const tips=el(area,'div','sc-tips');
  el(tips,'h3','','이렇게 물어보세요');
  const items=[];
  if(has('due'))items.push(['보험·검사 만료 임박 차량',{op:'due'}]);
  if(has('delivery'))items.push(['내일 배송 일정 보여줘',{op:'delivery',day:koreaDay(1)}]);
  if(has('kgm'))items.push(['오늘 KGM 배송 조회',{op:'kgm',day:koreaDay()}]);
  if(has('preview'))items.push(['차량 보험 갱신하기',{op:'equipment',edit:'insurance'}]);
  if(has('products'))items.push(['BYD 상품차량 제원',{op:'products',q:'BYD'}]);
  items.push(['내 업무 메뉴 찾는 방법',{op:'manual',page:2}],['시스템 상태 확인',{op:'health'}]);
  for(const [txt,action] of items.slice(0,3))btn(tips,txt,()=>ask(action,txt),'sc-suggest','next');
  if(demo)el(area,'p','sc-demo','체험용 차량 12가1234 · 기사 김예시 · 저장은 이 창에서만 유지됩니다.');
  log.scrollTop=0;
 }
 function deny(){
  started=false;caps=[];clear();header.textContent='접근 확인 필요';
  const box=bubble('직원 인증이 만료되었거나 접근 권한이 바뀌었습니다. 개인 아이디로 다시 로그인해 주세요.');
  btn(box,'다시 로그인',logout,'sc-action');
 }
 async function start(){
  const id=++serial;started=false;lock(true);
  const b=bubble('내 업무 권한을 확인하고 있습니다…');
  try{
   const info=await request({op:'hello'});
   if(id!==serial)return;
   if(!Array.isArray(info?.caps))throw Error();
   caps=info.caps;started=true;lock(false);
   if(!demo)header.textContent='M&M통운 · '+label;
   log.replaceChildren();greet();
  }catch(e){
   if(id!==serial)return;
   lock(false);if([401,403].includes(e.status)||e.code==='42501')return deny();
   b.replaceChildren();el(b,'p','',e.code==='PGRST202'?'직원 챗봇 서버 연결을 준비하고 있습니다.':'권한 확인에 실패했습니다. 연결 상태를 확인해 주세요.');again(b,reset);
   if(!demo){btn(b,'서버 상태 확인',()=>location.assign('/recovery/'),'sc-action');btn(b,'로그아웃',logout,'sc-action')}
  }
 }
 function discard(){
  if(activeForm?.isConnected){activeForm.replaceChildren();el(activeForm,'small','sc-muted','입력을 닫았습니다. 변경 사항은 저장되지 않았습니다.')}
  activeForm=null;editBox=null;syncVoice();
 }
 function renderHealth(box,res){
  el(box,'strong','',res.db?'관제 서버 응답 정상':'관제 서버 확인 필요');
  el(box,'p','sc-muted',ktime(res.at)+' 기준 · 한국 시간');
  if(profile.role==='admin'){
   if(!Array.isArray(res.issues))el(box,'p','sc-warn','자동화 상태를 불러오지 못했습니다.');
   else{
    const scan=Date.parse(res.scan),old=!Number.isFinite(scan)||Date.parse(res.at)-scan>720000||res.alert;
    el(box,'p',old?'sc-warn':'sc-muted','마지막 자동 점검 '+ktime(res.scan)+(old?' · 갱신 확인 필요':''));
    el(box,'h4','','미해결 '+res.issues.filter(i=>i.opened).length+'건 · 이상 감지 '+res.issues.filter(i=>!i.opened).length+'건');
    for(const i of res.issues)el(box,'p','sc-warn',(i.opened?'미해결 · ':'감지 · ')+i.title);
    el(box,'p','sc-muted','최근 7일 복구 확인 '+res.resolved+'건');
   }
  }else el(box,'p','','현재 접속과 데이터베이스 응답을 확인했습니다. 자동화 장애 상세는 관리자에게 문의해 주세요.');
  again(box,()=>ask({op:'health'},'상태 새로고침'));
 }
 function edit(row,mode,prefill={}){
  if(waiting||!has('preview'))return;
  discard();
  const box=bubble();editBox=box;
  const form=activeForm=el(box,'form','sc-editor');syncVoice();
  el(form,'strong','',text(row.plateNo,mode==='insurance'?'보험·검사 갱신':'운송차량 제원'));
  el(form,'p','sc-muted','바꿀 항목만 입력해 주세요. 기존 값은 그대로 유지됩니다.');
  const inputs={};
  for(const [k,[name,type,unit]] of Object.entries(fields)){
   if((mode==='insurance')!==(type==='date'))continue;
   const l=el(form,'label','',name+(unit?' ('+unit+')':''));
   el(l,'small','sc-muted','현재 '+format(k,row[k]));
   const i=inputs[k]=el(l,'input');i.type=type==='year'?'text':type;i.name=k;i.autocomplete='off';i.maxLength=type==='year'?4:120;
   if(type==='number'){i.min='0.001';i.step='any';i.max='200000';i.inputMode='decimal'}
   if(type==='year'){i.pattern='(19|20)[0-9]{2}';i.inputMode='numeric'}
   if(type==='date'){i.min=koreaDay();i.value=prefill[k]||''}
  }
  const warn=el(form,'p','sc-warn');warn.setAttribute('role','alert');
  const act=el(form,'div','sc-pair');
  btn(act,'취소',discard,'sc-action');
  const submit=btn(act,'변경 검토',null,'sc-action sc-strong');submit.type='submit';
  form.onsubmit=ev=>{
   ev.preventDefault();if(waiting||activeForm!==form)return;
   const patch={};
   for(const [k,i] of Object.entries(inputs)){
    const val=i.value.trim();
    if(!val||val===String(row[k]??''))continue;
    if(i.type==='date'&&(!validDate(val)||val<koreaDay()||val<=(row[k]||''))){warn.textContent=errors.date;return}
    if(sensitive(val)){warn.textContent='연락처나 인증 정보는 입력하지 마세요.';return}
    patch[k]=i.type==='number'?Number(val):val;
   }
   if(!Object.keys(patch).length){warn.textContent='변경할 항목을 입력해 주세요.';return}
   approval({op:'preview',id:row.id,rev:row.rev,plate:row.plateNo,patch},row,form,mode,patch);
  };
  atEnd(box.parentElement);
 }
 async function approval(cmd,row,form,mode,patch){
  if(waiting||form!==activeForm)return;
  const id=++serial,save=cmd.op==='save';lock(true);
  if(save)form.dataset.saving='1';
  form.replaceChildren();el(form,'p','',save?'원장 반영을 확인하고 있습니다…':'수정 권한과 원장을 대조하고 있습니다…');
  try{
   const result=await request(cmd);
   if(id!==serial||form!==activeForm)return;
   form.replaceChildren();
   if(result.error){
    activeForm=null;
    el(form,'p','sc-warn',errors[result.error]||'변경 조건을 확인해 주세요.');
    if(['invalid','weight','date','same'].includes(result.error))btn(form,'다시 입력',()=>edit(row,mode,patch),'sc-action');
    else again(form,()=>ask({op:'equipment',q:row.plateNo},'차량 다시 조회'));
   }else if(save&&result.saved){
    activeForm=null;
    el(form,'strong','sc-good',row.plateNo+' · '+(result.repeat?'이미 저장된 요청입니다.':demo?'체험 화면에 반영했습니다.':'저장을 완료했습니다.'));
    again(form,()=>ask({op:'equipment',q:row.plateNo},'저장 결과 확인'),'최신 차량 정보 보기');
   }else if(!save&&result.ticket&&result.plate===row.plateNo){
    el(form,'strong','',result.plate+' · 변경 확인');
    for(const [k,v] of Object.entries(result.after)){
     el(form,'h4','',fields[k][0]);
     el(form,'p','sc-diff',format(k,result.before[k])+' → '+format(k,v));
    }
    el(form,'p','sc-muted',demo?'시험용 자료에만 적용됩니다.':'5분 이내 확인해 주세요. 저장하면 차량 원장에 반영됩니다.');
    const act=el(form,'div','sc-pair');
    btn(act,'취소',discard,'sc-action');
    btn(act,'확인 후 저장',()=>approval({op:'save',ticket:result.ticket},row,form,mode,patch),'sc-action sc-strong');
   }else throw Error();
  }catch(e){
   if(id!==serial)return;
   if([401,403].includes(e.status)||e.code==='42501')return deny();
   delete form.dataset.saving;form.replaceChildren();
   el(form,'p','sc-warn',save?'결과를 확인하지 못했습니다. 같은 요청의 저장 여부를 확인하세요.':'검토할 수 없습니다. 연결을 확인하세요.');
   again(form,()=>approval(cmd,row,form,mode,patch),save?'동일 요청 다시 확인':'검토 다시 시도');
   btn(form,'차량 다시 조회',()=>{activeForm=null;ask({op:'equipment',q:row.plateNo},'차량 다시 조회')},'sc-action');
  }finally{if(id===serial){lock(false);if(form.isConnected)atEnd(form.parentElement.parentElement)}}
 }
 function card(box,x,req){
  const k=req.op,c=el(box,'article','sc-result');
  const line=(title,value)=>{if(value!=null&&value!==''){const p=el(c,'div','sc-line');el(p,'span','',title);el(p,'b','',value)}};
  if(k==='manual'){
   const title=x.page+'쪽 · '+x.title;
   if(req.page){
    el(c,'h4','',title);el(c,'p','sc-article',x.body);
    btn(c,'매뉴얼 더 찾기',()=>ask({op:'manual'},'매뉴얼 더 찾기'),'sc-action');
   }else{
    btn(c,title,()=>ask({op:'manual',page:x.page},title),'sc-book','next');
    el(c,'p','sc-excerpt',x.body);
   }
   return;
  }
  if(k==='drivers'){
   el(c,'h4','',text(x.name||'이름 미등록',status[x.status]||x.status));
   line('소속',x.company);line('구분',x.category);line('운송차량',x.plateNo||'미연결');
   if(x.plateNo&&has('equipment'))btn(c,'운송차량 보기',()=>ask({op:'equipment',q:x.plateNo},'운송차량 '+x.plateNo),'sc-action');
   return;
  }
  if(k==='kgm'){
   el(c,'h4','',text('KGM',x.model));
   line('권역 · 도착지',text(x.region,x.destination)||'미등록');
   line('기사 · 차량',text(x.driver,x.plateNo)||'미지정');line('회전',x.turn);line('상태',status[x.status]||x.status||'미기록');return;
  }
  if(k==='delivery'){
   el(c,'h4','',text(x.brand,x.model)||'배차 정보');
   line('차대번호',x.vin||'미등록');line('운송 구간',(x.origin||'미등록')+' → '+(x.destination||'미등록'));
   line('배차 상태',status[x.status]||x.status||'상태 미기록');
   line('기사 · 차량',text(x.driver,x.plateNo)||'미지정');
   const a=Date.parse(x.departed),b=Date.parse(x.arrived);
   line('기사 앱',a<=Date.now()?(b>=a&&b<=Date.now()?'도착 '+ktime(x.arrived):'출발 '+ktime(x.departed)):'진행 기록 미확인');
   return;
  }
  if(k==='products'){
   el(c,'h4','',text(x.brand,x.model,x.trim)||'상품차량');
   line('공차중량',x.weightKg?Number(x.weightKg).toLocaleString('ko-KR')+' kg':'미등록');
  }else{
   el(c,'h4','',text(x.plateNo||'차량번호 미등록',x.structure||x.type));
   line('차명',text(x.manufacturer,x.model,x.year));line('상태',status[x.status]||x.status);line('적재 한도',x.capacity?x.capacity+'대':'미등록');
   for(const f of ['insuranceExpiry','inspectionExpiry']){
    const val=x[f],d=validDate(val)?Math.round((Date.parse(val)-Date.parse(koreaDay()))/86400000):null;
    line(fields[f][0],text(val||'미등록',d===null?'':d<0?'만료':d===0?'오늘 만료':d<=30?'D-'+d:''));
   }
   for(const f of ['maxLoadKg','grossWeightKg'])if(x[f])line(fields[f][0],format(f,x[f]));
  }
  if(k==='products'||x.lengthMm||x.widthMm||x.heightMm)line('길이·너비·높이',[x.lengthMm,x.widthMm,x.heightMm].map(v=>v||'–').join(' × ')+' mm');
  if(has('preview')&&x.id&&x.plateNo){
   const a=el(c,'div','sc-pair');
   btn(a,'보험·검사 갱신',()=>edit(x,'insurance',req.prefill),'sc-action');
   btn(a,'제원 입력',()=>edit(x,'spec'),'sc-action');
  }
 }
 function renderRows(box,req,res){
  if(!Array.isArray(res.rows))throw Error();
  const k=req.op,offset=req.offset||0;
  const suffix=['delivery','kgm'].includes(k)?' · 조회 전용':k==='due'?' · 만료 및 30일 이내':k==='manual'?' · 2026.12.28 개정':'';
  el(box,'strong','',labels[k]+suffix);
  if(k==='delivery'||k==='kgm'){
   if(has('kgm')&&has('delivery')){
    const other=k==='delivery'?'kgm':'delivery';
    btn(box,other==='kgm'?'KGM 배송 보기':'통합 배차판 보기',()=>ask({op:other,day:req.day},labels[other]),'sc-action');
   }
   const l=el(box,'label','sc-date','운송일');
   const i=el(l,'input');i.type='date';i.value=req.day;i.min='2000-01-01';i.max='2100-12-31';
   i.onchange=()=>{const next=i.value;i.value=req.day;if(validDate(next))ask({...req,day:next,offset:0},next+' 배송')};
   const a=el(box,'div','sc-pair');
   for(const [title,d] of [['어제',-1],['오늘',0],['내일',1]])btn(a,title,()=>ask({...req,day:koreaDay(d),offset:0},title+' 배송'),'sc-action');
   el(box,'p','sc-muted',k==='kgm'?'KGM 전용 배차판 · 취소 제외':'통합 배차판 · 취소·지원·중복 표시 건 제외. 기사 앱의 실제 기록만 표시합니다.');
  }
  if(k!=='manual')el(box,'small','sc-muted',ktime(res.at)+' 기준 · 한국 시간');
  if(!res.total){
   el(box,'p','','일치하는 결과가 없습니다. '+(k==='delivery'?'운송일과 차대번호를 확인해 주세요.':'다른 검색어로 찾아보세요.'));
   if(req.q)again(box,()=>ask({...req,q:'',offset:0,all:true},labels[k]+' 전체'),'전체 보기');
   return;
  }
  if(!req.page)el(box,'p','sc-total',text(req.q?'“'+req.q+'”':'',res.total+'건 중 '+(offset+1)+'–'+(offset+res.rows.length)+'건'));
  if(req.edit&&res.rows.length>1)el(box,'p','sc-warn','차량번호 전체를 확인하고 해당 차량의 수정 버튼을 누르세요.');
  for(const row of res.rows)card(box,row,req);
  if(res.total>6){
   const a=el(box,'div','sc-pair');
   for(const [title,step] of [['이전',-6],['다음',6]])if(offset+step>=0&&offset+step<res.total)
    btn(a,title,()=>ask({...req,offset:offset+step,all:true},title+' 결과'),'sc-action');
  }
  if(k==='equipment'&&res.total===1)ctx.plate=res.rows[0]?.plateNo;
  if(req.edit&&res.total===1&&res.rows[0]?.id&&has('preview'))edit(res.rows[0],req.edit,req.prefill);
 }
 async function ask(req,question){
  if(waiting||!started)return;
  stopVoice();
  discard();
  if(req.op==='home'){showChoices();return}
  if(req.op==='private'){bubble('인증번호나 개인 연락처는 채팅에 남기지 마세요. 이름이나 차량번호로 찾아 주세요.');return}
  if(question)bubble(question,true);
  const k=req.op,box=bubble();
  tools();
  const speak=()=>box.append(readButton(()=>spokenReply(box,k),'답변 듣기'));
  const note=t=>{el(box,'p','',t);if(!waiting)speak()};
  if(k==='unknown'){note('업무 이름과 검색할 내용을 함께 적어 주세요. 예를 들어 “기사 김예시”, “차량 1234”처럼 입력할 수 있습니다.');choices(box);return}
  if(k==='badDate'){note('실제 운송일을 확인해 주세요.');return}
  if(k==='readonly'){note('배송·배차는 채팅에서 조회만 가능합니다. 보험·검사와 차량 제원은 수정 권한이 있으면 저장할 수 있습니다.');if(fieldStaff)workMenu(box);return}
  if(!has(k)||req.edit&&!has('preview')){note('이 계정에 허용된 업무가 아닙니다. 메뉴 권한은 관리자에게 문의해 주세요.');return}
  if(k==='work'){workMenu(box);return}
  if(['kgm','delivery'].includes(k)&&!req.day)req.day=koreaDay();
  ctx={op:k==='due'?'equipment':k,day:req.day,q:req.q};
  input.placeholder=({drivers:'기사 이름 또는 차량번호',equipment:'차량번호 또는 끝 4자리',products:'브랜드 또는 모델명',manual:'매뉴얼에서 찾을 내용',delivery:'차대번호 또는 도착지',kgm:'KGM 차종 또는 도착지'})[k]||'업무를 물어보세요';
  if(!req.all&&!req.q&&!req.page&&prompts[k]){
   note(prompts[k]);btn(box,'전체 보기',()=>ask({...req,all:true},labels[k]+' 전체'),'sc-action');
   if(k==='equipment'&&has('due'))btn(box,'보험·검사 만료 차량',()=>ask({op:'due'},'보험·검사 만료 차량'),'sc-action');
   if(k==='manual')btn(box,'내 업무 메뉴 찾기',()=>ask({op:'manual',page:2},'메뉴 찾는 방법'),'sc-action');
   if(req.edit)ctx.edit=req.edit;
   input.focus({preventScroll:true});return;
  }
  const id=++serial;lock(true);
  note('권한과 최신 자료를 확인하고 있습니다…');
  try{
   const {op,day,q,offset,page}=req;
   const res=k==='dashboard'?await workspaceAction('dashboard.summary',{date:day,staffBrief:true}):await request({op,day,q,offset,page});
   if(id!==serial)return;
   lock(false);box.replaceChildren();
   if(res.error){note(errors[res.error]||'조회 조건을 확인하세요.');return}
   if(['dashboard','incidents'].includes(k)){
    if(k==='dashboard'&&(!Number.isFinite(res.units)||res.date!==day))throw Error('조회 기준 확인');
    brief(box,k,res);
    if(k==='incidents'&&(offset||0)+res.rows.length<res.total)btn(box,'다음 사고 보기',()=>ask({...req,offset:(offset||0)+6},day+' 사고 더 보기'),'sc-action');
   }else if(k==='health')renderHealth(box,res);else renderRows(box,req,res);
   speak();
  }catch(e){
   if(id!==serial)return;
   if([401,403].includes(e.status)||e.code==='42501')return deny();
   box.replaceChildren();note('자료를 불러오지 못했습니다. 네트워크와 서버 상태를 확인하세요.');
   again(box,()=>ask(req,'다시 조회'));
   if(!demo)btn(box,'접속 상태 확인',()=>location.assign('/recovery/'),'sc-action');
  }finally{if(id===serial){lock(false);if(!editBox)atEnd(box.parentElement)}}
 }
 $('.sc-compose').onsubmit=e=>{
  e.preventDefault();if(!started||waiting||speech.busy()||e.submitter?.disabled)return;
  const s=input.value.trim();if(!s)return;
  const req=understand(s,ctx);
  if(!demo&&!activeForm&&has(req.op)&&(!req.edit||has('preview')))speech.confirm(s);
  input.value='';speech.reset();
  if(req.op==='equipment'&&ctx.edit&&!req.edit)req.edit=ctx.edit;
  if(activeForm&&req.op!=='home'){atEnd(activeForm.parentElement.parentElement);input.placeholder='입력을 마치거나 취소해 주세요';return}
  ask(req,s);
 };
 const heartbeat=()=>{clearTimeout(inactive);inactive=setTimeout(()=>{
  if(activeForm?.dataset.saving==='1'){heartbeat();return}
  if(view.hidden||document.hidden){started=false;clear();return}
  reset();
 },10*60000)};
 for(const type of ['pointerdown','keydown'])host.addEventListener(type,heartbeat);
 window.addEventListener('pagehide',()=>{clearTimeout(inactive);clear();started=false},{once:true});
 async function checkAgain(){
  if(document.hidden||view.hidden||!host.isConnected)return;
  if(!started&&!waiting){reset();return}
  if(!started||waiting||demo){syncVoice();speech.size();return}
  const id=serial;
  host.classList.add('sc-checking');lock(true);
  try{
   const info=await request({op:'hello'});
   if(id!==serial)return;
   if(!Array.isArray(info?.caps)){deny();return}
   if(caps.length!==info.caps.length||caps.some(k=>!info.caps.includes(k)))reset();
  }catch{if(id===serial)deny()}
  finally{
   host.classList.remove('sc-checking');
   if(id===serial)lock(false);
   speech.size();
  }
 }
 function pause(){
  stopVoice();speech.reset();settings.hidden=true;drawer.hidden=true;
  $('[data-menu]').setAttribute('aria-expanded','false');
 }
 const monitor=new MutationObserver(syncVoice);
 monitor.observe(document.getElementById('app')||view,{attributes:true,attributeFilter:['inert']});
 window.addEventListener('pagehide',()=>monitor.disconnect(),{once:true});
 if(!demo){
  heartbeat();
  document.addEventListener('visibilitychange',checkAgain);
  window.addEventListener('pagehide',()=>document.removeEventListener('visibilitychange',checkAgain),{once:true});
 }
 start();
 return {pause,clear,resume(){heartbeat();checkAgain()}};
}
