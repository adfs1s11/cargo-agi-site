const marker='mmtc.staff.device.v1';
export const deviceId=()=>localStorage.getItem(marker);
export const canRemember=()=>!!(globalThis.isSecureContext&&navigator.locks&&crypto.subtle&&globalThis.indexedDB);
export const withDeviceLock=fn=>navigator.locks.request(marker,fn);
const maxDeviceAge = 24 * 60 * 60 * 1000;
const personalAge=30*maxDeviceAge;
const lifetime=personal=>personal===true?personalAge:maxDeviceAge;
let connection;
function open(){
  if(!connection)connection=new Promise((resolve,reject)=>{
    const req=indexedDB.open('mmtc-staff-device-v1',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('device');
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  }).catch(error=>{connection=null;throw error;});
  return connection;
}
async function store(mode,operation){
  const db=await open();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('device',mode),request=operation(tx.objectStore('device'));
    tx.oncomplete=()=>resolve(request.result);
    tx.onabort=()=>reject(tx.error||Error('이 브라우저의 로그인 설정을 저장하지 못했습니다.'));
  });
}
export async function readDevice(id,onExpired){
  if(!id||deviceId()!==id)return null;
  const row=await store('readonly',s=>s.get(id));
  if(!row)return null;
  const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:row.iv},row.key,row.data);
  const saved=JSON.parse(new TextDecoder().decode(bytes));
  if(!Number.isSafeInteger(saved.issuedAt)||saved.issuedAt>Date.now()+120000||
     saved.expiresAt!==saved.issuedAt+lifetime(saved.personal)||saved.expiresAt<=Date.now()){
    await forgetDevice(id);
    if(onExpired)await onExpired(saved);
    return null;
  }
  return saved;
}
export async function writeDevice(id,session,issuedAt=session.deadline-lifetime(session.personal)){
  const expiresAt=issuedAt+lifetime(session.personal);
  if(!Number.isSafeInteger(expiresAt)||expiresAt!==session.deadline||expiresAt<=Date.now())throw Object.assign(Error("로그인 유지 기간이 끝났습니다."),{code:"session_not_found"});
  const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const bytes=new TextEncoder().encode(JSON.stringify({issuedAt,expiresAt,personal:session.personal===true,usedAt:session.personalUsedAt,userId:session.user.id,first:session.deviceWorkspace||session.nonce,refresh:session.refresh_token}));
  const data=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,bytes);
  await store('readwrite',s=>s.put({key,iv,data},id));
  return expiresAt;
}
export function activateDevice(id){localStorage.setItem(marker,id);}
export function forgetDevice(id){
  if(!id)return;
  if(deviceId()===id)localStorage.removeItem(marker);
  return store('readwrite',s=>s.delete(id));
}
export function onDeviceChange(check){
  window.addEventListener('storage',e=>{if(e.key===marker||e.key===null)check();});
}

let releaseSlot;
export function releaseWorkspaceSlot(){releaseSlot?.();releaseSlot=null;}
// Keep a separate recoverable workspace per open tab and reuse it after restart.
export async function reserveWorkspaceSlot(first,preferred=first){
  if(releaseSlot)return preferred;
  const trySlot=nonce=>new Promise((resolve,reject)=>{
    navigator.locks.request(marker+'.workspace.'+nonce,{ifAvailable:true},lock=>{
      if(!lock){resolve(false);return;}
      return new Promise(done=>{releaseSlot=done;resolve(true);});
    }).catch(reject);
  });
  if(await trySlot(preferred))return preferred;
  for(let index=1;;index++){
    const nonce=index===1?first:first+'-'+index;
    if(nonce!==preferred&&await trySlot(nonce))return nonce;
  }
}
