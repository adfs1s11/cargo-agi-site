import {openDb} from './db.js';
import {registrationValues} from './vehicle-registration.js';
import {prepareDirectoryPhoto,uploadDirectoryPhoto} from './directory-photo.js';
import {supabaseMode} from './supabase-session.js';
import {canManageEquipment} from './equipment-service-store.js';
import {reloadStores} from './data.js';
import {confirmSupabaseSaved} from './supabase-cloud.js';
import {operationProfile} from './operation-profile.js';

export const norm=v=>String(v??'').normalize('NFC').replace(/\s+/g,'').toLowerCase();
const phone=v=>String(v??'').replace(/\D/g,'');
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const group=(rows,key)=>{const map=new Map();for(const row of rows){const k=key(row);map.set(k,[...(map.get(k)||[]),row]);}return map;};
export function reviewDirectory(source,drivers,equipment){
 const changes=[],held=[],warnings=[];
 const plates=group(equipment,e=>norm(e.plateNo)),sourcePlates=group(source,r=>norm(r.plate)),sourceNames=group(source,r=>norm(r.name));
 let matched=0;
 for(const r of source){
  const issues=[],vehicles=plates.get(norm(r.plate))||[],allNames=drivers.filter(d=>[d.name,...(d.aliases||[])].some(n=>norm(n)===norm(r.name)));
  const eq=vehicles[0],repeat=sourceNames.get(norm(r.name)).length>1;
  const named=repeat||allNames.length>1?allNames.filter(d=>eq?.driverId===d.id&&norm(d.vehicleNo)===norm(r.plate)&&phone(r.phone).length>=10&&phone(d.phone)===phone(r.phone)):allNames;
  const driver=named[0],prefix=r.plate+' '+r.name;
  const reasons=[];
  if(!r.plate||!r.name)reasons.push('원본 차량번호·기사명 확인');
  if(sourcePlates.get(norm(r.plate)).length>1)reasons.push('원본 차량번호 중복');
  if(repeat&&named.length!==1)reasons.push('원본 기사명 중복 · 연락처와 현재 승무 대조 필요');
  if(vehicles.length!==1)reasons.push(vehicles.length?'등록 차량번호 중복':'전체 차량번호 일치 없음');
  if(named.length!==1)reasons.push(allNames.length>1?'등록 기사명 중복':!allNames.length?'등록 기사명·별칭 일치 없음':'기사 본인·차량 동시 확인 필요');
  if(reasons.length){held.push(prefix+' · '+reasons.join(', '));continue;}
  const plateMatches=norm(driver.vehicleNo)===norm(eq.plateNo),linked=eq.driverId===driver.id;
  if((eq.driverId&&!linked)||(driver.vehicleNo&&!plateMatches)||(eq.driverName&&!named.some(d=>[d.name,...(d.aliases||[])].some(n=>norm(n)===norm(eq.driverName))))||(!linked&&!plateMatches)){
   held.push(prefix+' · 현재 승무 연결 확인');continue;
  }
  matched++;
  for(const [store,record,field] of [['drivers',driver,'driverPics'],['equipment',eq,'vehiclePics']]){
   const prior=record.directoryCard||{},patch={};
   if(prior.asOf>r.asOf){issues.push('더 최근 자료 유지');continue;}
   const card={...prior,asOf:r.asOf};
   const fill=(key,value,current,label,normalize=norm)=>{
    if(!value)return;
    if(!current)patch[key]=value;
    else if(normalize(current)!==normalize(value))issues.push(label+' (원장 '+current+' / 엑셀 '+value+')');
   };
   if(store==='drivers'){
    if(/^01\d\d{7,8}$/.test(phone(r.phone)))fill('phone',r.phone,driver.phone,'연락처',phone);
    fill('joinedAt',r.joined,driver.joinedAt,'최초계약일');
    if(r.changed)card.contractChangedAt=r.changed;
   }else{
    const reg=registrationValues(eq);
    fill('model',r.model,reg.model||eq.sourceRoster?.model,'모델');
    fill('manufacturedAt',r.manufacturedAt,reg.manufacturedAt,'제작연월');
    if(r.category)card.category=r.category;
   }
   const ref=r[field+'Ref'];
   if(!ref)issues.push((store==='drivers'?'기사':'차량')+' 사진 확인 필요');
   const keepManual=card.photoUpdatedOn&&r.asOf<=card.photoUpdatedOn;
   const photo=ref&&!keepManual&&ref.hash!==card.photoHash?ref:null;
   if(!same(card,prior)||photo)patch.directoryCard=card;
   if(Object.keys(patch).length)changes.push({store,id:record.id,version:record.updatedAt||'',patch,photo});
  }
  if(issues.length)warnings.push(prefix+' · '+issues.join(', '));
 }
 return {matched,changes,held,warnings};
}
async function uploadPhoto(ref,media){
 const blob=await prepareDirectoryPhoto(new Blob([media[ref.path]]));
 return uploadDirectoryPhoto(blob,ref.hash);
}
export async function commitDirectory(source,review,progress){
 if(!canManageEquipment()||!supabaseMode())throw Error('운영 관리자 로그인이 필요합니다.');
 const photos=new Map(),pending=review.changes.filter(c=>c.photo);
 for(let i=0;i<pending.length;i+=3){
  await Promise.all(pending.slice(i,i+3).map(async({photo})=>photos.set(photo.hash,await uploadPhoto(photo,source.media))));
  progress('비공개 사진 준비 '+Math.min(i+3,pending.length)+' / '+pending.length);
 }
 const db=await openDb();
 await new Promise((resolve,reject)=>{
  const tx=db.transaction(['drivers','equipment'],'readwrite'),current={};let failure;
  tx.oncomplete=resolve;tx.onabort=()=>reject(failure||tx.error||Error('저장이 취소되었습니다.'));
  for(const store of ['drivers','equipment'])tx.objectStore(store).getAll().onsuccess=e=>{
   current[store]=e.target.result;if(!current.drivers||!current.equipment)return;
   try{
    const fresh=reviewDirectory(source.rows,current.drivers,current.equipment);
    if(!same(review,fresh))throw Error('원장이 변경되었습니다. 엑셀을 다시 대조하세요.');
    const updatedAt=new Date().toISOString();
    for(const change of fresh.changes){
     const row=current[change.store].find(x=>x.id===change.id),patch=change.patch;
     if(change.photo){patch.directoryCard.photoPath=photos.get(change.photo.hash);patch.directoryCard.photoHash=change.photo.hash;}
     tx.objectStore(change.store).put({...row,...patch,updatedAt});
    }
   }catch(e){failure=e;tx.abort();}
  };
 });
 progress('기사·차량 원장 서버 저장 확인 중');await confirmSupabaseSaved();await reloadStores(['drivers','equipment']);
}
export async function updateDirectoryTeam(driver,primary,team){
 if(!canManageEquipment())throw Error('관리자 권한이 필요합니다.');
 const db=await openDb();
 await new Promise((resolve,reject)=>{
  const tx=db.transaction('drivers','readwrite'),store=tx.objectStore('drivers');let problem;
  tx.oncomplete=resolve;tx.onabort=()=>reject(problem||tx.error);
  store.get(driver.id).onsuccess=e=>{try{
   const row=e.target.result;if(!row||row.updatedAt!==driver.updatedAt)throw Error('기사 정보가 변경되었습니다. 다시 조회하세요.');
   store.put({...row,operationProfile:operationProfile({...row.operationProfile,primary,team}),updatedAt:new Date().toISOString()});
  }catch(error){problem=error;tx.abort();}};
 });
 if(supabaseMode())await confirmSupabaseSaved();await reloadStores(['drivers']);
}
