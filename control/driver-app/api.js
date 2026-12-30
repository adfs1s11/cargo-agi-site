const KEY='mmtc.driver.session.v1';let config,session,refreshing,generation=0,remember=true;
export const LOGIN_DAYS=14;
const KEEP_MS=LOGIN_DAYS*86400000;
const rememberedUntil=()=>Math.min(Number(session?.remember_until||0),Number(session?.remember_started||Number(session?.remember_until||0)-35*86400000)+KEEP_MS);
export const sessionExpiry=()=>remember?rememberedUntil():0;
export async function init(){config=await(await fetch('./config.json',{cache:'no-store'})).json();if(config.url!=='https://wlrtwatqcspdroraeuni.supabase.co')throw Error('연결 설정 오류');try{remember=!sessionStorage.getItem(KEY);session=JSON.parse(sessionStorage.getItem(KEY)||localStorage.getItem(KEY)||'null');}catch{session=null;}if(remember&&session){if(rememberedUntil()<=Date.now())clear();}return config;}
export const hasSession=()=>!!session?.refresh_token;
// Optional vocabulary traffic must not refresh or invalidate a driver's session.
export function syncVoiceTerms(p){
 if(!config?.enabled||!sessionOwner()||!session.access_token)return;
 return request('/rest/v1/rpc/mm_voice_terms',{p:{...p,app:'driver'}},session.access_token);
}
export function sessionOwner(){try{return JSON.parse(atob(session.access_token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).sub||'';}catch{return '';}}
export async function uploadEquipmentPhoto(path,blob){
 if(!config.enabled||!sessionOwner())throw Error('기사 로그인이 필요합니다.');
 if(!path.startsWith(sessionOwner()+'/')||blob.type!=='image/jpeg'||blob.size>262144)throw Error('첨부 사진을 확인하세요.');
 const response=await fetch(config.url+'/storage/v1/object/equipment-reports/'+path,{method:'POST',credentials:'omit',headers:{apikey:config.publishableKey,Authorization:'Bearer '+await token(),'Content-Type':'image/jpeg','x-upsert':'false'},body:blob,signal:AbortSignal.timeout(45000)});
 const result=await response.json();if(!response.ok&&response.status!==409&&result.statusCode!=='409')throw Error('사진 전송에 실패했습니다. 연결 후 다시 제출하세요.');
}
async function request(path,body,token){const response=await fetch(config.url+path,{method:'POST',credentials:'omit',cache:'no-store',headers:{apikey:config.publishableKey,'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body),signal:AbortSignal.timeout(45000)});const result=await response.json();if(!response.ok){const error=Error(response.status===429?'요청이 많습니다. 잠시 후 다시 시도하세요.':result.error_description||result.message||result.msg||(typeof result.error==='string'?result.error:'')||'요청을 처리하지 못했습니다.');error.status=response.status;throw error;}return result;}
function clear(){session=null;localStorage.removeItem(KEY);sessionStorage.removeItem(KEY);}
function save(next){session={access_token:next.access_token,refresh_token:next.refresh_token,expires_at:Date.now()+next.expires_in*1000,remember_started:remember?(session?.remember_started||(session?.remember_until?session.remember_until-35*86400000:Date.now())):0,remember_until:remember?(session?rememberedUntil():Date.now()+KEEP_MS):0};(remember?localStorage:sessionStorage).setItem(KEY,JSON.stringify(session));}
export async function loginPassword(username,password,persist=true){
 if(!config.enabled)throw Error('기사 서비스 연결 준비 중입니다.');
 const phone=String(username||'').replace(/[ -]/g,'');
 if(!/^010[0-9]{8}$/.test(phone)||!password)throw Error('등록된 휴대폰 번호와 비밀번호를 입력하세요.');
 const started=++generation;clear();remember=persist;
 const {challenge,ticket}=await request('/functions/v1/mobile-login',{scope:'driver',action:'start',phone,password});
 if(started!==generation||!challenge||!ticket)throw Error('로그인을 다시 시작하세요.');
 return {phone,challenge,ticket,started};
}
export async function finishLogin(proof,code){
 const {phone,ticket,challenge,started}=proof;
 if(started!==generation||!/^\d{6}$/.test(code))throw Error('문자 인증번호 6자리를 확인하세요.');
 const next=await request('/functions/v1/mobile-login',{scope:'driver',action:'verify',phone,ticket,challenge,code});
 return acceptLogin(next,started);
}
export async function connectPhone(phone,password){
 if(!config.enabled)throw Error('기사 서비스 연결 준비 중입니다.');
 return request('/functions/v1/mobile-login',{scope:'driver',action:'pair-start',phone,password});
}
export async function confirmPhone(pair,phone,code,persist){
 if(!config.enabled)throw Error('기사 서비스 연결 준비 중입니다.');
 const started=++generation;
 const next=await request('/functions/v1/mobile-login',{scope:'driver',action:'pair-verify',pair,phone,code});
 if(started!==generation||!next.access_token||!next.refresh_token)throw Error('로그인이 취소됐습니다.');
 clear();remember=persist;
 return acceptLogin(next,started);
}
async function acceptLogin(next,started){
 if(!next.access_token||!next.refresh_token||started!==generation)throw Error('로그인이 취소됐습니다.');
 // Verify the server-side driver binding before persisting a login.
 try{const home=await request('/rest/v1/rpc/tms_driver_home',{},next.access_token);if(started!==generation)throw Error('로그인이 취소됐습니다.');save(next);return home;}catch(error){try{await request('/auth/v1/logout?scope=local',{},next.access_token);}catch{}throw error;}
}
async function token(){
 if(!session)throw Error('기사 로그인이 필요합니다.');if(remember&&rememberedUntil()<=Date.now()){clear();throw Error('로그인 유지 기간이 끝났습니다. 다시 로그인하세요.');}if(session.expires_at>Date.now()+60000)return session.access_token;
 if(!refreshing){const started=generation;const renew=async()=>{if(started!==generation||!session)throw Error('로그아웃되었습니다.');if(remember){const current=JSON.parse(localStorage.getItem(KEY)||'null');if(!current){clear();throw Error('로그아웃되었습니다.');}session=current;if(session.expires_at>Date.now()+60000)return;}
 try{const next=await request('/auth/v1/token?grant_type=refresh_token',{refresh_token:session.refresh_token});if(started===generation)save(next);}catch(e){if(started===generation&&(e.status===400||e.status===401))clear();throw e;}};
 const locks=typeof navigator!=='undefined'?navigator.locks:null;refreshing=(locks?locks.request('mmtc-driver-session-refresh',renew):renew()).finally(()=>{refreshing=null;});}
 await refreshing;if(!session)throw Error('로그아웃되었습니다.');return session.access_token;
}
export async function rpc(name,args={}){if(!config.enabled)throw Error('기사 서비스 연결 준비 중입니다.');const started=generation;try{const accessToken=await token();if(started!==generation)throw Error('로그인이 변경됐습니다. 다시 조회하세요.');return await request('/rest/v1/rpc/'+name,args,accessToken);}catch(e){if(started===generation&&(e.status===401||e.status===403)){clear();}throw e;}}
export async function gateDeparture(body){
 return request('/functions/v1/zeekr-gate',body,await token());
}
export async function recognizeRegistration(body){
 if(!sessionOwner())throw Error('기사 로그인이 필요합니다.');
 return request('/functions/v1/driver-registration-ocr',body,await token());
}
export async function logout(){generation++;const old=session;clear();if(old)try{await request('/auth/v1/logout?scope=local',{},old.access_token);}catch{} }

if(typeof window!=='undefined')window.addEventListener('storage',event=>{if(event.key!==KEY||!remember)return;generation++;try{session=event.newValue?JSON.parse(event.newValue):null;}catch{session=null;}});
export async function uploadTaskPhoto(path,blob){if(!sessionOwner()||!path.startsWith(sessionOwner()+'/')||blob.type!=='image/jpeg'||blob.size>262144)throw Error('사진을 확인하세요.');const response=await fetch(config.url+'/storage/v1/object/driver-task-photos/'+path,{method:'POST',credentials:'omit',headers:{apikey:config.publishableKey,Authorization:'Bearer '+await token(),'Content-Type':'image/jpeg','x-upsert':'false'},body:blob,signal:AbortSignal.timeout(45000)});const result=await response.json();if(!response.ok&&response.status!==409&&result.statusCode!=='409')throw Error('사진 전송 실패 · 다시 제출하면 이어서 전송합니다.');}
export async function uploadCredential(path,blob){
 if(!sessionOwner()||!/^[a-f0-9-]{36}\.jpg$/.test(path)||blob.type!=='image/jpeg'||blob.size>1000000)throw Error('서류 경로와 사진을 확인하세요.');
 const res=await fetch(config.url+'/storage/v1/object/driver-credentials/'+path,{method:'POST',credentials:'omit',cache:'no-store',headers:{apikey:config.publishableKey,Authorization:'Bearer '+await token(),'Content-Type':'image/jpeg','x-upsert':'false'},body:blob,signal:AbortSignal.timeout(45000)});
 if(!res.ok){const error=await res.json().catch(()=>({}));if(res.status!==409&&String(error.statusCode)!=='409'&&error.error!=='Duplicate')throw Error('서류 사진 전송 실패 · 같은 화면에서 다시 시도하세요.');}
}

export async function myReview(month){
 const start=generation;const result=await request('/functions/v1/driver-month-review',{month},await token());
 if(start!==generation)throw Error('로그인이 변경됐습니다.');return result;
}

export const requestFirstUse=body=>request('/functions/v1/driver-first-use',body);
