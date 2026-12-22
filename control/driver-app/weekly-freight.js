import {loadTool} from './lazy-tool.js';

const range=issue=>[7,1].map(n=>new Date(Date.parse(issue+'T00:00:00Z')-86400000*n).toISOString().slice(0,10)).join(' ~ ');
let pending;
export function watchWeek(slot,rpc,open){
 clearTimeout(pending);
 async function check(){
  if(!slot.isConnected)return;
  try{
   const list=await rpc('mm_driver_week',{p_issue:null});
   if(!slot.isConnected)return;
   const unread=list.filter(r=>r.unread);slot.replaceChildren();
   if(unread.length){
    const b=document.createElement('button');b.type='button';
    b.textContent='주간 운송 내역 도착 · 미확인 '+unread.length+'건 · 확인하기';
    b.onclick=()=>open(unread[0].issue);slot.append(b);
   }
  }catch{slot.textContent='주간 알림 확인 지연 · 내 정산에서 다시 확인하세요.';}
  if(slot.isConnected)pending=setTimeout(check,60000);
 }
 check();
}
export async function weeklyFreight(view,rpc,initial){
 const box=document.createElement('section');view.prepend(box);
 box.innerHTML='<h1>주간 운송 내역</h1><p>직전 일요일과 월~토 운송분 · 일요일 15시 공지</p><label>운송 기간 <select data-week disabled></select></label> <button data-file disabled>주간 엑셀 다운로드</button><p data-state role="status">공지 확인 중…</p><div data-detail></div>';
 const sel=box.querySelector('select'),file=box.querySelector('[data-file]'),status=box.querySelector('[data-state]'),detail=box.querySelector('[data-detail]');
 let seq=0;
 async function show(save=false){
  const issue=sel.value,t=++seq;
  file.disabled=true;detail.replaceChildren();status.textContent='본인 운송 내역 확인 중…';
  try{
   const XLSX=save?await loadTool('XLSX'):null;
   if(t!==seq||!box.isConnected)return;
   const rows=await rpc('mm_driver_week',{p_issue:issue,p_seen:true});
   if(t!==seq||!box.isConnected)return;
   if(!rows.length)throw Error('발행 내역을 다시 확인하세요.');
   const priced=r=>Object.hasOwn(r,'amount')&&Number(r.amount)>0;
   const money=rows.some(priced);
   sel.selectedOptions[0].textContent=range(issue);
   status.textContent=rows.length+'건 · '+(money?'확정된 건별 지급 운송료만 표시합니다. 공급가 기준이며 부가세는 별도입니다.':'운송 내역만 표시합니다.');
   for(const r of rows){
    const a=document.createElement('article'),title=document.createElement('b'),p=document.createElement('p');
    title.textContent=r.date+' · '+r.origin+' → '+r.destination;
    p.textContent=[r.vin,r.model,r.units+'대'].filter(Boolean).join(' · ');a.append(title,p);
    if(priced(r)){const price=document.createElement('strong');price.textContent='지급 운송료 '+Number(r.amount).toLocaleString('ko-KR')+'원';a.append(price);}
    detail.append(a);
   }
   file.disabled=false;
   if(save){
    const book=XLSX.utils.book_new(),sheet=XLSX.utils.aoa_to_sheet([
     ['운송일','차대번호','차종','출발지','도착지','대수',...(money?['지급 운송료(공급가)']:[])],
     ...rows.map(r=>[r.date,r.vin,r.model,r.origin,r.destination,r.units,...(priced(r)?[Number(r.amount)]:[])])]);
    sheet['!cols']=[14,24,24,24,24,8,24].map(wch=>({wch}));
    XLSX.utils.book_append_sheet(book,sheet,'주간 운송 내역');
    XLSX.writeFile(book,'주간운송_'+issue+'.xlsx');
   }
  }catch(e){if(t===seq)status.textContent='조회·저장 확인 필요 · '+e.message;}
 }
 try{
  const items=await rpc('mm_driver_week',{p_issue:null});
  if(!items.length){status.textContent='아직 발행된 주간 운송 내역이 없습니다.';return;}
  for(const x of items)sel.add(new Option(range(x.issue)+(x.unread?' · 새 공지':''),x.issue));
  if(items.some(x=>x.issue===initial))sel.value=initial;
  sel.disabled=false;sel.onchange=()=>show();file.onclick=()=>show(true);await show();
 }catch(e){status.textContent='주간 내역 조회 실패 · '+e.message;}
}
