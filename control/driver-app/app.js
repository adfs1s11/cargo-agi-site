import {installSearchInputs} from '../assets/js/core/multi-search.js';
import {bindLoginInput} from './login-input.js';
import {connectionMode,renderConnection} from './phone-connect.js';
const connection=connectionMode();
const connectLink='<a class="pair-back" href="?connect=phone">PC에서 휴대폰 로그인 연결</a>';
installSearchInputs();
import {renderCredentials,deadlineText,koreaDay} from './credential-center.js?v=20261208-expiry';
import {vinNotice,vehicleCard,bindVinConfirmation} from './yard.js?v=20261205-unified-yard';
import {touchFields} from './touch-controls.js';
import {driverMenu,bindMenu} from './touch-menu.js?v=20261211-gm-load';
import {renderGwangmyeong} from './gwangmyeong.js?v=20261211-gm-turns';
import {renderPortWork} from './port-work.js?v=20261207-port-crew';
import {renderFreight,tripControls,eventChoice,saveEvent,eventPoint} from './transport.js?v=20261204-zeekr-gate';
import {renderRegistration} from './registration.js?v=20261203-touch';
import {readVinBarcode} from './vin-barcode.js';
import {renderSafetyPlans} from './safety-plans.js';
import {renderDriverTasks} from './tasks.js?v=20261203-touch';
import {taskNeedsInput,taskUnread} from './task-model.js';
import {renderNoticeCenter} from './notices.js?v=20261203-touch';
import {demoNotices} from './notice-demo.js';
import * as api from './api.js';
import {bindGate} from './zeekr-gate.js';
import {renderEquipmentReports} from './equipment-reports.js?v=20261203-touch';
import {renderDailyCheck} from './daily-check.js?v=20261203-ci3';
import {renderEquipmentInspection} from './equipment-inspection.js?v=20261203-touch';
import {compareVin,vinCandidates,validVin} from './domain.js';
import {markPhoto,sharePhoto} from './photo.js';
import {BASE_TEMPLATE,STATUSES,validateInspection} from '../driver/policy.js';
const root=document.querySelector('#app'),esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
const entryPage=()=>location.hash==='#registration'?'registration':'orders';
let orderRequest=0;const demoTrips=new Map();
let registrationController,deliveryAdvice;
import {bindDeliveryAdvice} from './delivery-advice.js?v=20261209-route-warnings';
let config,demo=false,data=null,orders=[],date=today(),page=entryPage(),dirty=false,photoUrl='',photoFile=null,epoch=0;
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
const alert=message=>{const el=document.querySelector('#message');if(el){el.textContent=message;el.scrollIntoView({block:'nearest'});}};
const run=fn=>async e=>{const button=e?.currentTarget;button&&(button.disabled=true);try{await fn(e);}catch(error){alert(error.message||'처리하지 못했습니다.');}finally{button?.isConnected&&(button.disabled=false);}};
function cleanPhoto(){if(photoUrl)URL.revokeObjectURL(photoUrl);photoUrl='';photoFile=null;}
function login(){deliveryAdvice?.stop();registrationController?.abort();epoch++;data=null;orders=[];dirty=false;cleanPhoto();root.innerHTML=`<section class="login-card"><h1>기사 로그인</h1><p>휴대폰 번호와 비밀번호를 입력한 후 문자로 인증합니다.</p>${!config.enabled?`<p class="notice">${esc(config.reason)}</p>`:''}<form id="driver-login"><label>휴대폰 번호<input id="username" type="tel" inputmode="tel" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="010-0000-0000" required></label><label>비밀번호<input id="password" type="password" autocomplete="current-password" required></label><label class="check"><input id="show-password" type="checkbox">비밀번호 보기</label><label class="check"><input id="remember" type="checkbox" checked>본인 휴대폰에서 14일 동안 로그인 유지</label><div id="driver-sms" hidden><label>문자 인증번호 · 5분 이내<input id="driver-code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}"></label></div><button id="verify" type="submit" ${config.enabled?'':'disabled'}>인증번호 받기</button><button type="button" class="secondary" id="driver-back" hidden>다시 로그인 · 문자 재요청</button></form><p id="message" role="alert"></p><p class="muted">휴대폰 번호·비밀번호를 잊었거나 차량이 보이지 않으면 관리자에게 문의하세요. 공용 기기에서는 로그인 상태 유지를 선택하지 마세요.</p><p><a href="notices.html">로그인 없이 공지 보기</a></p><button id="preview" class="secondary">샘플 화면 둘러보기</button><button id="camera-only" class="secondary">사진 워터마크만 사용</button></section>`;
 const inputTools=bindLoginInput(document.querySelector('#driver-login'));
 document.querySelector('#driver-login').insertAdjacentHTML('afterend',connectLink);
 let proof;
 const find=id=>document.getElementById(id),button=find('verify'),back=find('driver-back');
 back.onclick=()=>{if(!button.disabled)login();};
 find('driver-login').onsubmit=async event=>{
  event.preventDefault();if(button.disabled)return;
  button.disabled=true;back.disabled=true;
  const message=find('message');message.textContent=proof?'인증 확인 중…':'문자 요청 중…';
  try{
   if(!proof){
    if(!inputTools.ready())throw Error('비밀번호를 입력해 주세요.');
    proof=await api.loginPassword(find('username').value,find('password').value,find('remember').checked);
    if(!button.isConnected)return;
    inputTools.finish();
    find('username').readOnly=true;find('password').value='';
    for(const id of ['password','show-password','remember']){find(id).disabled=true;find(id).closest('label').hidden=true;}
    find('driver-sms').hidden=false;back.hidden=false;button.textContent='인증하고 로그인';
    message.textContent='문자로 받은 6자리를 입력하세요.';find('driver-code').required=true;find('driver-code').focus();return;
   }
   data=await api.finishLogin(proof,find('driver-code').value.trim());
   if(!button.isConnected)return;
   proof=null;demo=false;page=entryPage();shell();
  }catch(error){
   if(!proof&&/비밀번호와 등록 상태/.test(error.message)){
    inputTools.rejected();
    message.textContent='로그인 정보를 확인하지 못해 인증 문자를 보내지 않았습니다. 같은 오류가 반복되면 재시도를 멈추고 관리자에게 아래 확인 시각을 알려 주세요.\n확인 시각 '+new Date().toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false})+' (한국시간)';
   }else message.textContent=error.message;
   message.scrollIntoView({block:'nearest'});
  }
  finally{if(button.isConnected){button.disabled=false;back.disabled=false;}}
 };
 document.querySelector('#preview').onclick=()=>{demo=true;data={name:'체험 기사',vehicles:[{id:'demo-equipment',plateNo:'체험 장비'}],notices:demoNotices(),template:BASE_TEMPLATE,features:{orders:true,plans:true}};demoTrips.clear();page='orders';shell();};
 document.querySelector('#camera-only').onclick=()=>{demo=false;data=null;page='photos';shell();};
}
async function load(){data=await api.rpc('tms_driver_home');shell();}
function shell(){deliveryAdvice?.stop();if(page==='orders'&&data?.features?.orders!==true)page='notices';registrationController?.abort();epoch++;cleanPhoto();root.innerHTML=`${demo?'<p class="notice">체험 화면 · 아래 자료는 가상 예시이며 제출·확인은 서버에 저장되지 않습니다.</p>':''}<p class="driver-identity"><strong>${esc(data?.name||'워터마크 사진 도구')}</strong> <span class="tag">${data?'기사 전용':'사진은 이 휴대폰에서만 처리'}</span></p>${driverMenu(data,demo,page)}<div id="notice-attention"></div><div id="delivery-attention"></div><div id="credential-attention"></div><div id="content" data-screen="${esc(page)}"></div><p id="message" role="alert" class="error"></p><button id="exit" class="secondary">${data?'로그아웃':'처음으로'}</button>`;
 bindMenu(root);
 document.querySelectorAll('[data-page]').forEach(button=>{button.setAttribute('aria-current',button.dataset.page===page?'page':'false');button.onclick=()=>{if(dirty&&!confirm('작성 중인 화면을 닫을까요? 입력은 임시 저장 상태를 확인하세요.'))return;dirty=false;page=button.dataset.page;shell();window.scrollTo(0,0);};});
 if(data&&!demo)deliveryAdvice=bindDeliveryAdvice(document.querySelector('#delivery-attention'),{rpc:api.rpc,getDay:()=>page==='orders'?date:today(),showRouteWarnings:page==='orders'});
 updateNoticeIndicator();if(data&&!demo){const generation=epoch;api.rpc('tms_driver_tasks').then(result=>{if(generation===epoch)updateTaskIndicator(result);}).catch(()=>{const nav=document.querySelector('#task-nav');if(nav&&generation===epoch)nav.querySelector('.menu-label').textContent='내 할 일·결과 확인';});}
 document.querySelector('#exit').onclick=run(async()=>{if(dirty&&!confirm('입력 내용을 닫고 로그아웃할까요?'))return;await api.logout();demo=false;login();});
 if(data&&!demo)document.querySelector('#exit').insertAdjacentHTML('beforebegin',connectLink);
 if(page!=='photos'&&!data){document.querySelector('#content').innerHTML='<section><h2>기사 인증이 필요합니다</h2><p>본인 점검·입력 요청·처리 결과는 휴대폰 번호로 로그인한 후 이용할 수 있습니다.</p></section>';return;}
 if(data&&!demo){
   const gm=root.querySelector('[data-page="gwangmyeong"]');
   if(gm)api.rpc('mm_gm_has_work').then(allowed=>{if(gm.isConnected)gm.hidden=!allowed;}).catch(()=>{});
 }
 if(data&&!demo&&page==='orders'){
  const banner=document.querySelector('#credential-attention');
  api.rpc('tms_doc_driver_home').then(info=>{if(!banner.isConnected)return;
   const today=koreaDay(),due=info.deadlines.filter(r=>/^\d{4}-\d{2}-\d{2}$/.test(r.expiry)&&Date.parse(r.expiry)-Date.parse(today)<=30*86400000);
   if(due.length){const b=document.createElement('button');b.type='button';b.textContent='갱신 확인 '+due.length+'건 · '+due.map(r=>r.label+' '+r.kind+' '+deadlineText(r.expiry,today)).join(' / ');b.onclick=()=>document.querySelector('[data-page="credentials"]')?.click();banner.append(b);}
  }).catch(()=>{if(banner.isConnected)banner.textContent='만료 일정 조회 지연 · 내 서류에서 다시 확인하세요.';});
 }
 if(page==='credentials'&&data&&!demo){registrationController=new AbortController();renderCredentials(document.querySelector('#content'),{vehicles:data.vehicles||[],signal:registrationController.signal,onDirty:v=>{dirty=v;}});}
 else if(page==='registration'&&data&&!demo){registrationController=new AbortController();renderRegistration(document.querySelector('#content'),{vehicles:data.vehicles||[],onDirty:v=>{dirty=v;},signal:registrationController.signal});}
 else if(page==='daily'){const generation=epoch;renderDailyCheck(document.querySelector('#content'),{data,demo,onDirty:value=>{if(epoch===generation)dirty=value;}});}
 else if(page==='gwangmyeong'&&data&&!demo){registrationController=new AbortController();const generation=epoch;renderGwangmyeong(document.querySelector('#content'),{rpc:api.rpc,signal:registrationController.signal,onDirty:v=>{if(epoch===generation)dirty=v;}});}
 else if(page==='port'){renderPortWork(document.querySelector('#content'),{rpc:api.rpc,today:today(),esc});}
 else if(page==='freight'){renderFreight(document.querySelector('#content'),{rpc:api.rpc,demo,today:today()});}
 else if(page==='tasks'){const generation=epoch;renderDriverTasks(document.querySelector('#content'),{data,demo,onDirty:value=>{if(generation===epoch)dirty=value;},onCount:result=>{if(generation===epoch)updateTaskIndicator(result);}}).catch(error=>{if(generation===epoch)alert(error.message);});}
 else if(page==='plans'){renderSafetyPlans(document.querySelector('#content'),{demo,onTasks:()=>{page='tasks';shell();},onReport:()=>{page='reports';shell();}});}
 else if(page==='reports'){const generation=epoch;renderEquipmentReports(document.querySelector('#content'),{data,demo,onDirty:value=>{if(generation===epoch)dirty=value;}}).catch(error=>{if(generation===epoch)alert(error.message);});}
 else ({orders:renderOrders,safety:renderSafety,notices:renderNotices,photos:renderPhotos})[page]();
}
async function renderOrders(){const seq=++orderRequest,day=date;orders=[];const content=document.querySelector('#content'),generation=epoch;content.innerHTML=`<section><h1>내 배차</h1><label>운송일<input id="day" type="date" value="${esc(date)}"></label><button id="query">배차 · 위치 조회</button><section id="gate-panel" hidden></section><div id="order-list">조회 중…</div></section><section><h2>VIN 바코드·문자 촬영</h2><p>지원 휴대폰에서는 바코드를 먼저 읽고, 미지원·미인식 시 문자 인식을 시도합니다. 사진에서 인식한 VIN은 후보입니다. 사진과 17자리를 직접 확인한 뒤 비교하세요.</p><input id="vin-photo" type="file" accept="image/*" capture="environment"><label>확인한 VIN<input id="vin" maxlength="30" autocomplete="off" placeholder="차대번호 17자리"></label><button id="compare">내 배차와 비교</button><div id="vin-result" role="status"></div></section>`;
 touchFields(content);
 document.querySelector('#query').onclick=run(async()=>{date=document.querySelector('#day').value;void deliveryAdvice?.refresh();await renderOrders();});
 let yardAvailable=demo;
 const active=()=>generation===epoch&&seq===orderRequest&&content.isConnected&&page==='orders'&&document.querySelector('#day')?.value===day;
 const input=content.querySelector('#vin'),answer=content.querySelector('#vin-result');
 content.querySelector('#day').addEventListener('input',()=>{answer.replaceChildren();});
 input.oninput=()=>answer.replaceChildren();
 document.querySelector('#compare').onclick=()=>{if(!active()){alert('운송일을 조회한 뒤 비교하세요.');return;}const result=compareVin(document.querySelector('#vin').value,orders);document.querySelector('#vin-result').innerHTML=`<div class="${result.status}">${esc(result.message)}${(result.matches||[]).map(r=>`<p>${esc(r.origin)} → ${esc(r.destination)} · ${esc(r.position||'위치 미입력')}</p>`).join('')}</div>`;bindVinConfirmation(answer,result,async row=>{if(!active()||input.value.trim().toUpperCase()!==row.vin)throw Error('운송일과 VIN을 다시 확인하세요.');if(demo)demoTrips.set(day,{...demoTrips.get(day),vinCheckedAt:new Date().toISOString()});else await api.rpc('mm_driver_yard',{p_day:day,p_order:row.id,p_scope:row.scope,p_vin:row.vin});if(active()){await renderOrders();alert('차량 확인을 기록했습니다.');}},yardAvailable);};
 document.querySelector('#vin-photo').onchange=run(async e=>{const file=e.target.files?.[0];if(!file)return;if(file.size>15*1024*1024)throw Error('15MB 이하 사진을 선택하세요.');let worker,url;alert('휴대폰에서 VIN 인식 중… 사진은 전송하지 않습니다.');try{let scan;try{scan=await readVinBarcode(file);}catch{scan={supported:false,values:[]};}if(!active())return;if(scan.values.length===1){answer.replaceChildren();input.value=scan.values[0];alert('바코드 후보를 차량과 직접 대조한 뒤 ‘내 배차와 비교’를 눌러 주세요.');return;}if(scan.values.length>1){alert('서로 다른 VIN 바코드가 여러 개입니다. 한 차량만 다시 촬영하세요.');return;}alert(scan.supported?'바코드를 읽지 못해 문자 인식을 시도합니다.':'이 브라우저는 바코드 인식을 지원하지 않아 문자 인식을 시도합니다.');const base=new URL('../driver/vendor/',location.href).href;worker=await Tesseract.createWorker('eng',1,{workerPath:base+'worker.min.js',corePath:base,langPath:base,cacheMethod:'none'});url=URL.createObjectURL(file);const result=await worker.recognize(url),candidates=vinCandidates(result.data.text);if(!active())return;if(candidates.length===1){answer.replaceChildren();input.value=candidates[0];alert('인식 후보를 사진과 비교한 뒤 ‘내 배차와 비교’를 눌러 주세요.');}else alert('VIN을 한 개로 확정하지 못했습니다. 직접 입력해 주세요.');}finally{await worker?.terminate();if(url)URL.revokeObjectURL(url);}});
 try{let progressAvailable=true;const result=demo?{orders:[{id:'demo-order',vin:'ABCDEFGH123456789',date,model:'체험 상품차량',customer:'체험 거래처',origin:'체험 출고장',destination:'체험 도착지',position:'A구역 12열',turn:1,channel:'internal',...demoTrips.get(day)}]}:await api.rpc('mm_driver_yard',{p_day:day}).then(rows=>{yardAvailable=true;return rows;}).catch(e=>{if(!/could not find the function|schema cache|PGRST202/i.test(e.message))throw e;return api.rpc('mm_zeekr_driver_orders',{p_date:day});}).catch(e=>{if(!/could not find the function|schema cache|PGRST202/i.test(e.message))throw e;return api.rpc('mm_driver_trips',{p_date:day});}).then(orders=>({orders})).catch(async e=>{if(!/could not find the function|schema cache|PGRST202/i.test(e.message))throw e;progressAvailable=false;return api.rpc('tms_driver_orders',{p_date:day});});if(!active())return;orders=result.orders.map(order=>{if(demo||order.departmentLabel==='KGM'||['field','workbook'].includes(order.positionSource))return order;const {position,positionUpdatedAt,...clean}=order;return clean;});
 if(!demo&&orders.length){const pending=await api.rpc('mm_gm_pending_orders',{p_day:day}).catch(err=>{if(/PGRST202|could not find the function|schema cache/i.test(err.message))return [];throw err;});if(!active())return;const reserved=new Set(pending);orders=orders.filter(r=>!reserved.has(r.id));}
 if(!demo)bindGate(content.querySelector('#gate-panel'),orders,day,async body=>{
   const share=!!content.querySelector('[data-gate-share]')?.checked;
   const point=share?await eventPoint():null;
   if(!active())throw Error('배차일을 다시 확인하세요.');
   const result=await api.gateDeparture(body);
   if(generation===epoch)result.checkpoint=await saveEvent(api.rpc,day,'depart',body.load.map(x=>({id:x.id,scope:x.scope,eta:x.day+' '+x.period})),{share,point});
   return result;
 },async msg=>{if(epoch!==generation||seq!==orderRequest)return;await renderOrders();alert(msg);});
 document.querySelector('#order-list').innerHTML=orders.length?vinNotice(orders,esc)+(orders.some(r=>!validVin(r.vin))?'<p class="notice">17자리 VIN이 아닌 원본 번호가 포함되어 있습니다. 해당 건은 바코드 대조를 확정할 수 없으므로 담당자에게 전체 차대번호를 확인하세요.</p>':'')+orders.map(r=>`<article><span class="tag">${esc(r.departmentLabel||'수입차')}</span><span class="tag">${esc(r.turn||'미확인')}회전</span>${vehicleCard(r,esc,yardAvailable||demo)}<div data-order-advice="${esc(r.id)}"></div><p>${esc(r.origin)} → ${esc(r.destination)}</p>${r.positionUpdatedAt?`<p class="muted">위치 갱신 ${esc(new Date(r.positionUpdatedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}))}</p>`:''}<p>${esc(r.customer)}</p>${progressAvailable?tripControls(r):'<p>운행 상태 연동 준비 중</p>'}</article>`).join(''):'<p>본인에게 연결된 배차가 없습니다. 배차 담당자에게 기사 연결 상태를 확인해 주세요.</p>';deliveryAdvice?.paintOrders();document.querySelectorAll('[data-trip]').forEach(b=>b.onclick=run(async()=>{const row=orders.find(r=>r.id===b.dataset.trip),action=b.dataset.action;if(!row||!active())return;const title=(row.vin||row.model)+' · '+row.destination+' '+(action==='depart'?'출발':'도착 완료');const choice=demo?confirm(title+'를 기록할까요?'):await eventChoice(title,action==='depart',day);if(!choice||!active())return;let feedback='';if(demo){const times=demoTrips.get(day)||{};times[action==='depart'?'departedAt':'arrivedAt']=new Date().toISOString();demoTrips.set(day,times);}else {await api.rpc('mm_driver_trips',{p_date:day,p_order:row.id,p_action:action,p_scope:row.scope});if(generation===epoch)feedback=await saveEvent(api.rpc,day,action,[{id:row.id,scope:row.scope,eta:choice.eta}],choice);}if(generation===epoch&&seq===orderRequest){await renderOrders();if(feedback&&generation===epoch)alert(feedback);}}));}catch(e){if(epoch===generation&&seq===orderRequest){orders=[];document.querySelector('#order-list').textContent='조회 실패 · 이전 자료를 표시하지 않습니다.';alert(e.message);}}
}
function renderSafety(){const generation=epoch;renderEquipmentInspection(document.querySelector('#content'),{data,demo,onDirty:value=>{if(generation===epoch)dirty=value;}}).catch(error=>{if(generation===epoch)alert(error.message);});}
function updateNoticeIndicator(){const unread=data?.notices?.filter(n=>!n.read)||[];const nav=document.querySelector('#notice-nav');if(nav)nav.querySelector('.menu-label').textContent='공지함'+(unread.length?' '+unread.length:'');const banner=document.querySelector('#notice-attention');if(banner){const required=unread.filter(n=>n.important).length;banner.innerHTML=required&&page!=='notices'?`<div class="nc-attention"><strong>아직 확인하지 않은 필독 공지 ${required}건</strong><button id="notice-open">공지 확인</button></div>`:'';banner.querySelector('#notice-open')?.addEventListener('click',()=>document.querySelector('#notice-nav').click());}}
function updateTaskIndicator(result){const count=result.tasks.filter(taskNeedsInput).length+result.history.filter(taskUnread).length;const nav=document.querySelector('#task-nav');if(nav)nav.querySelector('.menu-label').textContent='내 할 일·결과'+(count?' '+count:'');}
function renderNotices(){const generation=epoch;renderNoticeCenter(document.querySelector('#content'),{data,demo,onTasks:()=>{page='tasks';shell();},onChange:()=>{if(generation===epoch)updateNoticeIndicator();}}).catch(error=>{if(generation===epoch)alert(error.message);});}
function renderPhotos(){document.querySelector('#content').innerHTML=`<section><h1>사진 촬영·전달</h1>${data?'<p><button id="photo-tasks">요청받은 사진 제출·피드백</button><button id="photo-reports" class="secondary">차량 문제 사진 신고</button></p>':''}<h2>워터마크 사진</h2><p>사진은 이 휴대폰에서 처리합니다. 원본을 변경하거나 서버에 자동 업로드하지 않습니다.</p><label>VIN (선택)<input id="photo-vin" maxlength="17"></label><label>차량 위치 (선택)<input id="photo-location" maxlength="80" placeholder="예: A구역 12열"></label><label>촬영·사진 선택<input id="capture" type="file" accept="image/*" capture="environment"></label><p class="muted">워터마크에는 입력한 VIN·위치와 처리시각(KST)이 표시됩니다. 실제 촬영시각이나 GPS 위치를 증명하지 않습니다.</p><img id="photo-preview" alt="워터마크 사진 미리보기" hidden><button id="photo-share" disabled>사진 공유·저장</button><p id="photo-result" role="status"></p><p class="muted">공유 목록에 루티나·첼로가 나타나면 선택하세요. 나타나지 않으면 사진을 저장한 뒤 해당 앱의 사진 첨부 기능을 사용하세요. 다른 앱의 자동 등록은 지원하지 않습니다.</p></section>`;
 document.querySelector('#photo-tasks')?.addEventListener('click',()=>{page='tasks';shell();});document.querySelector('#photo-reports')?.addEventListener('click',()=>{page='reports';shell();});
 document.querySelector('#capture').onchange=run(async e=>{const file=e.target.files?.[0];if(!file)return;const generation=epoch;const marked=await markPhoto(file,{vin:document.querySelector('#photo-vin').value,location:document.querySelector('#photo-location').value,source:'selected'});if(generation!==epoch)return;cleanPhoto();photoFile=marked;photoUrl=URL.createObjectURL(photoFile);const preview=document.querySelector('#photo-preview');preview.src=photoUrl;preview.hidden=false;document.querySelector('#photo-share').disabled=false;});
 document.querySelector('#photo-share').onclick=run(async()=>{try{const action=await sharePhoto(photoFile);document.querySelector('#photo-result').textContent=action==='share'?'휴대폰 공유창으로 전달했습니다. 대상 앱에서 등록 결과를 확인하세요.':'사진 저장을 요청했습니다. 다운로드한 사진을 대상 앱에서 선택하세요.';}catch(e){if(e.name!=='AbortError')throw e;}});
}
let lastAttentionRefresh=0;document.addEventListener('visibilitychange',()=>{if(document.hidden||!data||demo||Date.now()-lastAttentionRefresh<60000)return;lastAttentionRefresh=Date.now();const generation=epoch;api.rpc('tms_driver_tasks').then(result=>{if(generation===epoch)updateTaskIndicator(result);}).catch(()=>{});});
try{config=await api.init();if(config.enabled&&connection){
 renderConnection(root,connection,home=>{data=home;demo=false;page=entryPage();shell()});
}else if(config.enabled&&api.hasSession()){try{await load();}catch(e){login();alert(e.message);}}else login();}catch(e){root.textContent='연결 설정을 확인하지 못했습니다. '+e.message;}
