import {openModal,esc,confirmBox,toast} from '../core/utils.js';
import {workspaceRpc,workspaceProfile} from '../core/supabase-session.js';
import {directoryOrder} from '../core/directory-sort.js';

const rpc=p=>workspaceRpc('mm_truck_dispatch',{p},{timeoutMs:15000});
const time=s=>s?new Date(s).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}):'';
const driverName=d=>d?d.name+' · '+d.last+(d.active?'':' (중지)'):'미배정';
const admin=()=>workspaceProfile()?.role==='admin';

function formDialog(title,sub,fields,question,payload,reload){
 let saving=false;
 openModal({title,sub,body:`<form autocomplete="off"><div class="form-grid">${fields}</div><p role="alert"></p><button class="btn btn-primary" type="submit">확인 후 저장</button></form>`,
 canDismiss:()=>!saving,onMount(el,close){
  const form=el.querySelector('form'),button=form.querySelector('button'),notice=form.querySelector('[role=alert]');
  form.onsubmit=async e=>{
   e.preventDefault();if(saving)return;
   saving=button.disabled=true;notice.textContent='';
   try{
    const fields=Object.fromEntries(new FormData(form)),request=payload(fields);
    if(!await confirmBox(question(fields),{ok:'저장'})||!el.isConnected)return;
    const result=await rpc(request);if(!result.ok)throw Error('결과를 확인하지 못했습니다. 새로고침하세요.');
    form.reset();close();toast('저장했습니다.','success');await reload();
   }catch(err){notice.textContent=err.message||'자료를 다시 확인하세요.';}
   finally{saving=button.disabled=false;}
  };
 }});
}
function changeBl(r,load){
 formDialog('B/L 번호 수정',r.vin+' · 현재 '+r.bl,
  `<label>새 B/L 번호<input class="input" name="bl" maxlength="120" required value="${esc(r.bl)}"></label><label>정정 사유<input class="input" name="reason" minlength="2" maxlength="180" required></label>`,
  f=>r.vin+' · '+r.bl+' → '+f.bl.trim()+'\n고객이 조회하는 번호도 바뀝니다. 이 차량의 B/L 번호를 수정할까요?',
  f=>{if(!f.bl.trim()||f.bl.trim()===r.bl||f.reason.trim().length<2)throw Error('새 번호와 정정 사유를 입력하세요.');return {action:'bl',truck:r.id,revision:r.revision,bl:f.bl.trim(),reason:f.reason.trim()};},load);
}

export function truckDesk(view,reload){
 const trigger=view.querySelector('[data-crew-accounts]');
 let canIssue=false,drivers=[],roster=new Map(),runs=new Map(),available=false;
 const status=view.querySelector('[data-crew-note]');
 async function refresh(){
  available=false;canIssue=false;if(trigger)trigger.hidden=true;
  try{
   const data=await rpc({action:'list'});
   drivers=directoryOrder(data.drivers,d=>d.name,d=>d.last);roster=new Map(drivers.map(d=>[d.id,d]));runs=new Map(data.runs.map(r=>[r.truck,r]));
   available=true;canIssue=admin()||data.canIssue===true;
   if(trigger)trigger.hidden=!canIssue;
   status.textContent='사전 배정은 선택 사항입니다. 입항 목록의 차량을 촬영해 출발을 확정한 기사가 실제 운송 기사로 기록됩니다. 직원 단계 체크는 별도로 관리합니다.';
  }catch{status.textContent='기사 배정·보고 조회 지연 · 새로고침해 주세요.';}
 }
 function accounts(){
  if(!available)return toast('새로고침으로 기사 계정을 확인하세요.','error');
  if(!canIssue)return;
  openModal({title:'상용트럭 기사 계정',sub:'상용트럭 전용 계정입니다. 일반 기사 앱과 별도로 관리합니다.',
   body:`<button class="btn btn-primary" data-create>신규 계정 발급</button><p role="status"></p>
   <table class="data"><thead><tr><th>기사명 · 휴대폰 끝자리</th><th>관리</th></tr></thead><tbody>${drivers.map((d,i)=>`<tr><td>${esc(driverName(d))}</td><td>${admin()?`<button class="btn btn-sm" data-reset="${i}">비밀번호 재설정</button> <button class="btn btn-sm" data-switch="${i}">${d.active?'중지':'재개'}</button>`:(d.active?'사용 중':'중지')}</td></tr>`).join('')}</tbody></table>`,
   onMount(el,close){
    const done=async()=>{close();await reload();if(available&&status.isConnected)accounts();};
    function issue(d){
     formDialog(d?'기사 비밀번호 재설정':'상용트럭 기사 신규 발급',d?driverName(d):'휴대폰 번호가 전용 아이디입니다.',
     (d?'':'<label>기사명<input class="input" name="name" minlength="2" maxlength="50" required></label><label>휴대폰 번호<input class="input" name="phone" inputmode="tel" maxlength="13" required></label>')+
     '<label>새 비밀번호<input class="input" name="password" type="password" autocomplete="new-password" minlength="12" maxlength="128" required></label><label>비밀번호 확인<input class="input" type="password" autocomplete="new-password" name="repeat" required></label>',
     f=>d?'전용 비밀번호를 바꾸고 이 기사의 전용 앱 접속을 종료할까요?':f.name+' · '+f.phone.slice(-4)+' 기사 계정을 발급할까요?',
     f=>{if(f.password!==f.repeat)throw Error('두 비밀번호를 확인하세요.');
      if(d)return {action:'reset',driver:d.id,rev:d.rev,password:f.password};
      const phone=f.phone.replace(/[ -]/g,'');if(!/^010[0-9]{8}$/.test(phone))throw Error('휴대폰 번호 11자리를 확인하세요.');
      return {action:'issue',phone,name:f.name.trim(),password:f.password};},done);
    }
    el.querySelector('[data-create]').onclick=()=>issue();
    el.querySelectorAll('[data-reset]').forEach(b=>b.onclick=()=>issue(drivers[+b.dataset.reset]));
    el.querySelectorAll('[data-switch]').forEach(b=>b.onclick=async()=>{
     const d=drivers[+b.dataset.switch];
     if(!await confirmBox(driverName(d)+' 계정을 '+b.textContent+'할까요? 기존 배정은 유지됩니다.'))return;
     try{b.disabled=true;await rpc({action:d.active?'suspend':'resume',driver:d.id,rev:d.rev});await done();}
     catch(e){el.querySelector('[role=status]').textContent=e.message;b.disabled=false;}
    });
   }});
 }
 function assign(row){
  const run=runs.get(row.id),current=roster.get(run?.driver);
  if(!available)return toast('새로고침 후 시도하세요.','error');
  formDialog('상용트럭 기사 배정',row.vin+' · '+driverName(current),
   `<label>기사명 · 휴대폰 끝자리<select class="select" name="driver" required><option value="">전용 계정 선택</option>${drivers.filter(d=>d.active&&d.id!==run?.driver&&d.name!=='테스트'&&!d.name.endsWith('(상용 테스트)')).map(d=>`<option value="${esc(d.id)}">${esc(driverName(d))}</option>`).join('')}${run?'<option value="remove">배정 해제</option>':''}</select></label><p>사전 배정한 기사에게 차대번호와 구간이 표시됩니다. 현장에서 다른 기사가 촬영 후 출발을 확정하면 실제 기사로 변경하고 이력을 남깁니다.</p>`,
   f=>row.vin+' · '+(f.driver==='remove'?'배정을 해제할까요?':driverName(roster.get(f.driver))+' 기사에게 배정할까요?'),
   f=>({action:f.driver==='remove'?'unassign':'assign',truck:row.id,revision:row.revision,run:run?.rev,driver:f.driver==='remove'?null:f.driver}),reload);
 }
 view.querySelector('[data-crew-accounts]')?.addEventListener('click',accounts);
 return {refresh,cell(row){
  if(!available)return '조회 미확인';
  const run=runs.get(row.id);
  const lock=run?.start||row.stages?.운송||row.stages?.도착;
  const who=run?(run.start?'실운송 · ':'사전 배정 · ')+driverName(roster.get(run.driver)):lock?'기사 보고 없음':'현장 상차 대기';
  return `${esc(who)}${run?.start?'<br>출발 '+time(run.start):''}${run?.end?'<br>도착 '+time(run.end):''}${lock?'':`<br><button class="btn btn-sm" data-crew="${esc(row.id)}">${run?'배정 변경':'사전 배정'}</button>`}`;
 },bind(rows){
  view.querySelectorAll('[data-crew]').forEach(b=>b.onclick=()=>assign(rows.find(r=>r.id===b.dataset.crew)));
  view.querySelectorAll('[data-bl-edit]').forEach(b=>b.onclick=()=>changeBl(rows.find(r=>r.id===b.dataset.blEdit),reload));
 }};
}
