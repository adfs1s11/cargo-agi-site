import {matchMany} from '../../core/multi-search.js';
import {workspaceRpc,workspaceProfile} from '../../core/supabase-session.js';
import {esc,openModal,toast} from '../../core/utils.js';
import {caseTypes} from '../../core/vehicle-admin-catalog.js';

const stages=['준비','접수','보완','결과 확인','완료','취소'];
const closed=s=>s==='완료'||s==='취소';
const type=k=>caseTypes.find(t=>t.id===k);
const options=(pairs,current)=>pairs.map(([id,label])=>'<option value="'+esc(id)+'"'+(id===current?' selected':'')+'>'+esc(label)+'</option>').join('');
const call=(p_action,p_data={})=>workspaceRpc('mm_vehicle_admin_cases',{p_action,p_data},{timeoutMs:14000});
const clock=s=>new Date(s).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'});
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
const overdue=r=>!closed(r.stage)&&r.due_date&&r.due_date<today();
const norm=v=>String(v||'').toLowerCase().replace(/\s/g,'');
function status(r){
 const cls=closed(r.stage)?'gray':r.stage==='보완'?'amber':'blue';
 return '<span class="badge '+cls+'">'+esc(r.stage)+'</span>'+(overdue(r)?' <span class="badge red">기한 경과</span>':'');
}
export function openVehicleAdmin(fleet,selected=''){
 if(!['admin','dispatch','safety'].includes(workspaceProfile()?.role))return;
 const vehicles=new Map(fleet.map(e=>[e.id,e.plateNo]));
 let list=[],loaded=false,loading=false,seq=0;
 const label=r=>[r.plate,vehicles.get(r.equipment_id)&&vehicles.get(r.equipment_id)!==r.plate?'현재 '+vehicles.get(r.equipment_id):''].filter(Boolean).join(' · ');
 const {el}=openModal({title:'대관업무',sub:'운송차량별 신청·보완·종결 이력을 관리합니다. 구청 점검용 운수종사자 계약 현황은 별도 화면입니다.',size:'wide',body:
 '<div class="va"><div class="va-row"><button type="button" data-add class="btn btn-primary">＋ 업무 등록</button><button type="button" data-read class="btn btn-ghost">새로고침</button><strong data-info role="status"></strong></div>'+
 '<div class="va-row"><input class="input" type="search" aria-label="차량번호 또는 담당자" placeholder="차량번호 · 담당자 · 업무 검색" data-q>'+
 '<select class="input" data-vehicle aria-label="차량 선택"><option value="">전체 차량</option>'+options([...vehicles].sort((a,b)=>String(a[1]).localeCompare(String(b[1]),'ko')),selected)+'</select>'+
 '<select class="input" data-stage aria-label="진행 상태"><option value="">모든 상태</option><option>진행 중</option><option>기한 경과</option>'+options(stages.map(s=>[s,s]))+'</select></div>'+
 '<div data-results></div></div>'});
 const $=s=>el.querySelector(s),out=$('[data-results]'),info=$('[data-info]');
 function paint(){
  const stage=$('[data-stage]').value,q=$('[data-q]').value.trim(),vehicle=$('[data-vehicle]').value;
  const scope=list.filter(r=>(!vehicle||r.equipment_id===vehicle)&&matchMany(norm(label(r)+r.owner_name+type(r.kind).name), q));
  const active=scope.filter(r=>!closed(r.stage));
  const rows=scope.filter(r=>!stage||(stage==='진행 중'?!closed(r.stage):stage==='기한 경과'?overdue(r):stage===r.stage))
   .sort((a,b)=>Number(closed(a.stage))-Number(closed(b.stage))||(closed(a.stage)?0:String(a.due_date).localeCompare(String(b.due_date))));
  out.innerHTML='<p class="va-help">선택 범위 '+scope.length+'건　·　진행 중 '+active.length+'　·　보완 '+scope.filter(r=>r.stage==='보완').length+'　·　기한 경과 '+active.filter(overdue).length+'　 /　표시 '+rows.length+'건</p>'+
  (rows.length?rows.map((r,i)=>'<button type="button" class="va-item" data-open="'+i+'"><span><b>'+esc(label(r))+'</b><br>'+esc(type(r.kind).name)+'</span><span>'+status(r)+'<br>'+esc(r.owner_name)+'</span><span>'+(closed(r.stage)?esc(clock(r.saved_at)):'다음 확인 '+esc(r.due_date))+'<br><b>상세 · 이력 '+r.ver+'건 ›</b></span></button>').join(''):'<p class="va-help">조건에 맞는 업무가 없습니다. 새 업무는 ‘업무 등록’에서 시작하세요.</p>');
  out.querySelectorAll('[data-open]').forEach(b=>b.onclick=async()=>{
   const row=rows[+b.dataset.open]; b.disabled=true;
   try{
    const history=await call('history',{case_id:row.case_id});
    if(!history.length)throw Error('목록을 다시 조회하세요.');
    if(el.isConnected&&b.isConnected)edit(history);
   }catch(e){toast(e.message,'error');}finally{b.disabled=false;}
  });
 }
 async function read(){
  if(loading)return;
  const token=++seq; loading=true;info.textContent='조회 중…';$('[data-read]').disabled=true;
  try{
   const rows=await call('list');
   if(token!==seq||!el.isConnected)return;
   list=rows; loaded=true; paint(); info.textContent='조회 '+clock(Date.now());
  }catch(e){info.textContent=(loaded?'이전 목록 표시 중 · ':'')+'조회 실패 · 새로고침하세요.';toast(e.message,'error');}
  finally{if(token===seq){loading=false;$('[data-read]').disabled=false;}}
 }
 $('[data-read]').onclick=read;
 for(const k of ['vehicle','q','stage'])$('[data-'+k+']').oninput=()=>{if(loaded)paint();};
 $('[data-add]').onclick=()=>edit([]);
 read();
 function edit(history){
  const old=history[0],locked=!!old&&closed(old.stage);
  const d=old||{case_id:crypto.randomUUID(),ver:0,stage:'준비',equipment_id:$('[data-vehicle]').value,checks:[],kind:'',owner_name:workspaceProfile()?.displayName||''};
  let saving=false,dirty=false;
  const field=(key,title,max,need=false)=>'<label>'+title+'<input name="'+key+'" class="input" maxlength="'+max+'" '+(need?'required':'')+' value="'+esc(d[key])+'"></label>';
  const area=(key,title)=>'<label>'+title+'<textarea class="input" rows="2" maxlength="400" name="'+key+'">'+esc(d[key])+'</textarea></label>';
  const trail=history.map(h=>'<details><summary>'+esc(clock(h.saved_at))+' · '+esc(h.editor_name)+' · '+esc(h.stage)+'</summary><p>'+esc(h.owner_name)+' / '+esc(h.agency)+' / '+esc(h.reference_no)+'<br>확인일 '+esc(h.due_date||'—')+' · '+esc(h.action_note)+'<br>'+esc(h.result_note)+'<br>확인 항목　'+esc(h.checks.map(v=>type(h.kind).steps[Number(v)-1]).join(' · ')||'없음')+' / 최신 기준 '+(h.current_checked?'확인':'미확인')+'</p></details>').join('');
  const {el:dlg,close}=openModal({title:locked?'대관업무 처리 이력':old?'대관업무 진행 관리':'대관업무 등록',size:'wide',
   canDismiss:()=>!saving&&(!dirty||confirm('저장하지 않은 내용을 닫을까요?')),
   body:'<form class="va"><fieldset '+(locked?'disabled':'')+'><div class="va-grid"><label>운송차량 *<select class="input" required name="equipment_id" '+(old?'disabled':'')+'><option value="">차량 선택</option>'+options(old?[[d.equipment_id,label(d)]]:[...vehicles].filter(v=>v[1]).sort((a,b)=>a[1].localeCompare(b[1],'ko')),d.equipment_id)+'</select></label>'+
   '<label>업무 구분 *<select class="input" required name="kind" '+(old?'disabled':'')+'><option value="">업무 선택</option>'+options(caseTypes.map(t=>[t.id,t.name]),d.kind)+'</select></label></div><div data-guide></div>'+
   '<div class="va-grid"><label>진행 상태<select class="input" name="stage">'+options(stages.map(s=>[s,s]),d.stage)+'</select></label>'+field('owner_name','담당자 *',40,true)+
   '<label>다음 확인일 · 내부 일정<input type="date" class="input" min="2000-01-01" max="2100-12-31" name="due_date" value="'+esc(d.due_date)+'"></label>'+field('agency','처리기관',80)+
   '</div>'+field('reference_no','접수·증빙 관리번호 · 민감정보 제외',80)+area('action_note','다음 할 일 · 보완 내용')+area('result_note','처리 결과 · 취소 사유')+
   '<label class="va-check"><input type="checkbox" name="current_checked" '+(d.current_checked?'checked':'')+'>관할기관의 최신 서식·대상·기한을 확인했습니다.</label></fieldset>'+
   '<p class="va-help">진행 중에는 다음 확인일과 할 일이 필요합니다. 완료 시 절차·최신 기준·처리기관·증빙번호·결과를 확인하세요. 완료·취소 후에는 이력을 변경할 수 없습니다. 차량 정보나 운행 상태는 자동 변경되지 않습니다. 주민번호·계좌·개인 연락처를 입력하지 마세요.</p>'+
   '<div role="alert" class="text-danger" data-error></div>'+(locked?'':'<button type="submit" class="btn btn-primary">저장</button>')+
   (trail?'<h4>변경 이력</h4>'+trail:'')+'</form>'});
  const form=dlg.querySelector('form'),f=form.elements,err=form.querySelector('[data-error]');
  function guide(){
   const t=type(f.kind.value);
   form.querySelector('[data-guide]').innerHTML=t?'<div class="va-help"><b>확인 자료 예시</b>　'+esc(t.documents)+'<br><b>후속 확인</b>　'+esc(t.finish)+'<br>내부 확인 항목 · '+(t.alternative?'해당 절차 한 가지 선택':'비대상 단계는 사유를 결과에 적고 확인')+
    t.steps.map((s,i)=>'<label class="va-check"><input name="checks" type="'+(t.alternative?'radio':'checkbox')+'" value="'+(i+1)+'" '+(d.checks.includes(String(i+1))?'checked':'')+'>'+esc(s)+'</label>').join('')+'</div>':'';
  }
  function rules(){
   f.due_date.required=f.action_note.required=!closed(f.stage.value);
   f.result_note.required=closed(f.stage.value);
   f.agency.required=f.reference_no.required=f.current_checked.required=f.stage.value==='완료';
  }
  f.kind.onchange=()=>{guide();f.current_checked.checked=false;};f.stage.onchange=rules;
  form.oninput=()=>{dirty=true;err.textContent='';};guide();rules();
  form.onsubmit=async event=>{
   event.preventDefault();if(locked||saving)return;
   const fd=new FormData(form),stage=f.stage.value,kind=f.kind.value,equipment_id=f.equipment_id.value,checks=fd.getAll('checks');
   if(stage==='완료'&&checks.length!==(type(kind).alternative?1:type(kind).steps.length)){err.textContent='해당 업무의 내부 확인 항목을 선택하세요.';return;}
   if(closed(stage)&&!confirm(stage+' 처리 후에는 수정할 수 없습니다. 저장할까요?'))return;
   const next={...Object.fromEntries(fd),case_id:d.case_id,ver:d.ver,kind,equipment_id,plate:old?d.plate:vehicles.get(equipment_id),checks,current_checked:f.current_checked.checked};
   saving=true;form.querySelector('fieldset').disabled=true;form.querySelector('[type=submit]').disabled=true;
   try{
    const saved=await call('save',next);
    if(saved?.ver!==d.ver+1)throw Error('저장 결과를 목록에서 확인하세요.');
    close();toast('대관업무를 저장했습니다.','success');
    if(el.isConnected){$('[data-stage]').value='';$('[data-q]').value='';if($('[data-vehicle]').value&&vehicles.has(equipment_id))$('[data-vehicle]').value=equipment_id;
     seq++;loading=false;await read();}
   }catch(e){err.textContent=e.message+' · 응답이 지연되면 목록에서 저장 여부를 확인하세요.';}
   finally{saving=false;form.querySelector('fieldset').disabled=false;form.querySelector('[type=submit]').disabled=false;}
  };
 }
}
