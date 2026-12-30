import {purgeWorkspaceCache} from './db.js';
import {deviceId,canRemember,withDeviceLock,readDevice,writeDevice,activateDevice,forgetDevice,onDeviceChange,reserveWorkspaceSlot,releaseWorkspaceSlot} from './staff-device.js';
import {knownRole,setStaffMenuProfile,canOpenPage} from './workspace-access.js';
import {requestPasswordRecovery} from './password-recovery.js';
import {loginIdentity} from './test-account-identity.js';
const PROJECT='https://wlrtwatqcspdroraeuni.supabase.co',KEY='mmtc.supabase.operating.v1';
let config=null,session=null,profile=null,refreshing=null,generation=0;
export const supabaseMode=()=>config!==null;
export const resetWorkspacePassword=email=>requestPasswordRecovery(email,config);
export const workspaceProfile=()=>profile;
export const workspaceSession=()=>session;
export const supabaseAuthenticated=()=>!!(session?.access_token&&profile&&session.expiresAt>Date.now());
const DAY=86400000;
const dayExpired=()=>session&&(!Number.isSafeInteger(session.deadline)||Date.now()>=session.deadline||session.deadline>Date.now()+(session.personal===true?30:1)*DAY+120000);
for(const event of ['pageshow','focus','visibilitychange'])window.addEventListener(event,()=>{void checkDeadline();});
let deadlineTimer, warningTimer, warnedDevice;
function armDeviceDeadline(){
 clearTimeout(deadlineTimer);
 clearTimeout(warningTimer);
 if(!session?.deadline)return;
 const id=session.user.id, remaining=session.deadline-Date.now();
 if(remaining>0&&remaining<=2*DAY&&warnedDevice!==id)warningTimer=setTimeout(()=>{
   if(session?.user?.id!==id)return;
   warnedDevice=id;
   window.dispatchEvent(new Event('workspace-device-expiring'));
 },Math.max(0,remaining-10*60*1000));
 deadlineTimer=setTimeout(()=>{
   if(dayExpired())void checkDeadline();else armDeviceDeadline();
 },Math.min(DAY,Math.max(0,remaining)));
}
function persist(){armDeviceDeadline();sessionStorage.setItem(KEY,JSON.stringify(session));}
export const deviceLoginEnabled=()=>!!session?.device&&deviceId()===session.device;
export {canRemember};
export async function rememberThisBrowser(){
 if(!canRemember()||!session||!profile)throw Error('로그인 후 이 브라우저에서 다시 시도하세요.');
 await ensureToken();
 await withDeviceLock(async()=>{
   const epoch=generation,current=session;
   if(!current||!profile)throw Error('다시 로그인하세요.');
   const old=deviceId();
   if(old&&old!==current.device)throw Error('이 브라우저에 저장된 다른 로그인부터 해제하세요.');
   if(current.device&&old===current.device)return;
   const id=crypto.randomUUID();
   const deviceExpiresAt=await writeDevice(id,current);
   if(epoch!==generation||session!==current){forgetDevice(id);throw Error('로그인이 변경됐습니다. 다시 확인하세요.');}
   const nonce=await reserveWorkspaceSlot(current.nonce);
   if(epoch!==generation||session!==current){releaseWorkspaceSlot();forgetDevice(id);throw Error('로그인이 변경되었습니다.');}
   activateDevice(id);session.device=id;session.deviceExpiresAt=deviceExpiresAt;session.deviceWorkspace=current.nonce;session.nonce=nonce;persist();
 });
}
export const personalBrowserEnabled=()=>deviceLoginEnabled()&&session.personal===true;
const personalNotice='mmtc.staff.device.touch.v1';
let personalPending=false,nextAttempt=0;
function applyPersonal(until,at){
 session.personal=true;session.personalUsedAt=at;
 session.deadline=until;session.deviceExpiresAt=until;
 warnedDevice=null;persist();
 window.dispatchEvent(new Event('workspace-personal-changed'));
}
async function checkSavedDeadline(){
 const current=session,id=current?.device;
 if(!id||deviceId()!==id)return;
 await withDeviceLock(async()=>{
   const saved=await readDevice(id);
   if(session===current&&saved?.personal&&saved.userId===current.user.id&&
      (!current.personal||saved.expiresAt>current.deadline))applyPersonal(saved.expiresAt,saved.usedAt);
 });
}
async function checkDeadline(){
 if(!dayExpired())return;
 const epoch=generation;
 if(session.device)await checkSavedDeadline().catch(()=>{});
 if(epoch===generation&&dayExpired())await expireSession();
}
window.addEventListener('storage',e=>{
 if(e.key===personalNotice&&session?.device)void checkSavedDeadline().catch(()=>{});
});
async function personalUpdate(mode){
 const epoch=generation,actor=profile?.id,id=session?.device;
 if(!actor||profile.role!=='admin'||!id||deviceId()!==id)throw Error('관리자 로그인과 브라우저 설정을 확인하세요.');
 // Do not take the device lock until after the RPC. Token refresh uses the same lock.
 const reply=await workspaceRpc('mm_personal_browser',{p_mode:mode,p_device:id},{timeoutMs:15000});
 if(epoch!==generation||session?.device!==id||profile?.id!==actor)return;
 if(reply?.busy)throw Error('다른 브라우저에 30일 유지가 설정되어 있습니다. 등록된 브라우저에서 먼저 로그아웃하세요.');
 if(reply?.expired){await expireSession();throw Error('개인 PC 인증이 만료되었습니다. 다시 로그인하세요.');}
 const until=reply?.until,at=reply?.at;
 if(!Number.isSafeInteger(until)||!Number.isSafeInteger(at)||until<=Date.now()||
    until<=at||until-at>30*DAY||at>Date.now()+120000)throw Error('개인 PC 인증 시각을 확인할 수 없습니다.');
 await withDeviceLock(async()=>{
   const saved=await readDevice(id);
   if(epoch!==generation||session?.device!==id||deviceId()!==id||saved?.userId!==actor||!saved.refresh)
     throw Error('로그인이 변경되었습니다. 다시 확인하세요.');
   if(saved.personal&&saved.expiresAt>=until){applyPersonal(saved.expiresAt,saved.usedAt);return;}
   const updated={...session,personal:true,personalUsedAt:at,refresh_token:saved.refresh,deadline:until};
   await writeDevice(id,updated);
   if(epoch!==generation||session?.device!==id||deviceId()!==id){await forgetDevice(id);return;}
   applyPersonal(until,at);
   try{localStorage.setItem(personalNotice,String(at));}catch{}
 });
}
export async function enablePersonalBrowser(){
 if(profile?.role!=='admin'||!canRemember())throw Error('본인 관리자 계정과 전용 브라우저에서만 사용할 수 있습니다.');
 if(!deviceLoginEnabled())await rememberThisBrowser();
 await personalUpdate('register');
 if(!personalBrowserEnabled())throw Error('개인 PC 등록을 확인할 수 없습니다.');
}
function personalActivity(event){
 if(!event.isTrusted||document.visibilityState!=='visible'||!session?.personal||
    profile?.role!=='admin'||personalPending||Date.now()<nextAttempt)return;
 // No keepalive on focus, automatic polling, timers, or scripted scrolling.
 if(dayExpired()){void checkDeadline();return;}
 if(Date.now()-(session.personalUsedAt||0)<5*60000)return;
 personalPending=true;
 void personalUpdate('touch').catch(()=>{
   nextAttempt=Date.now()+30000;
   if(session?.personal)window.dispatchEvent(new Event('workspace-personal-delayed'));
 }).finally(()=>{personalPending=false;});
}
for(const name of ['pointerdown','keydown','wheel','touchstart'])
 window.addEventListener(name,personalActivity,{capture:true,passive:true});
let cleaning = Promise.resolve();
// Old remembered devices had no issuance date. Require a password and retain
// only the workspace identifier so that pending edits can be recovered by its owner.
const legacyWorkspace='mmtc.staff.reauth.workspace';
function rememberRecoverySlot(userId,nonce){
 if(typeof userId==='string'&&typeof nonce==='string'&&/^[a-f0-9-]{36}(?:-\d+)?$/i.test(nonce)){
   sessionStorage.setItem(legacyWorkspace,JSON.stringify({userId,nonce}));
 }
}
function recoverySlot(userId){
 try{
   const saved=JSON.parse(sessionStorage.getItem(legacyWorkspace));
   return saved?.userId===userId?saved.nonce:null;
 }catch{return null;}
}
async function purgeSessionDatabases(current,allSlots=false){
 if(!current?.user?.id||!current.nonce||!indexedDB.databases)return;
 const names=await indexedDB.databases();
 await Promise.all(names.filter(({name})=>{
   if(!name?.startsWith('mmtc-supabase-'))return false;
   try{
     const parts=decodeURIComponent(name.slice('mmtc-supabase-'.length)).split('|');
     const slot=parts.at(-1);
     const ownedSlot=slot===current.nonce||(allSlots&&slot.startsWith(current.nonce+'-')&&/^\d+$/.test(slot.slice(current.nonce.length+1)));
     return parts[0]===current.user.id&&ownedSlot;
   }catch{return false;}
 }).map(({name})=>purgeWorkspaceCache(name)));
}
export function clearSupabaseSession(){
 const current=session;
 const owner=profile?.id||current?.user?.id;
 if(owner){try{localStorage.removeItem('mmtc.sheet.connection.v1:'+owner);}catch{/* Storage can be blocked in private browsing. */}}
 const marker=sessionStorage.getItem('mmtc.supabase.cache');
 clearTimeout(deadlineTimer);clearTimeout(warningTimer);warnedDevice=null;nextAttempt=0;
 generation++;session=null;profile=null;setStaffMenuProfile(null);refreshing=null;
 for(const key of Object.keys(sessionStorage)){
   if(key===KEY||key==='mmtc.login.notice'||key==='mmtc.shared.session.v1'||key==='mmtc.admin.session.v1'||key.startsWith('mmtc.supabase.action.')||key.startsWith('mmtc.sheet.connection.v1:'))sessionStorage.removeItem(key);
 }
 if(!current&&!marker)return cleaning;
 const removal=Promise.all([purgeWorkspaceCache(marker||undefined),purgeSessionDatabases(current)]);
 const forgotten=forgetDevice(current?.device);
 cleaning=Promise.all([removal,forgotten]).then(()=>{}).finally(releaseWorkspaceSlot);
 return cleaning;
}
async function expireSession(){
 const notify=!!profile;
 if(notify){document.body?.classList.add('auth-pending');document.getElementById('modal-root')?.replaceChildren();}
 try{await clearSupabaseSession();} finally{
   if(notify)window.dispatchEvent(new Event('workspace-auth-expired'));
 }
}
onDeviceChange(()=>{
 if(session?.device&&!deviceLoginEnabled())expireSession();
});
function rejectedCredential(error){
 return error.status===401||['refresh_token_not_found','refresh_token_already_used','invalid_grant','session_not_found','user_banned'].includes(error.code);
}
async function fetchJson(path,body,{auth=true,method='POST',timeoutMs=60000,signal}={}){
 if(!config)throw Error('Supabase 연결 설정이 없습니다.');
 const epoch=generation;
 if(auth)await ensureToken();
 if(epoch!==generation)throw Error('로그인 계정이 변경되었습니다.');
 const credential=auth?session.access_token:null;
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs);
 try{
  const r=await fetch(PROJECT+path,{method,credentials:'omit',cache:'no-store',headers:{apikey:config.publishableKey,'Content-Type':'application/json',...(auth?{Authorization:'Bearer '+credential}:{})},...(method==='GET'?{}:{body:JSON.stringify(body||{})}),signal:signal?AbortSignal.any([signal,controller.signal]):controller.signal});
  const result=r.status===204?{}:r.ok?await r.json():await r.json().catch(()=>({}));
  if(epoch!==generation)throw Error('로그인 계정이 변경되었습니다.');
  if(!r.ok){const e=Error(r.status===401?'로그인이 만료되었습니다. 다시 로그인하세요.':r.status===403?'이 계정에 허용된 업무가 아닙니다.':r.status>=500&&!result.code?'자료 서버가 혼잡합니다. 잠시 후 다시 시도하세요.':result.error||result.message||result.msg||'서버 요청에 실패했습니다.');e.code=result.code||result.error_code||result.error;e.status=r.status;
    if(r.status===400&&path.startsWith('/rest/v1/')){
      const code=/^(?:PGRST[0-9]{3}|[A-Z0-9]{5})$/.test(e.code)?e.code:'unknown';
      e.retryable=['57014','40001','40P01','55P03','PGRST003'].includes(code);
      console.warn('자료 요청 오류',{path,status:r.status,code,retryable:e.retryable});
    }
    if(auth&&session?.access_token===credential){
    if(r.status===401 && ['/functions/v1/transport-efficiency-month','/functions/v1/dispatch-sheet-read'].includes(path)){
      await loadProfile();throw Object.assign(Error(path.endsWith('dispatch-sheet-read')?'시트 조회 연결 확인 필요':'월별 집계 연결 확인 필요'),{code:'report_gateway_unavailable',status:503});
    }
    if(r.status===401)await expireSession();
    else if((r.status===403||e.code==='42501')&&profile){
      const checkingProfile=['/rest/v1/rpc/tms_workspace_profile','/rest/v1/rpc/exec_dashboard_profile'].includes(path);
      if(checkingProfile){await expireSession();e.message='로그인이 만료되었습니다. 다시 로그인하세요.';}
      else {
        const previous=profile;
        try{
          const verified=await loadProfile();
          if(epoch===generation&&(verified.role!==previous.role||verified.accessRevision!==previous.accessRevision)){await expireSession();e.message='로그인이 만료되었습니다. 다시 로그인하세요.';}
        }catch(checkError){
          if(checkError.status===403||checkError.code==='42501'){if(epoch===generation)await expireSession();e.message='로그인이 만료되었습니다. 다시 로그인하세요.';}
        }
      }
    }
  }throw e;}
  return result;
 }catch(e){
  if(e.name==='AbortError')throw Object.assign(Error('자료 서버 응답 시간 초과 · 다시 시도하세요.'),{code:'read_timeout'});
  if(e instanceof TypeError)throw Error('로그인 또는 자료 서버에 연결하지 못했습니다. 연결 상태를 확인한 뒤 다시 시도하세요.');
  throw e;
 }finally{clearTimeout(timer);}
}
async function ensureToken(){
 if(!session)throw Error('개인 이메일로 로그인하세요.');
 if(dayExpired()){await checkDeadline();if(!session||dayExpired())throw Error('로그인 기간이 끝났습니다. 다시 로그인하세요.');}
 if(session.device&&(!deviceLoginEnabled()||!(session.deviceExpiresAt>Date.now()))){await expireSession();throw Error('이 브라우저의 로그인 유지가 해제되었습니다.');}
 if(session.expiresAt>Date.now()+60000)return;
 if(!refreshing){
   const current=session,epoch=generation;
   const renew=async()=>{
     const id=current.device;
     const saved=id?await readDevice(id):null;
     if(epoch!==generation)throw Error('로그인 계정이 변경되었습니다.');
     if(id&&(!saved||saved.userId!==current.user?.id))throw Object.assign(Error('다시 로그인하세요.'),{code:'session_not_found'});
     const next=await fetchJson('/auth/v1/token?grant_type=refresh_token',{refresh_token:saved?.refresh||current.refresh_token},{auth:false,timeoutMs:15000});
     if(epoch!==generation||(id&&deviceId()!==id))throw Error('로그인 계정이 변경되었습니다.');
     if(!next.access_token||!next.refresh_token||!(next.expires_in>0)||next.user?.id!==current.user?.id)throw Error('로그인 갱신 응답을 확인할 수 없습니다.');
     const renewed={...next,deadline:saved?.expiresAt??current.deadline,expiresAt:Date.now()+next.expires_in*1000,nonce:current.nonce,...(id?{device:id,deviceWorkspace:saved.first,personal:saved.personal===true,personalUsedAt:saved.usedAt,deviceExpiresAt:saved.expiresAt}:{})};
     if(id)await writeDevice(id,renewed,saved.issuedAt);
     if(epoch!==generation||(id&&deviceId()!==id)){if(id)forgetDevice(id);throw Error('로그인이 변경되었습니다.');}
     session=renewed;persist();
   };
   refreshing=(current.device?withDeviceLock(renew):renew())
    .catch(error=>{if(epoch===generation&&rejectedCredential(error))expireSession();throw error;})
    .finally(()=>{if(epoch===generation)refreshing=null;});
 }
 await refreshing;
}
export const readFinanceSheet=part=>fetchJson('/functions/v1/finance-sheet-26',{part},{timeoutMs:55000});
export const workspaceRpc=(name,args={}, {timeoutMs=60000,signal}={})=>fetchJson('/rest/v1/rpc/'+name,args,{timeoutMs,signal});
async function loadProfile(){
 await ensureToken();
 const options={timeoutMs:15000};
 let p=null;
 if(/^exec_[a-z0-9_]+@mm-staff\.invalid$/i.test(session.user?.email||'')){
   try{p=await workspaceRpc('exec_dashboard_profile',{},options);}
   catch(error){if(error.code!=='PGRST202')throw error;}
 }
 if(!p?.id)p=await workspaceRpc('tms_workspace_profile',{},options);
 if(!p?.id||!knownRole(p.role)||!p.accessRevision)throw Object.assign(Error('활성 직원 권한을 확인할 수 없습니다. 관리자에게 문의하세요.'),{code:'42501'});
 setStaffMenuProfile(p);
 profile=p;
 return p;
}
export async function initSupabaseSession(settings){
 if(settings.provider!=='supabase'){config=null;return false;}
 if(settings.supabase?.url!==PROJECT||typeof settings.supabase.publishableKey!=='string')throw Error('운영 DB 연결 설정 오류');
 config=settings.supabase;
 try{session=JSON.parse(sessionStorage.getItem(KEY)||'null');}catch{session=null;}
 if(session&&!session.deadline){
   session.deadline=session.device?Math.min(session.deviceExpiresAt,session.deviceExpiresAt-13*DAY):Number(session.expiresAt);
 }
 if(session?.device&&(!Number.isFinite(session.deviceExpiresAt)||session.deviceExpiresAt!==session.deadline)){
   rememberRecoverySlot(session.user?.id,session.nonce);
   const oldDevice=session.device;
   session=null;profile=null;setStaffMenuProfile(null);generation++;
   sessionStorage.removeItem(KEY);
   sessionStorage.removeItem('mmtc.supabase.cache');
   await forgetDevice(oldDevice);
   return true;
 }
 if(session?.device&&session.device!==deviceId()){await clearSupabaseSession();return true;}
 if(!session&&sessionStorage.getItem('mmtc.supabase.cache'))await clearSupabaseSession();
 if(!session&&canRemember()){
   const id=deviceId();
   if(id){
     const saved=await readDevice(id,old=>{
       if(!Number.isFinite(old.issuedAt))return rememberRecoverySlot(old.userId,old.first);
       return purgeSessionDatabases({user:{id:old.userId},nonce:old.first},true);
     });
     if(!saved?.userId||!saved.refresh){await forgetDevice(id);await clearSupabaseSession();return true;}
     session={user:{id:saved.userId},nonce:saved.first,deviceWorkspace:saved.first,device:id,personal:saved.personal===true,personalUsedAt:saved.usedAt,deviceExpiresAt:saved.expiresAt,deadline:saved.expiresAt,expiresAt:0};
   }
 }
 if(session){
   if(session.nonce&&navigator.locks){
     const preferred=session.nonce;
     session.nonce=await reserveWorkspaceSlot(session.deviceWorkspace||preferred,preferred);
     if(session.nonce!==preferred)sessionStorage.removeItem('mmtc.supabase.cache');
     persist();
   }
   if((!session.device&&(!session.refresh_token||!session.access_token))||!session.nonce){await clearSupabaseSession();return true;}
   try{if(session.device)await checkSavedDeadline();await loadProfile();armDeviceDeadline();}catch(e){
     profile=null;
     if(rejectedCredential(e)||e.status===403||e.code==='42501'){await clearSupabaseSession();sessionStorage.setItem('mmtc.login.notice',e.status===403||e.code==='42501'?'denied':'expired');}
     else throw e;
   }
 }
 return true;
}
export async function staffPhoneLogin(data){
 const epoch=generation;
 const response=await fetchJson('/functions/v1/staff-day',data,{auth:false,timeoutMs:35000});
 if(data.action==='start'||data.action==='check'){
  if(epoch!==generation||!response?.challenge||!response.ticket)throw Error('인증 요청을 다시 시작하세요.');
  return response;
 }
 if(!response.access_token||!response.refresh_token||!response.deadline||!response.user?.id)throw Error('인증 응답을 확인하세요.');
 if(epoch!==generation)throw Error('로그인 화면이 변경되었습니다.');
 await clearSupabaseSession();
 return finishStaffLogin(response,generation);
}
export async function supabaseLogin(email,password){
 await clearSupabaseSession();
 const epoch=generation;let next;
 try{next=await fetchJson('/auth/v1/token?grant_type=password',{email:loginIdentity(email),password},{auth:false,timeoutMs:15000});}
 catch(e){
  if(e.status===429)throw Error('로그인 요청이 많습니다. 잠시 후 다시 시도하세요.');
  if(e.code==='invalid_credentials')throw Error('이메일·직원 아이디 또는 비밀번호가 일치하지 않습니다. 아이디 계정은 발급한 관리자에게 문의하세요.');
  if(e.code==='email_not_confirmed')throw Error('초대 메일에서 계정 확인과 비밀번호 설정을 먼저 완료해 주세요.');
  throw e;
 }
 return finishStaffLogin(next,epoch);
}
async function finishStaffLogin(next,epoch){
 if(generation!==epoch)throw Error('다른 로그인 요청이 진행되었습니다.');
 const previousSlot=recoverySlot(next.user?.id);
 session={...next,deadline:Math.min(next.deadline||Infinity,Date.now()+DAY),expiresAt:Date.now()+next.expires_in*1000,nonce:crypto.randomUUID()};
 try{
   await loadProfile();
   // cacheScope also checks the current role and permission revision.
   session.nonce=previousSlot||session.nonce;
   if(navigator.locks)session.nonce=await reserveWorkspaceSlot(session.nonce);
   persist();
   if(previousSlot===session.nonce)sessionStorage.removeItem(legacyWorkspace);
   return true;
 }catch(e){if(epoch===generation)await clearSupabaseSession();throw e;}
}
export async function supabaseLogout(){
 if(session?.personal&&session.device){
   try{await workspaceRpc('mm_personal_browser',{p_mode:'release',p_device:session.device},{timeoutMs:5000});}catch{}
 }
 const token=session?.access_token;
 if(token&&config){
   // Allow sign-out to reach the server after navigation, even on a slow connection.
   void fetch(PROJECT+'/auth/v1/logout?scope=local',{
     method:'POST',credentials:'omit',cache:'no-store',keepalive:true,
     headers:{apikey:config.publishableKey,Authorization:'Bearer '+token},
   }).catch(()=>{});
 }
 await clearSupabaseSession();
}
export async function workspaceAction(action,payload={}){
 if(action==='auth.check'){
   const previous=profile;
   try{const next=await loadProfile();
     if(previous&&(next.role!==previous.role||next.accessRevision!==previous.accessRevision)){
       await expireSession();throw Error('업무 권한이 변경되었습니다. 다시 로그인하세요.');
     }
     return next;
   }catch(error){if(profile&&(error.status===403||error.code==='42501'))await expireSession();throw error;}
 }
 if(action==='auth.logout')return supabaseLogout();
 if(action==='auth.change')throw Error('개인 비밀번호는 이메일 재설정 메뉴에서 변경하세요.');
 const sort=v=>Array.isArray(v)?v.map(sort):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,sort(v[k])])):v;
 const fingerprint=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(sort({actor:profile?.id,action,payload}))))),v=>v.toString(16).padStart(2,'0')).join('');
 const pendingKey='mmtc.supabase.action.'+fingerprint;
 const mutationId=sessionStorage.getItem(pendingKey)||crypto.randomUUID();sessionStorage.setItem(pendingKey,mutationId);
 const result=await fetchJson('/functions/v1/workspace-actions',{action,payload,mutationId});
 if(!result.ok)throw Error(result.error||'업무 처리 실패');sessionStorage.removeItem(pendingKey);return result.data;
}
export async function workspaceWrite(command){const result=await fetchJson('/functions/v1/workspace-write',command);if(!result.ok)throw Error(result.error||'운영 원장 저장 실패');return result.data;}
export async function issueDriverAccount(input){const result=await fetchJson('/functions/v1/staff-driver-account',input);if(!result.ok)throw Error(result.error||'기사 계정 발급 실패');return result;}
export function staffAccountAction(action,body){
 if(!['staff-invite','staff-issue-account','staff-test-account','staff-day','staff-reset-send','staff-first-login','own-portals'].includes(action))throw Error('지원하지 않는 계정 작업입니다.');
 return fetchJson('/functions/v1/'+action,body);
}
export const issuePartnerAccount=input=>fetchJson('/functions/v1/partner-account-issue',input);
export const readLotteBoard=month=>fetchJson('/functions/v1/lotte-board-read',{month},{timeoutMs:28000});
export const readDeliverySchedule=(day,brand,signal)=>fetchJson('/functions/v1/delivery-schedule',{day,brand},{timeoutMs:45000,signal});
export const readDispatchSheet=async(config,action,payload)=>!supabaseMode()?(await import('./sheet-import.js')).sourceCall(config,action,payload):fetchJson('/functions/v1/dispatch-sheet-read',config.server?{connection:'server',action,payload}:{url:config.url,token:config.token,action,payload},{timeoutMs:50000});
export async function transportEfficiencyMonth(month,revision,base,window){return fetchJson('/functions/v1/transport-efficiency-month',{month,revision,base,window},{timeoutMs:65000});}
export async function registrationOcr(input){const result=await fetchJson('/functions/v1/vehicle-registration-ocr',input,{timeoutMs:45000});if(!result.ok)throw Error(result.error||'등록증 인식 실패');return result;}
export async function workspaceEquipmentPhoto(path){
 if(!/^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[12]\.jpg$/.test(path))throw Error('첨부 사진 경로 오류');
 const result=await fetchJson('/storage/v1/object/sign/equipment-reports/'+path,{expiresIn:120});
 if(typeof result.signedURL!=='string'||!result.signedURL.startsWith('/object/sign/equipment-reports/'))throw Error('첨부 사진 응답 오류');
 return PROJECT+'/storage/v1'+result.signedURL;
}

export async function workspaceTaskPhoto(path){
 if(!/^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[12]\.jpg$/.test(path))throw Error('첨부 사진 경로 오류');
 const result=await fetchJson('/storage/v1/object/sign/driver-task-photos/'+path,{expiresIn:120});
 if(typeof result.signedURL!=='string'||!result.signedURL.startsWith('/object/sign/driver-task-photos/'))throw Error('첨부 사진 응답 오류');
 return PROJECT+'/storage/v1'+result.signedURL;
}

const evidencePath=/^[0-9a-f-]{36}\/(incident|front|rear|evidence)\/([a-f0-9]{64})\.jpg$/;
async function evidenceRequest(path,blob) {
 if(!evidencePath.test(path)||!(['admin','safety'].includes(profile?.role)||(profile?.role==='dispatch'&&(path.split('/')[1]==='incident'?profile.stores?.includes('incidents'):canOpenPage('dispatch','vehicle-safety')))))throw Error('사진 조회·등록 권한을 확인하세요.');
 const epoch=generation;
 await ensureToken();
 if(epoch!==generation)throw Error('로그인이 변경됐습니다.');
 const options={method:blob?'POST':'GET',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(60000),
   headers:{apikey:config.publishableKey,Authorization:'Bearer '+session.access_token}};
 if(blob){options.body=blob;options.headers['Content-Type']='image/jpeg';options.headers['x-upsert']='false';}
 const response=await fetch(PROJECT+'/storage/v1/object/'+(blob?'':'authenticated/')+'staff-evidence/'+path,options);
 if(epoch!==generation)throw Error('로그인이 변경됐습니다.');
 return response;
}
async function evidenceHash(blob) {
 const digest=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
 return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
}
export async function readEvidenceFile(path) {
 const response=await evidenceRequest(path);
 if(!response.ok)throw Error('비공개 사진을 열지 못했습니다. 연결과 권한을 확인한 뒤 다시 조회하세요.');
 const blob=await response.blob();
 if(await evidenceHash(blob)!==evidencePath.exec(path)[2])throw Error('저장된 사진의 내용이 일치하지 않습니다.');
 return blob;
}
export async function uploadEvidenceFile(role,blob) {
 if(!['incident','front','rear','evidence'].includes(role)||blob?.type!=='image/jpeg'||!blob.size||blob.size>420000)throw Error('첨부 사진 형식과 용량을 확인하세요.');
 const actor=session?.user?.id;
 const path=actor+'/'+role+'/'+await evidenceHash(blob)+'.jpg';
 if(!actor||actor!==session?.user?.id)throw Error('다시 로그인하세요.');
 const response=await evidenceRequest(path,blob);
 if(!response.ok){
   const body=await response.json().catch(()=>({}));
   if(response.status!==409 && body.error!=='Duplicate' && body.code!=='ResourceAlreadyExists')throw Error('사진을 올리지 못했습니다. 연결과 권한을 확인한 뒤 다시 저장하세요.');
 }
 // Verify even on a duplicate or retried upload before linking it to a record.
 await readEvidenceFile(path);
 return 'ev1:'+path;
}
const trainingPath=p=>/^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(pdf|jpg|png|webp)$/.test(p);
export async function uploadTrainingFile(courseId,fileId,blob,ext){
 if(!canOpenPage(profile?.role,'safety-training')||![courseId,fileId].every(v=>/^[0-9a-f-]{36}$/.test(v))||!['pdf','jpg','png','webp'].includes(ext)||blob.size>16777216)throw Error('교육 첨부자료와 등록 권한을 확인하세요.');await ensureToken();const path=session.user.id+'/'+courseId+'/'+fileId+'.'+ext;
 const r=await fetch(PROJECT+'/storage/v1/object/safety-training/'+path,{method:'POST',credentials:'omit',headers:{apikey:config.publishableKey,Authorization:'Bearer '+session.access_token,'Content-Type':blob.type,'x-upsert':'false'},body:blob,signal:AbortSignal.timeout(90000)});if(!r.ok&&r.status!==409){const e=await r.json().catch(()=>({}));throw Error(e.message||'교육 첨부 전송 실패 · 다시 저장하면 이어서 진행합니다.');}return path;
}
export async function trainingFileUrl(path){if(!canOpenPage(profile?.role,'safety-training')||!trainingPath(path))throw Error('교육 파일 권한·경로를 확인하세요.');const result=await fetchJson('/storage/v1/object/sign/safety-training/'+path,{expiresIn:120});if(typeof result.signedURL!=='string'||!result.signedURL.startsWith('/object/sign/safety-training/'))throw Error('교육 파일 응답 오류');return PROJECT+'/storage/v1'+result.signedURL;}

export async function staffHancom(input){return fetchJson('/functions/v1/driver-registration-ocr',{...input,scope:'staff',provider:'hancom'},{timeoutMs:45000});}
export async function credentialPhotoUrl(path){
 if(!['admin','safety'].includes(profile?.role)||!/^[a-f0-9-]{36}\.jpg$/.test(path))throw Error('서류 열람 권한을 확인하세요.');
 const result=await fetchJson('/storage/v1/object/sign/driver-credentials/'+path,{expiresIn:90});
 if(!result.signedURL?.startsWith('/object/sign/driver-credentials/'))throw Error('서류 URL 발급 실패');
 return PROJECT+'/storage/v1'+result.signedURL;
}

export const syncKgmMap=()=>fetchJson('/functions/v1/kgm-address-read',{},{timeoutMs:24000});

// Originals stay in private Storage. Only the current administrator can move file bytes.
export async function fleetDocumentFile(path,blob){
 const epoch=generation;
 if(profile?.role!=='admin'||!/^[a-f0-9-]{36}\.(pdf|jpg|png)$/.test(path))throw Error('서류 권한과 저장 경로를 확인하세요.');
 await ensureToken();
 const check=()=>{if(epoch!==generation||profile?.role!=='admin')throw Error('관리자 로그인을 다시 확인하세요.');};
 check();
 const url=PROJECT+'/storage/v1/object/'+(blob?'':'authenticated/')+'mm-fleet-docs/'+path;
 const headers={apikey:config.publishableKey,Authorization:'Bearer '+session.access_token};
 if(blob)Object.assign(headers,{'Content-Type':blob.type,'x-upsert':'false','cache-control':'no-store'});
 const result=await fetch(url,{method:blob?'POST':'GET',body:blob,headers,credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(90000)});
 if(!result.ok)throw Error('원본 '+(blob?'전송':'조회')+' 실패 ('+result.status+'). 권한과 연결을 확인한 뒤 다시 시도하세요.');
 const file=blob?null:await result.blob();
 check();return file;
}
