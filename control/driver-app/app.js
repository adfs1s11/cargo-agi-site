import {locationLabel,turn} from './turn-list.js';
import {inView,remember,mountCarrier,tripTitle,unchanged} from './carrier.js';
import {installFirstUse} from './first-use.js';
import {installSearchInputs} from '../assets/js/core/multi-search.js';
import {bindLoginInput} from './login-input.js';
import {connectionMode,renderConnection} from './phone-connect.js';
const connection=connectionMode();
const connectLink='<a class="pair-back" href="?connect=phone">PC에서 휴대폰 로그인 연결</a>';
installSearchInputs();
import {renderCredentials,deadlineText,koreaDay} from './credential-center.js?v=20261208-expiry';
import {bindVinConfirmation} from './yard.js?v=20261205-unified-yard';
import {touchFields} from './touch-controls.js';
import {renderDriverShell,paintNoticeIndicator} from './driver-shell.js';
import {renderGwangmyeong} from './gwangmyeong.js?v=20261211-gm-turns';
import {renderPortWork} from './port-work.js?v=20261207-port-crew';
import {watchWeek,weeklyFreight} from './weekly-freight.js?v=20261222-week';
let selectedWeek;
import {renderFreight,tripControls,eventChoice,saveEvent,eventPoint} from './transport.js?v=carrier1';
import {renderRegistration} from './registration.js?v=20261203-touch';
import {scanPortPhoto} from './port-work.js?v=20261211-gm-load';
import {ordersView,displayOrders,paintMatches} from './route-card.js?v=carrier1';
import {loadTool} from './lazy-tool.js';
import {renderReview} from './my-review.js';
import {renderHub,attachReward} from './hub.js';
import {renderSafetyPlans} from './safety-plans.js';
import {renderDriverTasks} from './tasks.js?v=20261203-touch';
import {taskNeedsInput,taskUnread} from './task-model.js';
import {renderVehiclePhotos} from './vehicle-photos.js';
import {renderNoticeCenter} from './notices.js?v=20261203-touch';
import {demoNotices} from './notice-demo.js';
import * as api from './api.js';
import {bindGate} from './zeekr-gate.js';
import {renderEquipmentReports} from './equipment-reports.js?v=20261203-touch';
import {renderDailyCheck} from './daily-check.js?v=20261203-ci3';
import {renderEquipmentInspection} from './equipment-inspection.js?v=20261203-touch';
import {normalizeVin,compareVin,vinCandidates,validVin} from './domain.js';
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
function login(){deliveryAdvice?.stop();registrationController?.abort();epoch++;data=null;orders=[];dirty=false;cleanPhoto();root.innerHTML=`<section class="login-card"><h1>기사 로그인</h1><p>휴대폰 번호와 비밀번호를 입력한 후 문자로 인증합니다.</p>${!config.enabled?`<p class="notice">${esc(config.reason)}</p>`:''}<form id="driver-login"><label>휴대폰 번호<input id="username" type="tel" inputmode="tel" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="010-0000-0000" required></label><label>비밀번호<input id="password" type="password" autocomplete="current-password" required></label><label class="check"><input id="show-password" type="checkbox">비밀번호 보기</label><label class="check"><input id="remember" type="checkbox">본인 휴대폰에서 2주(14일) 로그인 유지</label><div id="driver-sms" hidden><label>문자 인증번호 · 5분 이내<input id="driver-code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}"></label></div><button id="verify" type="submit" ${config.enabled?'':'disabled'}>인증번호 받기</button><button type="button" class="secondary" id="driver-back" hidden>다시 로그인 · 문자 재요청</button></form><p id="message" role="alert"></p><p class="muted">휴대폰 번호·비밀번호를 잊었거나 차량이 보이지 않으면 관리자에게 문의하세요. 공용 기기에서는 로그인 상태 유지를 선택하지 마세요.</p><p><a href="notices.html">로그인 없이 공지 보기</a></p><button id="preview" class="secondary">샘플 화면 둘러보기</button><button id="camera-only" class="secondary">사진 워터마크만 사용</button></section>`;
 if(config.enabled)installFirstUse(root,api.requestFirstUse,phone=>{
  const form=root.querySelector('#driver-login');
  form.querySelector('#username').value=phone;form.querySelector('#username').dispatchEvent(new Event('input',{bubbles:true}));
  form.querySelector('#password').value='';form.querySelector('#password').focus();
  root.querySelector('#message').textContent='비밀번호를 설정했습니다. 새 비밀번호로 로그인하세요.';
 });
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
function shell(){deliveryAdvice?.stop();if(page==='orders'&&data?.features?.orders!==true)page='notices';registrationController?.abort();epoch++;cleanPhoto();renderDriverShell(root,data,demo,page,esc);
 if(data&&!demo)watchWeek(document.querySelector('#week-attention'),api.rpc,issue=>{
   selectedWeek=issue;root.querySelector('[data-page="freight"]')?.click();selectedWeek=undefined;
 });
 document.querySelectorAll('[data-page]').forEach(button=>{button.setAttribute('aria-current',(button.dataset.page===page||button.dataset.page==='notices'&&page==='plans')?'page':'false');button.onclick=()=>{if(dirty&&!confirm('작성 중인 화면을 닫을까요? 입력은 임시 저장 상태를 확인하세요.'))return;dirty=false;if(button.dataset.page==='orders'&&button.hasAttribute('data-today'))date=today();page=button.dataset.page;button.removeAttribute('data-today');shell();window.scrollTo(0,0);};});
 if(data&&!demo)deliveryAdvice=bindDeliveryAdvice(document.querySelector('#delivery-attention'),{rpc:api.rpc,getDay:()=>page==='orders'?date:today(),showRouteWarnings:true,watchDays:()=>{const d=today();return [d,new Date(Date.parse(d+'T00:00:00Z')+86400000).toISOString().slice(0,10)]}});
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
 if(page==='credentials'&&data&&!demo){registrationController=new AbortController();const generation=epoch;renderCredentials(document.querySelector('#content'),{vehicles:data.vehicles||[],signal:registrationController.signal,onDirty:v=>{if(generation===epoch)dirty=v;}});}
 else if(page==='vehiclePhotos'&&data){
  registrationController=new AbortController();const generation=epoch;
  renderVehiclePhotos(document.querySelector('#content'),{data,rpc:api.rpc,demo,signal:registrationController.signal,onDirty:v=>{if(epoch===generation)dirty=v;}});
 }
 else if(page==='registration'&&data&&!demo){registrationController=new AbortController();renderRegistration(document.querySelector('#content'),{vehicles:data.vehicles||[],onDirty:v=>{dirty=v;},signal:registrationController.signal});}
 else if(page==='daily'){const generation=epoch;renderDailyCheck(document.querySelector('#content'),{data,demo,onDirty:value=>{if(epoch===generation)dirty=value;}});}
 else if(page==='gwangmyeong'&&data&&!demo){registrationController=new AbortController();const generation=epoch;renderGwangmyeong(document.querySelector('#content'),{rpc:api.rpc,signal:registrationController.signal,onDirty:v=>{if(epoch===generation)dirty=v;}});}
 else if(page==='port'){renderPortWork(document.querySelector('#content'),{rpc:api.rpc,today:today(),esc});}
 else if(['tips','learning','credits'].includes(page)){
  registrationController=new AbortController();
  const generation=epoch;
  renderHub(document.querySelector('#content'),{page,demo,signal:registrationController.signal,onDirty:v=>{if(generation===epoch)dirty=v}});
 }
 else if(page==='review'){renderReview(document.querySelector('#content'),{demo,today:today(),request:api.myReview});}
 else if(page==='freight'){const view=document.querySelector('#content');renderFreight(view,{rpc:api.rpc,demo,today:today()});if(!demo)weeklyFreight(view,api.rpc,selectedWeek);}
 else if(page==='tasks'){const generation=epoch;renderDriverTasks(document.querySelector('#content'),{data,demo,onDirty:value=>{if(generation===epoch)dirty=value;},onCount:result=>{if(generation===epoch)updateTaskIndicator(result);}}).catch(error=>{if(generation===epoch)alert(error.message);});}
 else if(page==='plans'){renderSafetyPlans(document.querySelector('#content'),{demo,onTasks:()=>{page='tasks';shell();},onReport:()=>{page='reports';shell();}});}
 else if(page==='reports'){const generation=epoch;renderEquipmentReports(document.querySelector('#content'),{data,demo,onDirty:value=>{if(generation===epoch)dirty=value;}}).catch(error=>{if(generation===epoch)alert(error.message);});}
 else ({orders:renderOrders,safety:renderSafety,notices:renderNotices,photos:renderPhotos})[page]();
}
let tripBusy=false;
const demoKey=(day,row)=>day+'|'+row.id;
async function renderOrders(){const seq=++orderRequest,day=date;orders=[];const content=document.querySelector('#content'),generation=epoch;
 const state=content.querySelector('.run-sheet')?.dataset.day===day?remember(content):{};
 content.innerHTML=ordersView(esc(day));content.querySelector('.run-sheet').dataset.day=day;
 touchFields(content);
 document.querySelector('#query').onclick=run(async()=>{if(!document.querySelector('#day').value)return;date=document.querySelector('#day').value;void deliveryAdvice?.refresh();await renderOrders();});
 let yardAvailable=demo;
 const active=()=>generation===epoch&&seq===orderRequest&&content.isConnected&&page==='orders'&&document.querySelector('#day')?.value===day;
 const input=content.querySelector('#vin'),answer=content.querySelector('#vin-result');
 const shoot=content.querySelector('#shoot'),photo=content.querySelector('#vin-photo');
 shoot.onclick=()=>{if(active())photo.click()};
 const resetScan=()=>{answer.replaceChildren();paintMatches(content,orders)};
 content.querySelector('#day').addEventListener('input',()=>{resetScan();content.querySelectorAll('.carrier-dock,.carrier-panel').forEach(el=>el.hidden=!active());content.querySelector('#find-vehicles').hidden=!active();content.querySelector('#order-list').hidden=!active();shoot.disabled=!active()||!orders.length;content.querySelector('#run-count').hidden=!active();content.querySelector('#gate-panel').inert=!active()});
 input.oninput=resetScan;
 const candidate=vin=>{input.value=vin;content.querySelector('#manual').open=true;content.querySelector('#compare').click();answer.scrollIntoView({block:'center'})};
 document.querySelector('#compare').onclick=()=>{if(!active()){alert('운송일을 조회한 뒤 비교하세요.');return;}const result=compareVin(input.value,orders.filter(r=>inView(content.querySelector('.run-sheet'),r)));if(result.status==='mismatch'&&(content.querySelector('.run-sheet').dataset.turn||content.querySelector('.run-sheet').dataset.division))result.message='선택한 배차와 일치하지 않습니다. 운송일·구분·회전을 확인하세요.';
 paintMatches(content,orders,result.matches);document.querySelector('#vin-result').innerHTML=`<div class="${result.status}">${esc(result.message)}${(result.matches||[]).map(r=>`<p>${esc(r.origin)} → ${esc(r.destination)} · ${esc(locationLabel(r))}</p>`).join('')}</div>`;bindVinConfirmation(answer,result,async row=>{if(!active()||tripBusy||normalizeVin(input.value)!==normalizeVin(row.vin))throw Error('운송일과 VIN을 다시 확인하세요.');if(demo)demoTrips.set(demoKey(day,row),{...demoTrips.get(demoKey(day,row)),vinCheckedAt:new Date().toISOString()});else await api.rpc('mm_driver_yard',{p_day:day,p_order:row.id,p_scope:row.scope,p_vin:normalizeVin(row.vin)});if(active()){await renderOrders();
 if(generation===epoch&&seq+1===orderRequest&&orders.some(x=>x.id===row.id&&x.vinCheckedAt)){
  const result=content.querySelector('#vin-result');
  result.textContent='✓ '+normalizeVin(row.vin).slice(-6)+' 실차 확인 완료 · 다음 차량을 촬영하세요.';
  content.querySelector('#shoot').scrollIntoView({block:'center'});
 }}},yardAvailable);};
 document.querySelector('#vin-photo').onchange=run(async e=>{const file=e.target.files?.[0];photo.value='';if(!file)return;resetScan();input.value='';if(file.size>15*1024*1024)throw Error('15MB 이하 사진을 선택하세요.');let worker,url;shoot.disabled=true;answer.textContent='차대번호 확인 중…';try{const hits=await scanPortPhoto(file).catch(()=>[]);if(!active())return;if(hits.length===1){candidate(hits[0]);return;}if(hits.length>1){answer.textContent='여러 차대번호가 보입니다. 한 대만 촬영하세요.';return;}answer.textContent='사진에서 문자를 읽고 있습니다…';const Tesseract=await loadTool('Tesseract');if(!active())return;const base=new URL('../driver/vendor/',location.href).href;worker=await Tesseract.createWorker('eng',1,{workerPath:base+'worker.min.js',corePath:base,langPath:base,cacheMethod:'none'});url=URL.createObjectURL(file);const result=await worker.recognize(url),candidates=vinCandidates(result.data.text);if(!active())return;if(candidates.length===1)candidate(candidates[0]);else{answer.textContent='차대번호를 읽지 못했습니다. 다시 촬영하거나 직접 입력하세요.';content.querySelector('#manual').open=true;}}catch{if(active())answer.textContent='사진을 읽지 못했습니다. 다시 촬영하거나 직접 입력하세요.';}finally{if(active())shoot.disabled=false;await worker?.terminate();if(url)URL.revokeObjectURL(url);}});
 try{let progressAvailable=true;const result=demo?{orders:[{id:'demo-order',vin:'ABCDEFGH123456789',date,model:'체험 상품차량',customer:'체험 거래처',origin:'체험 출고장',destination:'체험 도착지',position:'A구역 12열',turn:1,channel:'internal',distanceKm:72,driverNote:'도착 전 담당자에게 연락',arrivalTime:'14:30',...demoTrips.get(day+'|demo-order')}]}:await api.rpc('mm_driver_yard',{p_day:day}).then(rows=>{yardAvailable=true;return rows;}).catch(e=>{if(!/could not find the function|schema cache|PGRST202/i.test(e.message))throw e;return api.rpc('mm_zeekr_driver_orders',{p_date:day});}).catch(e=>{if(!/could not find the function|schema cache|PGRST202/i.test(e.message))throw e;return api.rpc('mm_driver_trips',{p_date:day});}).then(orders=>({orders})).catch(async e=>{if(!/could not find the function|schema cache|PGRST202/i.test(e.message))throw e;progressAvailable=false;return api.rpc('tms_driver_orders',{p_date:day});});if(!active())return;orders=result.orders.map(order=>{if(demo||order.departmentLabel==='KGM'||['field','workbook'].includes(order.positionSource))return order;const {position,positionUpdatedAt,...clean}=order;return clean;});
 if(!demo&&orders.length){const pending=await api.rpc('mm_gm_pending_orders',{p_day:day}).catch(err=>{if(/PGRST202|could not find the function|schema cache/i.test(err.message))return [];throw err;});if(!active())return;const reserved=new Set(pending);orders=orders.filter(r=>!reserved.has(r.id));}
 if(!demo)bindGate(content.querySelector('#gate-panel'),orders,day,async body=>{
   const share=!!content.querySelector('[data-gate-share]')?.checked;
   const point=share?await eventPoint():null;
   if(!active())throw Error('배차일을 다시 확인하세요.');
   const result=await api.gateDeparture(body);
   if(generation===epoch)result.checkpoint=await saveEvent(api.rpc,day,'depart',body.load.map(x=>({id:x.id,scope:x.scope,eta:x.day+' '+x.period})),{share,point});
   return result;
 },async msg=>{if(epoch!==generation||seq!==orderRequest)return;await renderOrders();alert(msg);});
 displayOrders(content,orders,esc,yardAvailable||demo,progressAvailable);
 // Acknowledgement follows a successful, current render. It never marks VIN checks or departure.
 if(!demo&&active()){
   const items=orders.filter(r=>r.scope&&!r.practice&&r.departmentLabel!=='KGM').map(({id,scope})=>({id,scope}));
   if(items.length)void api.rpc('mm_dispatch_received',{p_day:day,p_items:items}).catch(()=>{});
 }
 if(!demo)void attachReward(content,orders,day,active,()=>document.querySelector('[data-page="credits"]')?.click()).catch(()=>{});
 deliveryAdvice?.paintOrders();
 async function report(items,action,batch=false){
  if(tripBusy||!active()||items.some(r=>!orders.includes(r)))return;
  tripBusy=true;
  let completed=0,feedback='',attempt=false,choiceForEvent;
  const sheet=content.querySelector('.run-sheet');
  try{
   const title=tripTitle(items,action,yardAvailable,batch);
   if(!title)return;
   const mixed=new Set(items.map(r=>r.destination)).size>1;
   const choice=demo?confirm(title+' 처리할까요?'):await eventChoice(title,action==='depart',day,!mixed);
   if(!choice||!active())return;
   choiceForEvent=choice;sheet.inert=true;attempt=true;
   if(batch&&!demo){
    const fresh=await api.rpc('mm_driver_yard',{p_day:day});
    const reserved=await api.rpc('mm_gm_pending_orders',{p_day:day});
    if(!active())return;
    if(!unchanged(items,fresh,reserved,action)){feedback='배차가 변경되었습니다. 다시 선택하세요.';return}
   }
   for(const row of items){
    if(!active())break;
    const indicator=sheet.querySelector('.carrier-panel [role=status]');
    if(indicator)indicator.textContent='처리 중 '+(completed+1)+' / '+items.length+'대';
    const dock=sheet.querySelector('.carrier-dock');
    if(dock)dock.textContent='운행 보고 중 · '+(completed+1)+' / '+items.length+'대';
    if(demo){
     const k=demoKey(day,row),times=demoTrips.get(k)||{};
     times[action==='depart'?'departedAt':'arrivedAt']=new Date().toISOString();
     demoTrips.set(k,times);
    }else{
     await api.rpc('mm_driver_trips',{p_date:day,p_order:row.id,p_action:action,p_scope:row.scope});
    }
    completed++;
   }
  }catch(e){
   feedback=attempt?'처리 중단 · '+(completed===0&&batch?'배차와 연결 상태를 확인하세요. ':'')+'자동 재전송하지 않습니다. 운행 상태를 다시 확인하세요.':e.message;
  }finally{
   try{
    if(active()&&attempt){
     if(!demo&&completed){
      const result=await saveEvent(api.rpc,day,action,items.slice(0,completed).map(r=>({id:r.id,scope:r.scope,eta:choiceForEvent?.eta})),choiceForEvent);
      feedback=[feedback,result].filter(Boolean).join(' ');
     }
     if(active()){
      await renderOrders();
      if(generation===epoch&&seq+1===orderRequest&&(batch||feedback)){
       if(!content.querySelector('.carrier-panel')){alert('운행 결과를 확인할 수 없습니다. 다시 조회한 뒤 처리하세요.');return}
       const unresolved=items.filter(r=>!orders.some(x=>x.id===r.id&&x.scope===r.scope&&(action==='depart'?x.departedAt||x.arrivedAt:x.arrivedAt)));
       const saved=items.length-unresolved.length;
       if(unresolved.length)feedback+=' 확인 필요 · '+unresolved.map(r=>turn(r)+' '+String(r.vin||r.model).slice(-6)).join(', ');
       alert('조회 결과 · '+(action==='depart'?'출발':'도착')+' 확인 '+saved+' / '+items.length+'대. '+feedback);
      }
     }
    }else if(active()&&feedback)alert(feedback);
   }finally{sheet.inert=false;tripBusy=false}
  }
 }
 mountCarrier(content,orders,state,report,progressAvailable&&yardAvailable);
 content.querySelectorAll('[data-trip]').forEach(b=>b.onclick=()=>report([orders[Number(b.closest('[data-row]').dataset.row)]],b.dataset.action));
 return true;
 }catch(e){if(epoch===generation&&seq===orderRequest){orders=[];document.querySelector('#order-list').textContent='조회 실패 · 이전 자료를 표시하지 않습니다.';alert(e.message);}}
}
function renderSafety(){const generation=epoch;renderEquipmentInspection(document.querySelector('#content'),{data,demo,onDirty:value=>{if(generation===epoch)dirty=value;}}).catch(error=>{if(generation===epoch)alert(error.message);});}
let jumpNotice=false,noticePending=false;
function updateNoticeIndicator(){
 paintNoticeIndicator(root,data,page,esc,()=>{jumpNotice=true;try{root.querySelector('#notice-nav')?.click();}finally{jumpNotice=false;}});
}
async function refreshBanner(){
 if(noticePending||document.hidden||!data||demo||page==='notices')return;
 const current=data;noticePending=true;
 try{
  const result=await api.rpc('tms_driver_notices');
  if(current===data&&page!=='notices'&&Array.isArray(result.notices)){data.notices=result.notices;updateNoticeIndicator();}
 }catch{/* Keep the last successful list. */}finally{noticePending=false;}
}
setInterval(refreshBanner,180000);
function updateTaskIndicator(result){const count=result.tasks.filter(taskNeedsInput).length+result.history.filter(taskUnread).length;const nav=document.querySelector('#task-nav');if(nav)nav.querySelector('.menu-label').textContent='내 할 일·결과'+(count?' '+count:'');}
function renderNotices(){const generation=epoch;renderNoticeCenter(document.querySelector('#content'),{data,demo,startUnread:jumpNotice,onPlans:data.features?.plans?()=>{page='plans';shell();}:null,onTasks:()=>{page='tasks';shell();},onChange:()=>{if(generation===epoch)updateNoticeIndicator();}}).catch(error=>{if(generation===epoch)alert(error.message);});}
function renderPhotos(){document.querySelector('#content').innerHTML=`<section><h1>사진 촬영·전달</h1>${data?'<p><button id="photo-tasks">요청받은 사진 제출·피드백</button><button id="photo-reports" class="secondary">차량 문제 사진 신고</button></p>':''}<h2>워터마크 사진</h2><p>사진은 이 휴대폰에서 처리합니다. 원본을 변경하거나 서버에 자동 업로드하지 않습니다.</p><label>VIN (선택)<input id="photo-vin" maxlength="17"></label><label>차량 위치 (선택)<input id="photo-location" maxlength="80" placeholder="예: A구역 12열"></label><label>촬영·사진 선택<input id="capture" type="file" accept="image/*" capture="environment"></label><p class="muted">워터마크에는 입력한 VIN·위치와 처리시각(KST)이 표시됩니다. 실제 촬영시각이나 GPS 위치를 증명하지 않습니다.</p><img id="photo-preview" alt="워터마크 사진 미리보기" hidden><button id="photo-share" disabled>사진 공유·저장</button><p id="photo-result" role="status"></p><p class="muted">공유 목록에 루티나·첼로가 나타나면 선택하세요. 나타나지 않으면 사진을 저장한 뒤 해당 앱의 사진 첨부 기능을 사용하세요. 다른 앱의 자동 등록은 지원하지 않습니다.</p></section>`;
 document.querySelector('#photo-tasks')?.addEventListener('click',()=>{page='tasks';shell();});document.querySelector('#photo-reports')?.addEventListener('click',()=>{page='reports';shell();});
 document.querySelector('#capture').onchange=run(async e=>{const file=e.target.files?.[0];if(!file)return;const generation=epoch;const marked=await markPhoto(file,{vin:document.querySelector('#photo-vin').value,location:document.querySelector('#photo-location').value,source:'selected'});if(generation!==epoch)return;cleanPhoto();photoFile=marked;photoUrl=URL.createObjectURL(photoFile);const preview=document.querySelector('#photo-preview');preview.src=photoUrl;preview.hidden=false;document.querySelector('#photo-share').disabled=false;});
 document.querySelector('#photo-share').onclick=run(async()=>{try{const action=await sharePhoto(photoFile);document.querySelector('#photo-result').textContent=action==='share'?'휴대폰 공유창으로 전달했습니다. 대상 앱에서 등록 결과를 확인하세요.':'사진 저장을 요청했습니다. 다운로드한 사진을 대상 앱에서 선택하세요.';}catch(e){if(e.name!=='AbortError')throw e;}});
}
let lastAttentionRefresh=0;document.addEventListener('visibilitychange',()=>{if(document.hidden||!data||demo||Date.now()-lastAttentionRefresh<60000)return;lastAttentionRefresh=Date.now();refreshBanner();const generation=epoch;api.rpc('tms_driver_tasks').then(result=>{if(generation===epoch)updateTaskIndicator(result);}).catch(()=>{});});
try{config=await api.init();if(config.enabled&&connection){
 renderConnection(root,connection,home=>{data=home;demo=false;page=entryPage();shell()});
}else if(config.enabled&&api.hasSession()){try{await load();}catch(e){login();alert(e.message);}}else login();}catch(e){root.textContent='연결 설정을 확인하지 못했습니다. '+e.message;}
