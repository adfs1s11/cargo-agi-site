import {openModal,esc,confirmBox,toast} from '../core/utils.js';
import {workspaceRpc,workspaceProfile} from '../core/supabase-session.js';
import {directoryOrder} from '../core/directory-sort.js';

const rpc=p=>workspaceRpc('mm_truck_dispatch',{p},{timeoutMs:15000});
const time=s=>s?new Date(s).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}):'';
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
 let motion=false,canIssue=false,drivers=[],roster=new Map(),runs=new Map(),available=false;
 const status=view.querySelector('[data-crew-note]');
 async function refresh(){
  available=false;canIssue=false;if(trigger)trigger.hidden=true;
  try{
   const data=await rpc({action:'list'});
   drivers=directoryOrder(data.drivers,d=>d.name,d=>d.last);roster=new Map(drivers.map(d=>[d.id,d]));runs=new Map(data.runs.map(r=>[r.truck,r]));
   motion=data.motion===true;available=true;canIssue=admin()||data.canIssue===true;
   if(trigger)trigger.hidden=!canIssue;
   status.textContent=motion?'입항 등록 차량은 공동 배차입니다. 실제 적재한 기사가 바코드로 보고하거나 담당자가 차량을 선택해 출발을 체크하세요. 실제 도착 후 도착 확인을 저장하세요.':'운행 기록 기능을 준비 중입니다.';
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
 function details(row){
  const run=runs.get(row.id),s=row.stages||{};
  const start=run?.start||s.운송?.recordedAt,end=run?.end||s.도착?.recordedAt;
  const name=run?.start?roster.get(run.driver)?.name:'';
  const waiting=!s.도착&&!s.운송&&!start&&!end;
  const moving=!s.도착&&!end&&!!(start||(s.운송&&!s.운송.skipped));
  const unknown=!run?.start&&s.운송?.reason==='담당자 확인'&&s.운송.recordedAt;
  const label=s.도착?.skipped?'도착 생략':s.도착||end?'도착 완료':moving?'운송 중':waiting?'공동 배차':'운송 생략';
  return {label,run,start,end,name,waiting,moving,unknown};
 }
 function report(action,chosen){
  if(!available||!motion)return toast('운행 기록을 새로고침하세요.','error');
  if(!chosen.length||chosen.length>500)return toast('처리할 차량을 1~500대 선택하세요.');
  const title={depart:'출발 체크',arrive:'도착 확인',identify:'실기사 기록'}[action];
  const state={depart:'waiting',arrive:'moving',identify:'unknown'}[action];
  const blocked=chosen.filter(r=>!details(r)[state]);
  if(blocked.length)return toast(blocked.length+'대는 '+title+' 대상이 아닙니다. 선택을 확인하세요.','error');
  const items=chosen.map(r=>({id:r.id,revision:r.revision,run:runs.get(r.id)?.rev||null}));
  const hint=action==='depart'?'실제 출발한 차량만 체크하세요. 저장 시각부터 운송 중으로 표시합니다. 기사가 다르면 나누어 저장하거나 실기사 기록을 나중에 추가하세요.':
    action==='arrive'?'실제 도착한 차량만 확인하세요. 저장 시각이 도착 시각으로 기록됩니다.':'출발 시각을 유지하고 실제로 운송한 기사만 기록합니다.';
  const people=drivers.filter(d=>d.active&&d.name!=='테스트'&&!d.name.endsWith('(상용 테스트)'));
  const picker=action==='arrive'?'':`<label>실제 운송 기사<select class="select" name="driver" ${action==='identify'?'required':''}><option value="">${action==='identify'?'기사 선택':'미확인 · 나중에 기록'}</option>${people.map(d=>'<option value="'+esc(d.id)+'">'+esc(driverName(d))+'</option>').join('')}</select></label>`;
  const summary=chosen.map(r=>'<li>'+esc(r.vin)+' · '+esc(r.destination||'도착지 미입력')+' '+esc(details(r).name)+'</li>').join('');
  formDialog(title+' · '+chosen.length+'대',hint,picker+'<ol class="table-scroll">'+summary+'</ol>',
   f=>chosen.length+'대 · '+(f.driver?driverName(roster.get(f.driver))+' · ':'')+title+' 내역을 저장할까요?',
   f=>({action,rows:items,...(f.driver?{driver:f.driver}:{})}),reload);
 }
 view.querySelector('[data-crew-accounts]')?.addEventListener('click',accounts);
 return {refresh,report,details,cell(row){
  if(!available)return '보고 조회 미확인';
  const d=details(row);
  const source=s=>s?.recordedAt&&s.reason==='담당자 확인'?'담당자 확인':'기사 보고';
  const action=d.waiting?'depart':d.moving?'arrive':'';
  const btn=(a,label)=>motion?`<button class="btn btn-sm" data-trip="${a}" data-truck="${esc(row.id)}">${label}</button>`:'';
  return '<strong>'+esc(d.label)+'</strong>'+(d.name?' · '+esc(d.name):d.unknown?' · 기사 미확인':'')+
   (d.start?'<br>출발 '+time(d.start)+' · '+source(row.stages?.운송):'')+
   (d.end?'<br>도착 '+time(d.end)+' · '+source(row.stages?.도착):'')+
   (action?'<br>'+btn(action,d.waiting?'출발 체크':'도착 확인'):'')+
   (d.unknown?' '+btn('identify','실기사 기록'):'');
 },bind(rows){
  view.querySelectorAll('[data-trip]').forEach(b=>b.onclick=()=>report(b.dataset.trip,[rows.find(r=>r.id===b.dataset.truck)]));
  view.querySelectorAll('[data-bl-edit]').forEach(b=>b.onclick=()=>changeBl(rows.find(r=>r.id===b.dataset.blEdit),reload));
 }};
}
