import {showDriverScreen} from '../../../../driver-app/staff-view.js?v=20261222-shared-shell';
import {renderOfficePhotos} from '../../../../driver-app/vehicle-photos.js';
import {openDriverOrderLinks} from './driver-order-links.js';
import {renderDriverOffice} from './driver-hub-admin.js';
import {openProductYard} from '../product-yard.js';
import {renderTaskInbox} from './driver-task-management.js';
import {BASE_TEMPLATE,STATUSES} from '../../../../driver/policy.js';
import {openDriverAccounts} from './driver-account-management.js';
import {openDriverAccountBatch} from './driver-account-batch.js';
import {openPhoneLinks} from './driver-phone-links.js';
import {state} from '../../core/data.js';
import {renderEquipmentReportInbox} from './equipment-report-inbox.js';
import {workspaceRpc,workspaceProfile} from '../../core/supabase-session.js';
import {esc,openModal,toast} from '../../core/utils.js';

const inspectionStatus={submitted:'접수 완료',reviewed:'검토 완료',returned:'보완 요청'};
const baseSections={work:'계정·배차·공지',checks:'자가점검 접수',tasks:'공지 응답 검토',repairs:'고장 신고 접수'};

function addAppAccess(body,admin){
 const url='https://cargo-agi.com/control/driver-app/';
 const qr='assets/driver-app-qr.png';
 const card=document.createElement('section');
 card.className='da-access';
 card.setAttribute('aria-label','기사 앱 접속 안내');
 card.innerHTML=`<button type="button" class="da-scan" aria-label="기사 앱 QR코드 크게 보기" aria-haspopup="dialog">
   <img src="${qr}" alt="기사 앱 접속 QR코드" width="164" height="164"><span>크게 보기</span></button>
   <div class="da-info"><h2>기사 앱 접속 안내</h2>
   <p>휴대폰 카메라로 QR코드를 스캔하거나 아래 링크를 열어 로그인하세요.</p>
   <a class="da-url" href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>
   <div class="da-share">
    ${admin?'<button class="btn btn-primary" type="button" data-open-screen>기사 화면 보기</button>':''}
    <button class="btn" type="button" data-copy-url>링크 복사</button>
    <a class="btn" href="${qr}" download="M&amp;M_기사앱_QR.png">QR 저장</a>
    <a class="btn" href="assets/driver-app-guide.png" download="M&amp;M_기사앱_접속안내.png">배포용 안내 이미지 저장</a>
    <a class="btn" href="${url}" target="_blank" rel="noopener noreferrer">${admin?'기사 본인 로그인':'기사 앱 열기'} ↗</a>
   </div><p role="status" aria-live="polite"></p></div>`;
 body.before(card);
 card.querySelector('.da-scan').onclick=()=>openModal({
   title:'기사 앱 QR코드',sub:'휴대폰 카메라로 스캔하세요.',
   body:`<div class="da-qr-full"><img src="${qr}" alt="기사 앱 접속 QR코드"><a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a></div>`
 });
 card.querySelector('[data-copy-url]').onclick=async()=>{
   const status=card.querySelector('[role=status]');
   try{await navigator.clipboard.writeText(url);status.textContent='기사 앱 링크를 복사했습니다.';}
   catch{
     const range=document.createRange(),selection=window.getSelection();
     range.selectNodeContents(card.querySelector('.da-url'));
     selection?.removeAllRanges();selection?.addRange(range);
     status.textContent='선택된 주소를 직접 복사해 주세요.';
   }
 };
 return card;
}

export default async function renderDriverAppAdmin(view){
 const role=workspaceProfile()?.role, admin=role==='admin';
 const canPreview=admin&&await workspaceRpc('mm_can_preview_driver',{}).then(x=>x===true,()=>false);
 if(!view.isConnected)return;
 const sections={...(canPreview?{screen:'기사 화면 조회'}:{}),...baseSections,tips:'정보 게시판'};
 if(['admin','safety','dispatch'].includes(role))sections.vehiclePhotos='차량·안전 사진';
 if(admin||role==='safety')sections.learning='교육·자격 증빙';
 if(admin)sections.credits='운행 리워드';
 const invoke=(action,payload={})=>workspaceRpc('tms_driver_admin',{p_action:action,p_payload:payload});
 let records=null, error='', loading=false, section=canPreview&&new URLSearchParams(location.hash.split('?')[1]).get('view')==='screen'?'screen':'work';
 view.innerHTML=`<div class="driver-admin"><nav class="da-sections" aria-label="기사 앱 관리 업무">${Object.entries(sections).map(([key,label])=>`<button type="button" data-section="${key}">${label}</button>`).join('')}</nav><div class="da-body"></div></div>`;
 const root=view.querySelector('.driver-admin'), body=root.querySelector('.da-body');
 const access=addAppAccess(body,canPreview);
 if(canPreview)access.querySelector('[data-open-screen]').onclick=()=>root.querySelector('[data-section=screen]').click();
 async function load(){
   if(loading)return;
   loading=true;error='';draw();
   try{records=await invoke('list');}catch(e){records=null;error=e.message||'잠시 후 다시 조회해 주세요.';}
   finally{loading=false;if(root.isConnected&&['work','checks'].includes(section))draw();}
 }
 function action(label,description,attributes){
   return `<div class="da-action"><p>${description}</p><button class="btn" type="button" ${attributes}>${label}</button></div>`;
 }
 function status(){
   if(loading)return '<p role="status">계정과 점검 내역을 조회하고 있습니다…</p>';
   if(error)return `<p role="alert">계정·점검 조회 실패 · ${esc(error)} <button class="btn" data-retry>다시 조회</button></p>`;
   return '';
 }
 function draw(){
   access.hidden=section!=='work';
   root.querySelectorAll('[data-section]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.section===section)));
   if(canPreview&&section==='screen'){
     const host=document.createElement('div');body.replaceChildren(host);showDriverScreen(host,workspaceRpc,esc,previewScore);return;
   }
   if(section==='vehiclePhotos'){
     const host=document.createElement('section');body.replaceChildren(host);renderOfficePhotos(host,workspaceRpc);return;
   }
   if(['tips','learning','credits'].includes(section)){
     const host=document.createElement('section');body.replaceChildren(host);
     renderDriverOffice(host,section);return;
   }
   if(section==='tasks'||section==='repairs'){
     // Give each inbox its own element so late responses cannot replace another tab.
     const host=document.createElement('section');body.replaceChildren(host);
     if(section==='tasks')renderTaskInbox(host);else renderEquipmentReportInbox(host);
     return;
   }
   if(section==='checks'){
     body.innerHTML=`<h2>자가점검 접수</h2><p>최근 200건의 점검표를 확인합니다. 관리자와 안전 담당자는 검토 결과를 기록할 수 있습니다.</p>${status()}${(records?.inspections||[]).map(i=>`<article class="card card-pad"><b>${esc(state.drivers.find(d=>d.id===i.driver_id)?.name||i.driver_id)} · ${esc(i.inspection.date)}</b><p>${esc(state.equipment.find(e=>e.id===i.vehicle_id)?.plateNo||i.vehicle_id)} · ${esc(inspectionStatus[i.status]||i.status)}</p><details><summary>점검 내용 보기</summary>${Object.entries(i.inspection.answers||{}).map(([k,a])=>`<p>${esc(BASE_TEMPLATE.items.find(item=>item.id===k)?.label||k)} · ${esc(STATUSES[a.status]||a.status)} · ${esc(a.note)}</p>`).join('')}</details>${i.status==='submitted'&&['admin','safety'].includes(role)?`<button class="btn" data-review="${esc(i.id)}">검토 결과 입력</button>`:''}</article>`).join('')||(records&&!loading?'<p>접수된 자가점검이 없습니다.</p>':'')}`;
   }else{
     const unavailable=loading||!records?'disabled':'';
     body.innerHTML=`${admin?`<h2>기사 로그인 관리</h2><div class="da-grid">
       ${action('기존 계정 자동 연결','이미 아이디가 있는 기사를 명부와 대조해 휴대폰 번호로 로그인할 수 있게 합니다.',`id="da-link" ${unavailable}`)}
       ${action('신규 계정 일괄 발급','오늘까지 최근 3개월간 유효한 운행 기록이 있는 기사만 확인합니다.',`id="da-issue" ${unavailable}`)}
       ${action('개별 계정 관리','한 명의 번호나 차량을 변경하거나 앱 이용을 중지합니다.',`id="da-bind" ${unavailable}`)}
     </div>`:''}${status()}<h2>배차와 공지</h2><div class="da-grid">
       ${['admin','dispatch','safety'].includes(role)?action('배차 연결 확인','기사가 앱에서 본인 배차를 볼 수 있는지 확인합니다.','id="da-order-links"'):''}
       ${role!=='safety'?action('상품차 위치 전달','배차된 상품차의 야드 위치를 기사에게 전달합니다.','id="da-position"'):''}
       <div class="da-action"><p>기사에게 공지를 게시하고 누가 읽었는지 확인합니다.</p><a class="btn" href="#/driver-notices">공지 작성·확인 현황</a></div>
     </div>`;
   }
   body.querySelector('[data-retry]')?.addEventListener('click',load);
   body.querySelector('#da-order-links')?.addEventListener('click',openDriverOrderLinks);
   body.querySelector('#da-bind')?.addEventListener('click',()=>openDriverAccounts(records,load));
   body.querySelector('#da-issue')?.addEventListener('click',()=>openDriverAccountBatch(records,load));
   body.querySelector('#da-link')?.addEventListener('click',()=>openPhoneLinks(records,load));
   body.querySelector('#da-position')?.addEventListener('click',()=>openProductYard(state.workdate||new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date())));
   for(const button of body.querySelectorAll('[data-review]'))button.onclick=()=>openModal({title:'점검 검토',body:'<label>결과<select id="da-status"><option value="reviewed">검토 완료</option><option value="returned">보완 요청</option></select></label><label>의견<textarea id="da-note"></textarea></label>',foot:'<button class="btn" data-close>닫기</button><button class="btn btn-primary" id="da-save">검토 결과 저장</button>',onMount(el,close){
     el.querySelector('#da-save').onclick=async e=>{e.target.disabled=true;try{await invoke('review',{id:button.dataset.review,status:el.querySelector('#da-status').value,note:el.querySelector('#da-note').value});close();await load();toast('검토 결과를 저장했습니다.','success');}catch(err){toast(err.message,'error');e.target.disabled=false;}};
   }});
 }
 root.querySelector('nav').onclick=e=>{const key=e.target.closest('[data-section]')?.dataset.section;if(!key||key===section)return;section=key;if(key==='work'&&!records&&!loading)load();else draw();};
 if(section==='screen')draw();else await load();
}

async function previewScore(driver,month){
 const [{ensureWorkspaceStores,readScorePeriod},{reportMasters},{evaluate,GRADE_RANGES},{confirmedPenalty}]=await Promise.all([
  import('../../core/supabase-cloud.js'),import('../board-period-report.js'),import('../../core/evaluation.js'),import('../../core/system-use.js')
 ]);
 const from=month+'-01',to=new Date(Date.UTC(+month.slice(0,4),+month.slice(5),0)).toISOString().slice(0,10);
 const signal=AbortSignal.timeout(30000);
 await ensureWorkspaceStores(['settings','incidents','drivers','assignments'],()=>{},signal);
 const period=await readScorePeriod({from,to},{history:true,signal}),masters=await reportMasters(period,signal);
 const ev=evaluate({from,to,data:{dispatch:period.records.dispatch,drivers:masters.drivers,assignments:masters.assignments,settings:state.settings,incidents:state.incidents,transportHistory:period.records.transportHistory||[]}});
 const r=ev.results.find(x=>x.driverId===driver);
 const cfg=state.settings.eval,tier=[100,80,60].find(n=>r?.days>=Math.ceil(n*ev.factor));
 const events=state.incidents.filter(x=>x.driverId===driver&&x.date>=from&&x.date<=to).map(x=>({
  day:x.date,grade:Number(x.accidentGrade)||0,pending:!!x.gradePending,type:['사고','클레임','원인 불명 데미지'].indexOf(x.type),
  status:({history:0,received:1,open:1,processing:2,progress:2,closed:3,completed:3,done:3})[x.status]??4,points:confirmedPenalty([x],cfg.penalties.incident)
 }));
 return {grade:r?.count||r?.usage.checked?r.grade:'',score:r?.total,penalty:r?.penalty||0,events,detail:r&&{base:r.baseScore,available:r.available,count:r.count,days:r.days,customers:r.customers,destinations:r.destinations,used:r.usage.used,checked:r.usage.checked,bonus:tier?(cfg.bonus?.['d'+tier]??({60:4,80:6,100:8})[tier]):0,targets:ev.standards,weights:ev.weights,scores:r.subscores,grades:GRADE_RANGES}};
}
