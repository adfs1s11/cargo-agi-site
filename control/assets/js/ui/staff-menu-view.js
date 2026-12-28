import {esc,openModal,todayStr,toast} from '../core/utils.js';
import {workspaceRpc,workspaceProfile,workspaceWrite} from '../core/supabase-session.js';
import {canOpenPage} from '../core/workspace-access.js';
import {menuLabel} from './menu-catalog.js';
const dated=new Set('board dashboard mail-flags formation partner-orders lotte-board port-import port-export monthly-history load-efficiency kgm-import kgm kgm-notify forwarding forwarding-orders forwarding-containers forwarding-advances forwarding-settlement schedule fleet evaluation customer-share agent-app-admin safety vehicle-safety driver-safety incidents sale-closing purchase-closing actual-review port-closing settlement'.split(' '));
const label=v=>v==null||v===''?'—':typeof v==='boolean'?(v?'예':'아니오'):String(v);
const status={normal:'일반',pending:'미배차',assigned:'배정',departed:'출발',transit:'운송중',delivered:'도착',completed:'완료',cancelled:'취소',active:'사용',closed:'마감',sale:'매출',purchase:'매입'};
const fields=['date','customer','brand','model','vin','origin','destination','count','driver','vehicleNo','turn','status'];
function editor(result,row,finished,valid){
 const roster=result.drivers||[],old=row?Object.fromEntries(fields.map((k,i)=>[k,row.cells[i]??''])):{};
 const exists=roster.some(x=>x[0]===row?.driver_id);
 let saving=false;
 openModal({title:row?'배차 수정':'배차 등록',sub:'배차 원장 · 직접 입력',size:'wide',canDismiss:()=>!saving,
  body:`<form id="delegate-order" class="form-grid">${fields.slice(0,8).map((k,i)=>`<label class="field">${esc(result.headers[i])}<input class="input" name="${k}" type="${k==='date'?'date':k==='count'?'number':'text'}" ${k==='count'?'min="1" max="1000" step="1"':'maxlength="200"'} ${['brand','vin'].includes(k)?'':'required'} value="${esc(old[k]??(k==='date'?result.day:k==='count'?1:''))}"></label>`).join('')}
   <label class="field">기사 · 차량<select name="crew" class="select">${row&&!exists&&old.driver?'<option value="keep">현재 배정 유지 · '+esc(old.driver)+'</option>':''}<option value="">미배차</option>${roster.map(([id,name,plate],i)=>'<option value="'+i+'" '+(row?.driver_id===id?'selected':'')+'>'+esc(name)+' · '+esc(plate||'차량 미등록')+'</option>').join('')}</select></label>
   <label class="field">회전<input class="input" name="turn" type="number" required min="1" max="99" step="1" value="${esc(Number(old.turn)||1)}"></label></form>
   <p class="small muted">저장 시 공용 원장에 반영됩니다. 마감 월이나 확정된 편성은 수정할 수 없습니다.</p><p role="alert"></p>`,
  foot:'<button class="btn" type="button" data-close>취소</button><button class="btn btn-primary" type="submit" form="delegate-order">배차 저장</button>',
  onMount(el,close){
   const form=el.querySelector('form'),alert=el.querySelector('[role=alert]'),before=new FormData(form);
   form.onsubmit=async e=>{
    e.preventDefault();if(saving||!valid())return;
    const fd=new FormData(form),patch={};
    for(const k of [...fields.slice(0,8),'turn']){
     const v=fd.get(k).trim();if(row&&v===before.get(k).trim())continue;
     patch[k]=['count','turn'].includes(k)?Number(v):v;
    }
    const crew=fd.get('crew');
    if(!row||crew!==before.get('crew')){
     const [driverId='',driver='',vehicleNo='']=crew===''?[]:roster[Number(crew)];
     if(driver&&!vehicleNo){alert.textContent='차량이 등록된 기사를 선택하세요.';return;}
     Object.assign(patch,{driverId,driver,vehicleNo,status:driver?'assigned':'pending'});
    }
    if(!Object.keys(patch).length){alert.textContent='변경할 내용을 입력하세요.';return;}
    const data={...old,...patch};
    if(!confirm(data.date+' · '+data.customer+' · '+data.origin+' → '+data.destination+'\n'+(data.driver||'미배차')+' · '+data.count+'대'+(row?' 수정':' 등록')+'할까요?'))return;
    const command={mutationId:crypto.randomUUID(),accessRevision:result.accessRevision,revision:result.revision,changes:[{store:'dispatch',key:row?.id||'dispatch_'+crypto.randomUUID(),revision:row?.rev??0,patch}]};
    saving=true;el.querySelector('[type=submit]').disabled=true;alert.textContent='저장 중…';
    try{
     const receipt=await workspaceWrite(command);
     if(receipt?.records!==1)throw Error('저장 여부를 확인하세요.');
     saving=false;close();toast('배차를 저장했습니다.','success');finished(data.date);
    }catch(e){saving=false;alert.textContent=e.message+' · 창을 닫고 원장을 다시 조회하세요.';}
   };
  }
 });
}
export default async function renderGrant(view,id,params){
 const who=workspaceProfile(),board=id==='board',day=/^20\d\d-\d\d-\d\d$/.test(params.get('date'))?params.get('date'):todayStr();
 const valid=()=>view.isConnected&&workspaceProfile()?.id===who.id&&workspaceProfile()?.accessRevision===who.accessRevision&&canOpenPage(who.role,id);
 const single=['fleet','schedule'].includes(id);
 const native=board&&!['executive','forwarding'].includes(who.role);
 const notes={'evaluation':'기사별 배차 건수와 운행일수를 표시합니다.','schedule':'선택일 기준의 운행 방식과 예외 일정입니다.','fleet':'명부 기준의 기사와 차량, 운행 상태입니다.','load-efficiency':'차량 회전별 배차 건수입니다.','dispatch-reference':'등록된 순번표와 기준 시트 목록입니다.','forwarding-settlement':'건별 정산 항목 수를 표시합니다.','forwarding-advances':'건별 대납 항목 수를 표시합니다.','monthly-history':'과거 운송 이력 조회 전용입니다.','driver-app-admin':'계정 사용 상태만 확인할 수 있습니다.'};
 view.innerHTML=`<section class="card card-pad"><div class="row"><h2>${esc(menuLabel(id))}</h2><span data-scope class="badge"></span>${native?'<a class="btn" href="#/board">배차판으로</a>':''}<button class="btn btn-primary" hidden data-new>배차 등록</button></div>
 <p class="small muted">${esc(notes[id]||'')} 별도 위임된 업무 범위의 정보만 표시합니다.</p>
 <form class="row" data-range><span ${dated.has(id)?'':'hidden'}><input class="input" aria-label="시작일" type="date" required value="${day}" name="start"><input class="input" aria-label="종료일" type="date" ${single?'hidden':''} value="${day}" name="end"></span>
 <button class="btn btn-primary">조회</button><input class="input" type="search" aria-label="현재 페이지 검색" placeholder="현재 페이지 검색"></form><p role="status"></p>
 <div class="scroll-x" data-table></div><div class="row"><button class="btn" data-prev disabled>이전</button><button class="btn" data-next disabled>다음</button></div></section>`;
 const $=s=>view.querySelector(s),form=$('form'),q=$('[type=search]'),msg=$('[role=status]'),table=$('[data-table]'),add=$('[data-new]');
 let offset=0,data,ticket=0;
 const fmt=(v,k)=>['공급가','부가세'].includes(k)&&v!=null&&Number.isFinite(Number(v))?Number(v).toLocaleString('ko-KR'):(['단계','결과','상태','구분','처리단계'].includes(k)&&Object.hasOwn(status,v)?status[v]:label(v));
 function paint(){
  if(!data||!valid())return;
  const rows=data.rows.map((item,i)=>({...item,i})).filter(r=>r.cells.some((v,i)=>fmt(v,data.headers[i]).toLowerCase().includes(q.value.toLowerCase().trim())));
  msg.textContent=(offset/150+1)+'페이지 · '+rows.length+'건 표시'+(data.next?' · 다음 페이지 있음':'');
  table.innerHTML='<table class="data"><thead><tr>'+(data.boardEdit?'<th>배차</th>':'')+data.headers.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+(data.boardEdit?'<td>'+((r.fixed||!['','normal','assigned','pending'].includes(r.cells[11]||''))?'수정 제한':'<button type="button" class="btn btn-sm" data-row="'+r.i+'">수정</button>')+'</td>':'')+r.cells.map((v,i)=>'<td>'+esc(fmt(v,data.headers[i]))+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
  if(!rows.length)msg.textContent='조회 결과가 없습니다.'+(data.next?' 다음 페이지를 확인하세요.':'');
 }
 const edit=r=>{if(!valid()||!data?.boardEdit||r?.fixed)return;const active=data;
  editor(data,r,d=>{if(valid()){form.elements.start.value=form.elements.end.value=d;q.value='';read(0);}},()=>valid()&&data===active);
 };
 add.onclick=()=>edit(null);table.onclick=e=>{const b=e.target.closest('[data-row]');if(b)edit(data.rows[Number(b.dataset.row)]);};
 async function read(start){
  const token=++ticket;data=null;table.replaceChildren();add.hidden=true;msg.textContent='업무 자료를 확인하고 있습니다.';
  $('[data-prev]').disabled=$('[data-next]').disabled=true;
  try{
   const from=form.elements.start.value,end=single?from:form.elements.end.value;
   if(!from||!end||end<from)throw Error('기간을 확인하세요.');
   const result=await workspaceRpc('mm_menu_view',{p_menu:id,p_from:from,p_to:end,p_offset:start});
   if(token!==ticket||!valid())return;
   if(result.menu!==id||result.accessRevision!==who.accessRevision)throw Error('권한이 변경되었습니다. 다시 로그인하세요.');
   data={...result,day:from};offset=start;
   $('[data-scope]').textContent=data.boardEdit?'등록·수정 가능':'추가 업무 · 조회 전용';
   add.hidden=!data.boardEdit;$('[data-prev]').disabled=!offset;$('[data-next]').disabled=!data.next;paint();
  }catch(e){if(valid()&&token===ticket)msg.textContent=e.message+' · 권한과 조회 기간을 확인하세요.';}
 }
 q.oninput=paint;form.onsubmit=e=>{e.preventDefault();read(0);};
 form.querySelectorAll('input[type=date]').forEach(input=>input.onchange=()=>{ticket++;data=null;table.replaceChildren();add.hidden=true;$('[data-prev]').disabled=$('[data-next]').disabled=true;msg.textContent='변경한 기간을 조회하세요.';});
 $('[data-prev]').onclick=()=>read(Math.max(0,offset-150));$('[data-next]').onclick=()=>read(offset+150);
 await read(0);
}
