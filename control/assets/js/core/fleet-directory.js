import {uid} from './utils.js';
import {validDriverName} from './driver-master.js';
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
const fullPlate=p=>/^([가-힣]{2})?[0-9]{2,3}[가-힣][0-9]{4}$/.test(p);
const names=d=>[d.name,...(d.aliases||[])].map(norm);
const structure=r=>/풀트레일러/.test(r.sheet)?'풀트레일러':/추레라|세미트레일러/.test(r.sheet)?'세미트레일러':/^[0-9.]+톤/.test(r.sheet)?'대형트럭':'';
export function reviewDirectory(source,drivers,equipment){
 const changes=[],held=[],warnings=[],added=[],matchedRows=[];
 const plates=group(equipment,e=>norm(e.plateNo)),sourcePlates=group(source,r=>norm(r.plate)),sourceNames=group(source,r=>norm(r.name));
 const sourcePhones=group(source,r=>phone(r.phone)),existingPhotos=group([...drivers,...equipment],d=>d.directoryCard?.photoHash);
 const latest=[...drivers,...equipment].reduce((last,x)=>x.directoryCard?.asOf>last?x.directoryCard.asOf:last,'');
 for(const [index,r] of source.entries()){
  const p=norm(r.plate),n=norm(r.name),tel=phone(r.phone),prefix=r.plate+' '+r.name,issues=[];
  const reject=why=>held.push(prefix+' · '+why);
  if(!fullPlate(p)||!validDriverName(r.name)||r.name.length>40||!r.asOf){reject('성명·전체 차량번호·기준일 확인');continue;}
  const vehicles=plates.get(p)||[],allNames=drivers.filter(d=>names(d).includes(n));
  if(vehicles.length>1||sourcePlates.get(p).length>1){reject('차량번호 중복');continue;}
  let eq=vehicles[0];
  const repeat=sourceNames.get(n).length>1;
  const named=repeat||allNames.length>1?allNames.filter(d=>eq?.driverId===d.id&&norm(d.vehicleNo)===p&&tel.length>=10&&phone(d.phone)===tel):allNames;
  if(named.length>1||(!named.length&&(repeat||allNames.length))){reject('동명이인 또는 원본 기사명 중복');continue;}
  let driver=named[0];
  const newDriver=!driver,newEquipment=!eq;
  if(newDriver||newEquipment){
   if(r.asOf<latest||r.asOf<eq?.directoryCard?.asOf||r.asOf<driver?.directoryCard?.asOf){reject('최근 조직도보다 과거 자료 · 신규 등록 보류');continue;}
   if(!/^01[016789]\d{7,8}$/.test(tel)||sourcePhones.get(tel).length!==1||drivers.some(d=>d!==driver&&phone(d.phone)===tel)){reject('휴대폰 중복 또는 등록 기사명 확인');continue;}
   if(drivers.some(d=>d!==driver&&norm(d.vehicleNo)===p)||equipment.some(e=>e!==eq&&norm(e.driverName)===n)){reject('다른 승무 기록 확인');continue;}
   if(newDriver&&(!/^[가-힣]{2,6}$/.test(r.name)||eq&&(eq.driverId||norm(eq.driverName)!==n))){reject('기존 장비의 기사 정보 확인');continue;}
   if(newEquipment&&(!structure(r)||equipment.some(e=>norm(e.plateNo).slice(-4)===p.slice(-4))||source.some(s=>s!==r&&norm(s.plate).slice(-4)===p.slice(-4))||driver&&(norm(driver.vehicleNo)!==p||phone(driver.phone)!==tel))){reject('번호 변경 또는 기존 승무 차량 확인');continue;}
   if(newDriver)driver={id:'@driver-'+index,name:r.name,phone:r.phone,vehicleNo:r.plate,type:'',status:'active',aliases:[],preferred:[],avoid:[],schedule:{mode:'oncall',weekdays:[],exceptions:{},maxTurns:3,capacity:0}};
   if(newEquipment)eq={id:'@vehicle-'+index,plateNo:r.plate,driverId:driver.id,driverName:driver.name,type:'카캐리어',structure:structure(r),capacity:0,status:'pending',insuranceExpiry:'',inspectionExpiry:''};
  }
  if(driver.status!=='active'||eq.retiredKind||eq.isTest||['inactive','archived','retired'].includes(eq.status)||eq.driverId&&eq.driverId!==driver.id||norm(driver.vehicleNo)!==p||eq.driverName&&!names(driver).includes(norm(eq.driverName))){reject('현재 승무·활동 상태 확인');continue;}
  if(drivers.some(d=>d!==driver&&norm(d.vehicleNo)===p)||equipment.some(e=>e!==eq&&e.driverId===driver.id)){reject('원장에 중복된 승무 연결');continue;}
  matchedRows.push(prefix);
  if(newDriver||newEquipment)added.push(prefix+' · '+[newDriver?'기사':'',newEquipment?'장비':''].filter(Boolean).join(' 및 '));
  for(const [store,record,field,fresh] of [['drivers',driver,'driverPics',newDriver],['equipment',eq,'vehiclePics',newEquipment]]){
   const prior=record.directoryCard||{},patch=fresh?{...record}:{};
   if(prior.asOf>r.asOf){issues.push('더 최근 자료 유지');continue;}
   const card={...prior,asOf:r.asOf};
   const fill=(key,value,current,label)=>{
    if(!value)return;
    if(!current)patch[key]=value;
    else if(norm(current)!==norm(value))issues.push(label+' (원장 '+current+' / 엑셀 '+value+')');
   };
   if(store==='drivers'){
    if(!fresh&&tel&&tel!==phone(driver.phone))issues.push('연락처 불일치 · 기존 번호 유지');
    fill('joinedAt',r.joined,driver.joinedAt,'최초계약일');
    if(r.changed&&(!card.contractChangedAt||r.changed>card.contractChangedAt))card.contractChangedAt=r.changed;
   }else{
    if(newDriver)patch.driverId=driver.id;
    const reg=registrationValues(eq),current=reg.model||eq.sourceRoster?.model;
    fill('model',r.model,current,'모델');
    fill('manufacturedAt',r.manufacturedAt,reg.manufacturedAt,'제작연월');
    if(r.category)card.category=r.category;
    if(r.model)card.model=r.model;
   }
   const ref=r[field+'Ref'],label=store==='drivers'?'기사':'차량';
   let photo=null;
   if(!ref)issues.push(label+' 사진 없음 또는 중복');
   else if(ref.hash!==card.photoHash){
    if(card.photoUpdatedOn||card.photoHash&&prior.asOf>=r.asOf||card.photoPath&&!card.photoHash)issues.push(label+' 기존 사진 유지');
    else if(existingPhotos.has(ref.hash))issues.push(label+' 다른 카드와 동일한 사진 보류');
    else photo=ref;
   }
   if(!same(card,prior)||photo)patch.directoryCard=card;
   if(Object.keys(patch).length)changes.push({store,id:record.id,version:record.updatedAt||'',patch,photo,fresh});
  }
  if(issues.length)warnings.push(prefix+' · '+issues.join(', '));
 }
 return {matched:matchedRows.length,changes,held,warnings,added};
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
    const updatedAt=new Date().toISOString(),ids=new Map(fresh.changes.filter(c=>c.fresh).map(c=>[c.id,uid(c.store==='drivers'?'drv':'eqp')]));
    for(const change of fresh.changes){
     const row=current[change.store].find(x=>x.id===change.id),patch={...change.patch};
     if(change.fresh){
      if(row)throw Error('신규 등록 키가 중복되었습니다.');
      patch.id=ids.get(change.id);patch.createdAt=updatedAt;
     }
     if(ids.has(patch.driverId))patch.driverId=ids.get(patch.driverId);
     if(change.photo){patch.directoryCard.photoPath=photos.get(change.photo.hash);patch.directoryCard.photoHash=change.photo.hash;}
     const store=tx.objectStore(change.store);
     if(change.fresh)store.add({...patch,updatedAt});
     else store.put({...row,...patch,updatedAt});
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
