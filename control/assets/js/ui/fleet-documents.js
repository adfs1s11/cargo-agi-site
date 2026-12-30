import {state} from '../core/data.js';
import {esc,openModal,toast,dday,todayStr,loadWorkbookLibrary} from '../core/utils.js';
import {workspaceProfile,workspaceSession,workspaceRpc,fleetDocumentFile} from '../core/supabase-session.js';
import {confirmSupabaseSaved,reloadSupabase} from '../core/supabase-cloud.js';
import {REGISTRATION_FIELDS,cleanRegistrationFields,matchRegistration,registrationValues} from '../core/vehicle-registration.js';
import {readDocument,kinds,eventTypes,hash,checkFile} from './fleet-document-reader.js';

const all=Object.keys(kinds);
const extended=[['insurer','보험사','text'],['insuranceStart','보험 시작일','date'],['insuranceExpiry','보험 만료일','date'],['inspectedAt','검사일','date'],['inspectionResult','검사 결과','text']];
const names=Object.fromEntries([...REGISTRATION_FIELDS,...extended]);
const columns=k=>['registration','registryA'].includes(k)?REGISTRATION_FIELDS:
 REGISTRATION_FIELDS.filter(([key])=>['plateNo','vin'].includes(key)||k==='inspection'&&key.startsWith('inspection'))
 .concat(k==='insurance'?extended.slice(0,3):k==='inspection'?extended.slice(3):[]);
const stamp=x=>x?new Date(x).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'short',timeStyle:'short'}):'';
const fail=e=>toast(e.message||'서류 처리 실패','error',7500);
const short=x=>esc(String(x??'')||'—');
const table=(head,body)=>`<div class="table-wrap"><div class="table-scroll"><table class="data"><thead><tr>${head.map(t=>'<th>'+esc(t)+'</th>').join('')}</tr></thead><tbody>${body}</tbody></table></div></div>`;
function option(value,title,chosen){return `<option value="${esc(value)}" ${chosen===value?'selected':''}>${esc(title)}</option>`;}
function sessionGuard(){
 const nonce=workspaceSession()?.nonce;
 return ()=>{
  if(!nonce||workspaceSession()?.nonce!==nonce||workspaceProfile()?.role!=='admin')throw Error('관리자 로그인을 확인하세요.');
 };
}
async function call(action,p={}){
 const guard=sessionGuard();guard();
 const result=await workspaceRpc('mm_fleet_docs',{p_action:action,p});guard();return result;
}
function present(file,tab,name){
 const url=URL.createObjectURL(file);
 setTimeout(()=>URL.revokeObjectURL(url),300000);
 if(tab){tab.opener=null;tab.location.replace(url);}
 else{const a=document.createElement('a');a.href=url;a.download=name;a.click();}
}
function newTab(){
 const tab=window.open('about:blank','_blank');
 if(!tab)throw Error('원본을 보려면 이 사이트의 팝업을 허용하세요.');
 return tab;
}
async function original(doc,kind){
 const tab=kind==='download'?null:newTab();
 try{
  const guard=sessionGuard();
  const info=await call(kind,{id:doc.id});
  const blob=await fleetDocumentFile(info.path);
  await checkFile(blob);
  if(blob.type!==info.mime||blob.size!==doc.bytes||await hash(blob)!==info.digest)throw Error('원본 검증에 실패했습니다.');
  guard();
  present(blob,tab,[doc.fields.plateNo,kinds[doc.kind],doc.issued].join('_')+'.'+info.path.split('.').pop());
  if(kind==='print')toast('열린 원본의 인쇄 버튼 또는 Ctrl+P를 사용하세요.','info',8000);
 }catch(e){tab?.close();throw e;}
}
function controls(){return '<button class="btn btn-sm" data-act="open">원본 보기</button> <button class="btn btn-sm" data-act="print">인쇄용 열기</button> <button class="btn btn-sm" data-act="download">저장</button>';}
function urgency(value){
 const n=dday(value);return n==null||!Number.isFinite(n)?'미입력':n<0?'만료':n===0?'오늘 만료':n<=30?'D-'+n:'정상';
}
function overview(data){
 const map=new Map(data.map(d=>[d.vehicle+'|'+d.kind,d]));
 return state.equipment.map(e=>{
  const docs=all.map(k=>map.get(e.id+'|'+k));
  const terms=[e.insuranceExpiry,registrationValues(e).inspectionExpiry];
  const levels=terms.map(urgency);
  const due=terms.map(dday).filter(Number.isFinite);
  const labels=docs.map(d=>d?(d.approved?'확인 ':'대기 ')+d.issued:'미등록');
  return {e,docs,labels,terms,levels,due:due.length?Math.min(...due):Infinity,
   row:[e.plateNo,e.retiredKind?'운영 종료':'관리',...labels,...terms.flatMap((t,i)=>[t||'',levels[i]])]};
 }).sort((a,b)=>a.due-b.due||String(a.e.plateNo).localeCompare(String(b.e.plateNo),'ko'));
}
const overviewHead=['차량번호','상태',...Object.values(kinds),'보험 만료일','보험 알림','검사 만료일','검사 알림'];
async function workbook(rows){
 const guard=sessionGuard(),X=await loadWorkbookLibrary();guard();
 const book=X.utils.book_new();
 const sheet=X.utils.aoa_to_sheet([overviewHead,...rows.map(r=>r.row.map(v=>String(v||'')))]);
 sheet['!cols']=overviewHead.map((_,i)=>({wch:i>=2&&i<7?20:16}));
 sheet['!autofilter']={ref:sheet['!ref']};X.utils.book_append_sheet(book,sheet,'차량별 최신 서류');
 X.writeFile(book,'M&M통운_차량서류_전체현황_'+todayStr()+'.xlsx',{compression:true});
}
export function openFleetDocuments(vehicle='',initial=''){
 sessionGuard()();
 if(vehicle)return historyFor(vehicle);
 let rows=[],serial=0;
 openModal({title:'차량 전자서류',sub:'관리자 전용 · 발급일 기준 최신본과 장비 원장 만료일',size:'wide',
 body:`<div class="toolbar"><button class="btn btn-primary" data-add>서류 일괄 등록</button>
 <button class="btn" data-excel disabled>전체 현황 엑셀</button>
 <input class="input" placeholder="차량번호 찾기" aria-label="차량번호 찾기" data-q>
 <select class="select" aria-label="서류 필터" data-filter>
 ${[['','전체 차량'],['review','승인 대기'],['missing','미등록 서류 있음'],['over','만료'],['week','오늘부터 7일'],['due','30일 이내 · 만료 포함'],['unknown','만료일 미입력'],...all.map(k=>[k,kinds[k]+' 미등록'])].map(([v,t])=>option(v,t,initial)).join('')}</select></div>
 <p data-count role="status"></p><div data-list></div><p class="small muted">차량번호에서 구본과 변경 이력을 봅니다. 원부 을 등 해당 없는 서류도 미등록으로 표시됩니다. 알림은 운영 종료 차량을 제외합니다.</p>`,
 onMount(el){
  const $=s=>el.querySelector(s);
  function draw(){
   const q=$('[data-q]').value.replace(/\s/g,''),filter=$('[data-filter]').value;
   const subset=rows.filter(({e,docs,due,levels})=>{
    if(!String(e.plateNo||'').replace(/\s/g,'').includes(q))return false;
    if(!filter)return true;
    if(filter==='review')return docs.some(d=>d&&!d.approved);
    if(filter==='missing')return docs.includes(undefined);
    if(all.includes(filter))return !docs[all.indexOf(filter)];
    if(e.retiredKind)return false;
    if(filter==='unknown')return levels.includes('미입력');
    return filter==='over'?due<0:filter==='week'?[e.insuranceExpiry,registrationValues(e).inspectionExpiry].some(t=>t&&dday(t)>=0&&dday(t)<=7):due<=30;
   });
   const docs=rows.flatMap(r=>r.docs.filter(Boolean));
   const count=fn=>rows.filter(r=>!r.e.retiredKind&&fn(r.due)).length;
   $('[data-count]').textContent=`조회 ${subset.length} / ${rows.length}대 · 원본 ${docs.reduce((n,d)=>n+d.copies,0)}건 (${(docs.reduce((n,d)=>n+d.bytes,0)/1e6).toFixed(1)} MB) · 승인 대기 ${docs.filter(d=>!d.approved).length}건 · 가장 빠른 만료 기준 경과 ${count(n=>n<0)}대 / 7일 내 ${count(n=>n>=0&&n<=7)}대 / 8~30일 ${count(n=>n>7&&n<=30)}대`;
   $('[data-list]').innerHTML=subset.length?table(['차량번호','보험','검사',...Object.values(kinds)],subset.map(({e,terms,levels,docs})=>
    `<tr><td><button class="btn btn-sm" data-car="${esc(e.id)}">${short(e.plateNo)}</button>${e.retiredKind?' 종료':''}</td>`+
    terms.map((t,i)=>`<td><span class="${levels[i]==='정상'?'muted':'text-danger'}">${levels[i]}</span><br>${short(t)}</td>`).join('')+
    docs.map(d=>d?`<td>${d.approved?'확인':'<b>대기</b>'} · ${d.copies}건<br>${short(d.issued)}</td>`:'<td class="muted">미등록</td>').join('')+'</tr>').join('')):'<p>해당 차량이 없습니다.</p>';
  }
  async function refresh(){
   const seq=++serial;$('[data-count]').textContent='최신 서류를 조회합니다…';$('[data-excel]').disabled=true;
   try{const data=await call('summary');if(seq!==serial||!el.isConnected)return;
    rows=overview(data);draw();$('[data-excel]').disabled=false;
   }catch(e){$('[data-count]').textContent='조회 실패 · 보관함을 다시 열어 주세요.';fail(e);}
  }
  $('[data-list]').onclick=e=>{const car=e.target.closest('[data-car]');if(car)historyFor(car.dataset.car,refresh);};
  $('[data-add]').onclick=()=>upload('',refresh);
  $('[data-excel]').onclick=()=>workbook(rows).catch(fail);
  $('[data-q]').oninput=draw;$('[data-filter]').onchange=draw;refresh();
 }});
}
function entries(doc){
 const fields=Object.entries(doc.fields).map(([k,v])=>esc(names[k])+' '+short(v)).join(' · ');
 const changes=Object.entries(doc.applied).map(([k,v])=>esc(names[k])+' '+short(doc.before_fields[k])+' → '+short(v)).join(' · ');
 return `<p class="small">${fields}</p>${changes?'<p><b>원장 반영</b> '+changes+'</p>':doc.approved?'<p>원장 변경 없이 확인</p>':''}
 ${doc.events.length?table(['변동일','구분','관리번호 등'],doc.events.map(v=>'<tr><td>'+short(v.day)+'</td><td>'+short(v.type)+'</td><td>'+short(v.ref)+'</td></tr>').join('')):''}`;
}
function historyFor(vehicle,changed=()=>{}){
 const e=state.equipment.find(v=>v.id===vehicle);
 if(!e)return toast('장비 목록을 갱신하세요.','warn');
 let docs=[],serial=0;
 openModal({title:e.plateNo+' · 전자서류',size:'wide',sub:'발급일 순 · 동일 발급일은 나중에 보관한 서류가 최신본입니다.',
 body:`<div class="toolbar"><button class="btn btn-primary" data-add>이 차량 서류 등록</button><select data-kind class="select" aria-label="종류"><option value="">전체 이력</option>${all.map(k=>option(k,kinds[k])).join('')}</select></div>
 <p class="small muted">원부 변동은 문서별 대조 기록입니다. 압류·저당의 현재 상태는 최신 원본에서 확인하세요.</p><div data-items role="status"></div>`,
 onMount(el){
  const list=el.querySelector('[data-items]'),filter=el.querySelector('[data-kind]');
  function draw(){
   list.innerHTML=docs.map((d,i)=>{
    if(filter.value&&d.kind!==filter.value)return '';
    const status=d.approved?'승인 · '+short(d.reviewer)+' '+stamp(d.approved):d.pos===1?'승인 대기':'보관';
    return `<section class="card" data-doc="${i}"><div class="card-body">
     <div class="toolbar"><b>${esc(kinds[d.kind])} · ${short(d.issued)}</b><span class="badge ${d.pos===1?'blue':'gray'}">${d.pos===1?'최신':'구본'}</span>
     ${!d.approved&&d.pos===1&&!e.retiredKind?'<button class="btn btn-sm btn-primary" data-act="review">대조 · 승인</button>':''}${controls()}</div>
     <p class="small muted">보관 · ${short(d.author)} ${stamp(d.saved)} · ${(d.bytes/1e6).toFixed(2)} MB　|　${status}</p>
     ${entries(d)}</div></section>`;
   }).join('')||'<p>보관한 서류가 없습니다.</p>';
  }
  async function refresh(){
   const seq=++serial;list.textContent='읽는 중…';
   try{const next=await call('list',{vehicle});if(el.isConnected&&seq===serial){docs=next;draw();}}
   catch(error){list.textContent='보관함을 다시 여세요.';fail(error);}
  }
  function update(){refresh();changed();}
  list.onclick=event=>{
   const b=event.target.closest('[data-act]');if(!b)return;
   const d=docs[b.closest('[data-doc]').dataset.doc];
   if(b.dataset.act==='review')review(d,update).catch(fail);
   else original(d,b.dataset.act).catch(fail);
  };
  el.querySelector('[data-add]').onclick=()=>upload(vehicle,update);
  filter.onchange=draw;refresh();
 }});
}
async function review(doc,update){
 const guard=sessionGuard();
 await confirmSupabaseSaved();guard();
 const {basis,fields,dates,retired}=await call('snapshot',{vehicle:doc.vehicle});
 if(retired)throw Error('운영 종료 차량은 보관만 가능합니다.');
 const rows=Object.entries(doc.fields).map(([k,v])=>{
  const old=fields[k]??'';
  const limit=doc.kind==='registryB'||k==='plateNo'||doc.kind==='insurance'&&k!=='insuranceExpiry'||doc.kind==='inspection'&&!['inspectionStart','inspectionExpiry'].includes(k);
  const reason=limit?'서류 기록':String(old)===String(v)?'동일':dates[k]>doc.issued?'최근 자료 있음':k.endsWith('Expiry')&&old>v?'만료일 후퇴':'';
  return `<tr><td>${reason||'<input type="checkbox" aria-label="'+esc(names[k])+' 반영" value="'+esc(k)+'" data-pick>'}</td><td>${esc(names[k])}</td><td>${short(old)}</td><td>${short(v)}</td></tr>`;
 }).join('');
 let busy=false;
 openModal({title:doc.fields.plateNo+' · '+kinds[doc.kind]+' 대조',size:'wide',canDismiss:()=>!busy,
 sub:doc.issued+' 발급 · 선택한 항목만 원장을 갱신합니다. 승인 후 변경하려면 새 서류를 등록하세요.',
 body:`<div class="toolbar">${controls()}</div>${entries(doc)}
 ${table(['반영','항목','현재 원장','서류 값'],rows)}
 <p><label><input type="checkbox" data-confirm> 원본과 차량·발급일·변동 내역을 확인했습니다.</label></p>
 <p class="small muted">아무 항목도 선택하지 않으면 서류 확인만 기록합니다. 기사·승무·적재 구분은 유지됩니다.</p>`,
 foot:'<button class="btn" data-close>취소</button><button class="btn btn-primary" data-approve disabled>서류 확인만 승인</button>',
 onMount(el,close){
  const b=el.querySelector('[data-approve]'),confirm=el.querySelector('[data-confirm]');
  const selected=()=>[...el.querySelectorAll('[data-pick]:checked')].map(x=>x.value);
  el.onchange=()=>{const n=selected().length;b.disabled=busy||!confirm.checked;b.textContent=n?n+'개 원장 반영 · 승인':'서류 확인만 승인';};
  el.querySelectorAll('[data-act]').forEach(v=>v.onclick=()=>original(doc,v.dataset.act).catch(fail));
  b.onclick=async()=>{
   if(busy||!confirm.checked)return;
   const keys=selected();busy=true;b.disabled=true;
   try{
    guard();await confirmSupabaseSaved();guard();
    const res=await call('approve',{id:doc.id,basis,confirmed:true,keys});
    close();
    toast(res.already?'이미 승인된 문서입니다.':res.revision?'선택한 항목을 원장에 반영했습니다.':'서류 확인을 기록했습니다.','success');
    try{if(res.revision)await reloadSupabase();}finally{update();}
   }catch(e){fail(e);}finally{busy=false;b.disabled=!confirm.checked;}
  };
 }});
}

function recordLine(kind,item={}){
 return `<div class="toolbar" data-event>
 <input type="date" aria-label="변동일" class="input" value="${esc(item.day||'')}">
 <select class="select" aria-label="변동 구분">${eventTypes(kind).map(v=>option(v,v,item.type)).join('')}</select>
 <input class="input" type="text" maxlength="40" aria-label="관리번호 등" placeholder="관리번호 등 (선택)" value="${esc(item.ref||'')}">
 <button class="btn btn-sm" data-remove>지우기</button></div>`;
}
function fieldsForm(kind,values,events){
 if(!kind)return '';
 const registry=eventTypes(kind).length>0;
 return `<div class="form-grid">${columns(kind).map(([k,title,t])=>
  `<label class="field">${esc(title)}<input class="input" maxlength="120" type="${t}" data-key="${k}" value="${esc(String(values[k]??''))}"></label>`).join('')}</div>
 ${registry?'<p><b>변동 이력</b> · 원문과 대조해 누락·중복을 정리하세요.</p><div data-events>'+events.filter(e=>eventTypes(kind).includes(e.type)).map(e=>recordLine(kind,e)).join('')+'</div><button class="btn btn-sm" data-more>＋ 변동 추가</button>':''}`;
}
function formValues(el){
 return Object.fromEntries([...el.querySelectorAll('[data-key]')].map(x=>[x.dataset.key,x.value.trim()]));
}
function draftFor(el,vehicle){
 const kind=el.querySelector('[data-kind]').value,issued=el.querySelector('[data-issued]').value;
 if(!kind||!issued||issued>todayStr())throw Error('서류 종류와 발급일을 확인하세요.');
 const v=formValues(el),fields=cleanRegistrationFields(v,{requirePlate:true});
 for(const [k] of extended)if(v[k])fields[k]=v[k];
 if(['registration','registryA'].includes(kind)&&!fields.vin)throw Error('차대번호를 입력하세요.');
 if(kind==='insurance'&&!fields.insuranceExpiry||kind==='inspection'&&!fields.inspectedAt)throw Error('보험 만료일 또는 검사일을 입력하세요.');
 const e=matchRegistration(fields,state.equipment);
 if(!e)throw Error('차량을 찾지 못했습니다. 번호를 확인하거나 차량을 먼저 추가하세요.');
 if(vehicle&&e.id!==vehicle)throw Error('현재 차량 카드와 문서의 차량번호가 다릅니다.');
 const vin=registrationValues(e).vin;
 if(fields.vin&&vin&&fields.vin!==vin)throw Error('기존 차대번호가 다릅니다.');
 const events=[...el.querySelectorAll('[data-event]')].map(x=>({
  day:x.querySelector('[type=date]').value,type:x.querySelector('select').value,ref:x.querySelector('[type=text]').value.trim()
 }));
 if(events.some(i=>!i.day||i.day>issued))throw Error('원부 변동일을 확인하세요.');
 return {vehicle:e.id,kind,issued,fields,events};
}
async function storeOriginal(file,draft,guard){
 guard();const digest=await hash(file);guard();
 const {basis}=await call('snapshot',{vehicle:draft.vehicle});
 const {id,path,uploaded}=await call('reserve',{...draft,basis,digest,bytes:file.size,mime:file.type});
 if(!uploaded)await fleetDocumentFile(path,file);
 guard();
 const copy=await fleetDocumentFile(path);
 if(copy.type!==file.type||copy.size!==file.size||await hash(copy)!==digest)throw Error('전송된 원본 검증 실패');
 guard();
 await call('seal',{id,vehicle:draft.vehicle,digest});
}
function upload(vehicle,changed){
 const guard=sessionGuard(),controller=new AbortController(),{signal}=controller;
 const files=new Map();
 let working=false,saving=false;
 openModal({title:'전자서류 등록',size:'wide',sub:'PDF · JPG · PNG 한 건당 20MB 이내, 파일별 차량 한 대와 서류 한 종류',
 canDismiss:()=>!saving&&(![...files.keys()].some(x=>x.querySelector('[data-ok]:checked'))||confirm('보관하지 않은 입력을 닫을까요?')),
 onClose:()=>controller.abort(),
 body:`<p>주민등록번호·주소 등 불필요한 개인정보는 가린 뒤 선택하세요. 이 기기에서 인식하며, 선택한 원본과 확인한 항목만 서버에 보관합니다.</p>
 <p class="small muted">신규 차량은 장비 관리에서 먼저 추가하세요. 등록증·원부 갑은 차량번호와 차대번호가 모두 필요합니다. 보험은 만료일, 검사는 검사일을 확인하세요.</p>
 <input class="input" type="file" multiple accept="application/pdf,image/jpeg,image/png" aria-label="원본 파일 선택">
 <p role="status" data-progress></p><div data-queue></div>`,
 foot:'<button class="btn" data-close>닫기</button><button class="btn btn-primary" data-save disabled>선택 원본 보관</button>',
 onMount(el){
  const $=s=>el.querySelector(s),picker=$('[type=file]'),queue=$('[data-queue]'),progress=$('[data-progress]'),save=$('[data-save]');
  function count(){
   const n=queue.querySelectorAll('[data-ok]:checked').length;
   save.textContent=n?'선택 '+n+'건 보관':'선택 원본 보관';
   save.disabled=saving||working||!n;picker.disabled=saving||working;
  }
  function add(file,data){
   const row=document.createElement('details');
   const values={...data.fields};
   row.className='ops-fields';row.open=true;
   row.innerHTML=`<summary>${esc(file.name)} · ${(file.size/1e6).toFixed(2)} MB</summary>
    <div class="toolbar"><button class="btn btn-sm" data-view>원본 보기</button><label>종류 <select class="select" data-kind>
    <option value="">직접 선택</option>${all.map(k=>option(k,kinds[k],data.kind)).join('')}</select></label>
    <label>발급일 <input class="input" type="date" max="${todayStr()}" value="${esc(data.issued||'')}" data-issued></label>
    <button class="btn btn-sm" data-skip>목록 제외</button></div>
    <p class="small text-danger">${esc(data.note||'')}</p><div data-content></div>
    <p data-match role="status"></p><label><input type="checkbox" data-ok disabled> 차량과 원본·인식값을 대조했습니다. 보관 대상으로 선택</label>`;
   const find=s=>row.querySelector(s),kind=find('[data-kind]'),ok=find('[data-ok]'),hint=find('[data-match]');
   function show(){
    Object.assign(values,formValues(row));
    find('[data-content]').innerHTML=fieldsForm(kind.value,values,data.events||[]);
   }
   function validate(){
    ok.checked=false;ok.disabled=true;
    try{
     const d=draftFor(row,vehicle);
     hint.textContent='일치 · '+d.fields.plateNo+' · '+kinds[d.kind]+' · 원장 반영은 보관 후 별도 승인';
     ok.disabled=false;
    }catch(e){hint.textContent=e.message;}
    count();
   }
   row.oninput=event=>{if(event.target!==ok)validate();};
   row.onchange=event=>{if(event.target===ok)return count();if(event.target===kind)show();validate();};
   row.onclick=event=>{
    if(saving)return;
    const b=event.target;
    if(b.matches('[data-skip]')){files.delete(row);row.remove();count();}
    if(b.matches('[data-more]')){find('[data-events]').insertAdjacentHTML('beforeend',recordLine(kind.value));validate();}
    if(b.matches('[data-remove]')){b.closest('[data-event]').remove();validate();}
    if(b.matches('[data-view]'))try{present(file,newTab());}catch(e){fail(e);}
   };
   files.set(row,file);queue.append(row);show();validate();
  }
  picker.onchange=async()=>{
   const list=[...picker.files];picker.value='';working=true;count();
   try{
    for(const [idx,file] of list.entries()){
     const status=m=>{progress.textContent=(idx+1)+' / '+list.length+' · '+m;};
     signal.throwIfAborted();guard();status('형식 확인 중');
     try{
      await checkFile(file);
      const data=await readDocument(file,status,signal).catch(()=>({note:'자동 인식 실패 · 원본을 열어 확인 후 직접 입력하세요.'}));
      if(signal.aborted)return;
      if(data.mixed)throw Error(data.note);
      add(file,data);
     }catch(e){
      const error=document.createElement('p');error.className='text-danger';error.textContent=file.name+' · '+e.message;queue.append(error);
     }
    }
    progress.textContent='인식이 끝났습니다. 각 파일의 원본과 대조한 후 선택하세요.';
   }catch(e){if(!signal.aborted)fail(e);}finally{working=false;count();}
  };
  save.onclick=async()=>{
   if(working||saving)return;
   const selection=[...files].filter(([row])=>row.querySelector('[data-ok]').checked);
   let done=0;saving=true;count();queue.inert=true;
   try{
    guard();await confirmSupabaseSaved();
    for(const [i,[row,file]] of selection.entries()){
     progress.textContent=(i+1)+' / '+selection.length+' · 원본 전송 및 검증 중…';
     try{
      const draft=draftFor(row,vehicle);
      await storeOriginal(file,draft,guard);
      files.delete(row);done++;row.open=true;
      row.oninput=row.onchange=row.onclick=null;
      row.innerHTML=`<summary>${esc(file.name)} · 보관 완료</summary><button class="btn btn-sm" data-saved>${esc(draft.fields.plateNo)} 보관함 · 승인하기</button>`;
      row.querySelector('[data-saved]').onclick=()=>historyFor(draft.vehicle,changed);
     }catch(e){row.open=true;row.querySelector('[data-match]').textContent='보관 실패 · '+e.message;}
    }
    progress.textContent='보관 '+done+'건 · 확인 필요 '+(selection.length-done)+'건. 보관함에서 최신본을 대조하고 승인하세요.';
   }catch(e){fail(e);}finally{saving=false;queue.inert=false;count();if(done)changed();}
  };
 }});
}
