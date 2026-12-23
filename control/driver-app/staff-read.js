import {pageTitle} from './touch-menu.js';
import {tips,wallet,learning} from './hub.js';
import {planHtml} from './safety-plans.js';
import {renderReview} from './my-review.js';
import {renderFreight} from './transport.js';
import {weeklyFreight} from './weekly-freight.js';

import {renderRegistration} from './registration.js';
import {renderPortWork} from './port-work.js';
import {renderGwangmyeong} from './gwangmyeong.js';
import {dailyForm} from './daily-check.js';
const when=v=>v?new Date(v).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}):'';
const status=s=>({submitted:'접수 완료',approved:'승인',reviewed:'검토 완료',returned:'보완 요청',rejected:'반려',pending:'확인 중',closed:'완료',moving:'운송 중',completed:'완료',pass:'양호',conditional:'주의',stop:'작업 중지',education:'교육',qualification:'자격'})[s]||s;
export async function driverReadView(view,{page,data,esc,rpc,open,review}){
 const get=(key,day=data.day)=>rpc('mm_admin_driver_read',{p_driver:data.driver,p_page:key,p_day:day});
 const active=()=>view.isConnected;
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
 // Keep markup, discard driver-side listeners. Never bind a write-capable RPC.
 const freeze=root=>{
  const copy=root.cloneNode(true);
  for(const el of copy.querySelectorAll('button,input,textarea,select,fieldset'))el.disabled=true;
  for(const form of copy.querySelectorAll('form'))form.onsubmit=e=>e.preventDefault();
  view.replaceChildren(copy);
 };
 const E=x=>esc(String(x??''));
 const line=(...args)=>args.filter(x=>x!==null&&x!==undefined&&x!=='').map(E).join(' · ');
 const card=(title,sub='',text='')=>'<article><strong>'+E(title)+'</strong><p>'+sub+'</p>'+(text?'<p class="read-body">'+E(text)+'</p>':'')+'</article>';
 const no=(s='표시할 내역이 없습니다.')=>'<p>'+E(s)+'</p>';
 const list=(arr,render)=>arr?.length?arr.map(render).join(''):no();
 const disabled=s=>'<button disabled type="button">'+E(s)+'</button>';
 const box=document.createElement('section');box.className='staff-read dh';
 view.replaceChildren(box);
 const title='<h1>'+E(pageTitle(page))+'</h1>';
 box.innerHTML=title+no('조회 중…');
 const err=()=>{if(active())box.innerHTML=title+no('조회 권한 또는 연결을 확인하세요. 위에서 새로고침할 수 있습니다.');};
 try{
  if(page==='review'){
   await get('review');if(!active())return;
   renderReview(view,{today,request:month=>review(data.driver,month)});return;
  }
  if(page==='freight'){
   const fetchOnly=(name,p)=>{
    if(name==='mm_driver_freight')return get('freight',p.p_month);
    if(name==='mm_driver_week')return p.p_issue?get('week',p.p_issue):get('weeks');
    throw Error('조회 전용');
   };
   renderFreight(view,{rpc:fetchOnly,today:data.day});
   const pending=weeklyFreight(view,fetchOnly);
   for(const b of view.querySelectorAll('[data-download],[data-file]')){b.onclick=null;b.hidden=true;}
   await pending;
   for(const b of view.querySelectorAll('[data-download],[data-file]')){b.onclick=null;b.hidden=true;}
   return;
  }
  if(page==='photos'){
   box.innerHTML=title+'<button data-tasks>요청받은 사진 제출·피드백</button><button data-reports>고장 신고</button>'+disabled('워터마크 사진 촬영')+no('휴대폰에만 저장된 사진은 조회할 수 없습니다.');
   box.querySelector('[data-tasks]').onclick=()=>open('tasks');box.querySelector('[data-reports]').onclick=()=>open('reports');return;
  }
  const vehicles=['daily','safety','tasks','registration','reports','vehiclePhotos'].includes(page)?await get('home'):[];if(!active())return;
  const plate=id=>vehicles.find(v=>v.id===id)?.plateNo||'';
  const equipment='<p>'+line(...vehicles.map(v=>v.plateNo))+'</p>';
  const signal=AbortSignal.abort();
  if(page==='registration'){
   renderRegistration(box,{vehicles,signal,onDirty:()=>{}});
   freeze(box);return;
  }
  const res=await get(page,page==='credits'?today:data.day);if(!active())return;
  box.innerHTML=title;
  if(page==='tips')return tips(box,res);
  if(page==='credits')return wallet(box,res,p=>get('credits',p.month+'-01'),active);
  let html='';
  if(page==='daily'){
   const checks=res.checks||[],last=checks[0];
   const items=last?.items?.length?last.items:res.items||[];
   const model={day:data.day,answers:last?.answers||{},vehicle:vehicles.find(v=>v.plateNo===last?.plateNo)?.id||vehicles[0]?.id,locked:!!last,confirmed:!!last};
   box.innerHTML=no(checks.length?checks.map(c=>line(c.plateNo,status(c.result?.outcome),when(c.createdAt))).join(' / ')+' · 최근 제출 기준':'선택일 제출 기록 없음 · 아래는 기본 양식입니다.')+dailyForm({vehicles},model,false,items,{O:'○ 양호','△':'△ 주의',X:'X 불량'});

   for(const note of box.querySelectorAll('[data-note]'))note.closest('label').hidden=!note.value;
   freeze(box);
   const shown=[...view.querySelectorAll('[data-answer]')].map(e=>e.closest('section'));
   if(shown.length>3){
    const controls=document.createElement('div');controls.className='rw-tabs';
    const show=n=>{shown.forEach((el,i)=>el.hidden=Math.floor(i/3)!==n);[...controls.children].forEach((el,i)=>el.setAttribute('aria-pressed',i===n?'true':'false'));};
    for(let n=0;n<Math.ceil(shown.length/3);n++){const b=document.createElement('button');b.type='button';b.textContent=(n+1)+'쪽';b.onclick=()=>show(n);controls.append(b);}
    view.querySelector('form').before(controls);show(0);
   }return;
  }else if(page==='plans')html=list(res.plans,p=>planHtml(p));
  else if(page==='tasks'){
   html=list(res.tasks,t=>card(t.title,line(when(t.due_at),status(t.latest?.status)||'미제출'),[t.body,t.instructions].filter(Boolean).join('\n')))+'<h2>처리 결과</h2>'+list(res.history,t=>card(t.title||'제출 내역',line(plate(t.vehicle_id),status(t.status),when(t.submitted_at)),t.review?.note||t.review?.message));
  }else if(page==='learning'){
   learning(box,res,{active,signal,demo:false,onDirty:()=>{},call:async()=>{throw Error('조회 전용');}});freeze(box);return;
  }else if(page==='reports'){
   html=equipment+disabled('고장·이상 신고')+list(res.reports,r=>card(plate(r.vehicle_id)||'고장 신고',line(r.payload?.date,r.payload?.location,status(r.status)),[r.payload?.description,...(r.events||[]).map(e=>[status(e.status),e.note].filter(Boolean).join(' · '))].filter(Boolean).join('\n')));
  }else if(page==='safety'){
   html=equipment+disabled('장비 현황 제출')+'<h2>내 점검 제출 이력</h2>'+list(res.inspections,r=>card(plate(r.vehicle_id)||'장비 현황',line(r.inspection?.date,status(r.status),when(r.submitted_at)),r.review?.note));
  }else if(page==='credentials'){
   html=list(res.deadlines,r=>card(r.kind,line(r.label,r.expiry||'만료일 미등록')))+disabled('서류 촬영·갱신')+'<h2>제출 내역</h2>'+list(res.submissions,r=>card(r.kind,line(status(r.status),when(r.created_at))));
  }else if(page==='vehiclePhotos'){
   html=equipment+disabled('차량·안전 사진 촬영')+'<h2>보관 중인 사진 · 최근 100건</h2>'+list(res,(r,i)=>card(r.caption,line(r.plate,when(r.at)),r.memo)+'<button class="secondary" data-photo="'+i+'">사진 보기</button>');
  }else if(page==='port'||page==='gwangmyeong'){
   const readOnly=async(name,p)=>{
    if(page==='port'&&name==='mm_port_driver'&&p.p_day===data.day&&!p.p_action)return res;
    if(page==='gwangmyeong'&&name==='mm_gm_turn_pool')return res;
    throw Error('조회 전용');
   };
   const controller=new AbortController();
   box.inert=true;
   if(page==='port')renderPortWork(box,{rpc:readOnly,today:data.day,esc});
   else renderGwangmyeong(box,{rpc:readOnly,signal:controller.signal,onDirty:()=>{}});
   await Promise.resolve();
   box.inert=false;
   freeze(box);controller.abort();return;
  }else html=no('기사 본인 전용 화면입니다.');
  box.insertAdjacentHTML('beforeend',html);
  for(const b of box.querySelectorAll('[data-photo]'))b.onclick=async()=>{
   if(b.nextElementSibling?.tagName==='IMG'){b.nextElementSibling.remove();b.textContent='사진 보기';return;}
   b.disabled=true;
   try{
    const image=await rpc('mm_vehicle_photos',{p_action:'image',p_data:{id:res[Number(b.dataset.photo)].id}});
    if(!active())return;
    if(!/^\/9j\/[a-z0-9+/=]+$/i.test(image.jpeg)||image.jpeg.length>300000)throw Error();
    const img=document.createElement('img');img.src='data:image/jpeg;base64,'+image.jpeg;img.alt='차량·안전 사진';b.after(img);b.textContent='사진 닫기';
   }catch{b.textContent='사진 열람 불가';}finally{b.disabled=false;}
  };
 }catch{err();}
}