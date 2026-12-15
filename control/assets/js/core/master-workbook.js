import {normalizePlate,todayStr} from './utils.js';
import {qualificationValues,QUALIFICATION_OPTIONS,cleanDriverQualifications} from './driver-qualification.js';
import {equipmentSafetyValues,EQUIPMENT_SAFETY_FIELDS,cleanEquipmentSafety} from './equipment-safety.js';
import {registrationValues,REGISTRATION_FIELDS,cleanRegistrationFields} from './vehicle-registration.js';
import {OPERATIONS,operationProfile} from './operation-profile.js';
import {EQUIPMENT_STRUCTURES,equipmentStructure,capacityCategory} from './equipment-policy.js';
import {EQUIPMENT_STATUS,calendarDay,validateEquipmentDetails} from './equipment-management.js';
import {validDriverName,classForPlate} from './driver-master.js';
import {SCHEDULE_MODES,validateSchedule,WEEKDAYS} from './schedule.js';
import {planCrewChange} from './crew-history.js';

export const sheetNames={drivers:'기사',equipment:'운송차량'};
const f=(key,label,kind='text',options)=>({key,label,kind,options});
const options=values=>Object.fromEntries(values.map(v=>[v,v]));
const profile=[f('operationProfile.primary','주력 부서','enum',OPERATIONS),f('operationProfile.team','팀'),f('operationProfile.preferred','지원 부서','multi',OPERATIONS)];
const meta=[f('fleetLabel','용차 구분(조회)','read'),f('affiliationLabel','소속(조회)','read'),f('photoLabel','사진(조회)','read'),f('id','등록키(유지)','meta'),f('version','원장 버전(유지)','meta')];
const qualificationLabels={licenseType:'면허 종류',licenseExpiry:'면허 만료일',cargoStatus:'화물종사자격',reviewStatus:'자격 검토 상태',verifiedAt:'자격 확인일',trainingStatus:'안전교육',ppeStatus:'보호구 지급',notes:'자격 메모'};
export const columns={
 drivers:[f('name','기사명'),f('phone','휴대폰번호'),f('vehicleNo','차량번호'),f('type','고용 유형','enum',options(['개별','협력','직영','용차'])),f('status','기사 상태','enum',{active:'활동',inactive:'비활동'}),f('joinedAt','입사일','date'),f('directoryCard.contractChangedAt','계약 변경일','date'),...profile,
 f('aliases','배차판 별칭','list'),f('preferred','선호 권역','list'),f('avoid','기피 권역','list'),f('stopPreference','하차지 선호','enum',{single:'단일 하차 선호',multi:'복수 하차 가능',either:'무관'}),f('baseOrigin','출발 거점'),f('supportedClasses','가능 상품분류','list'),f('skillLevel','숙련도','number'),f('availableFrom','운행 가능 시작','time'),f('availableTo','운행 가능 종료','time'),
 f('schedule.mode','운행 유형','enum',SCHEDULE_MODES),f('schedule.weekdays','운행 요일','multi',Object.fromEntries(WEEKDAYS.entries())),f('schedule.priorityRegion','우선 배정 권역','enum',{capital:'수도권',gyeongsang:'경상권',chungcheongHonam:'충청/호남',other:'기타'}),f('schedule.capacity','회전당 상차 대수','number'),f('schedule.maxTurns','일일 회전 한도','number'),f('schedule.extraReason','추가 회전 사유'),
 ...Object.entries(qualificationLabels).map(([k,label])=>f('qualifications.'+k,label,QUALIFICATION_OPTIONS[k]?'enum':['verifiedAt','licenseExpiry'].includes(k)?'date':'text',QUALIFICATION_OPTIONS[k])),f('memo','메모'),...meta],
 equipment:[f('plateNo','차량번호'),f('driverName','배정 기사명'),f('structure','장비 구조','enum',options(EQUIPMENT_STRUCTURES)),f('capacity','적재 가능 대수','number'),f('status','차량 상태','enum',EQUIPMENT_STATUS),
 ...REGISTRATION_FIELDS.filter(([k])=>k!=='plateNo').map(([k,label,type])=>f(k,label,type==='number'?'number':type)),f('insuranceExpiry','보험 만료일','date'),f('directoryCard.category','조직도 장비 구분'),f('sourceRoster.vehicleYear','원본 차량 연식(조회)','read'),...profile,f('supportedClasses','가능 상품분류','list'),
 ...EQUIPMENT_SAFETY_FIELDS.map(([k,label])=>f('equipmentSafety.'+k,label,k==='specialInspection'?'date':'text')),f('memo','메모'),...meta]
};
const text=v=>String(v??'').trim();
const key=v=>text(v).normalize('NFKC').replace(/\s+/g,'').toLowerCase();
const digits=v=>text(v).replace(/\D/g,'');
const get=(obj,path)=>path.split('.').reduce((v,k)=>v?.[k],obj);
function put(obj,path,value){const [a,b]=path.split('.');if(b)obj[a]={...obj[a],[b]:value};else obj[a]=value;}
export function visibleRow(store,r,fleet={},legacy={}){
 const plate=normalizePlate(r.vehicleNo||r.plateNo||'');
 const source=store==='drivers'?{...r,qualifications:qualificationValues(r)}:{...r,...registrationValues(r),maxLoadKg:r.maxLoadKg??registrationValues(r).maxLoadKg,structure:equipmentStructure(r),equipmentSafety:equipmentSafetyValues(r,legacy)};
 if(store==='equipment'&&!validDriverName(source.driverName))source.driverName='';
 if(store==='drivers'&&Array.isArray(source.aliases))source.aliases=source.aliases.filter(validDriverName);
 Object.assign(source,{version:r.updatedAt||r.createdAt||'기존',affiliationLabel:r.sourceRoster?.affiliation||r.company||classForPlate(plate,fleet).source?.affiliation||'',fleetLabel:classForPlate(plate,fleet).label,photoLabel:r.directoryCard?.photoPath?'등록':'',id:r.id});
 const cells=Object.fromEntries(columns[store].map(c=>{
   const v=get(source,c.key),show=x=>c.options?.[x]??x;
   return [c.label,Array.isArray(v)?v.map(show).join(', '):v==null||v===''?'':text(show(v))];
 }));
 let stamp=2166136261;
 for(const ch of JSON.stringify(columns[store].filter(c=>!['meta','read'].includes(c.kind)).map(c=>cells[c.label])))stamp=Math.imul(stamp^ch.charCodeAt(0),16777619);
 cells['원장 버전(유지)']=source.version+'#'+(stamp>>>0).toString(16);return cells;
}
function parse(c,input){
 const value=text(input);
 const choice=v=>{const item=Object.entries(c.options||{}).find(([k,label])=>v===label||v===k);if(!item)throw Error(c.label+' 선택값을 입력 안내에서 확인하세요.');return item[0];};
 if(c.kind==='multi'||c.kind==='list'){const values=value.split(/[,，\n]/).map(text).filter(Boolean);return [...new Set(c.kind==='multi'?values.map(choice):values)];}
 if(c.kind==='enum')return choice(value);
 if(c.kind==='number'){const n=Number(value.replace(/,/g,''));if(!Number.isFinite(n)||n<0)throw Error(c.label+'에 0 이상의 숫자를 입력하세요.');return n;}
 if(c.kind==='date'&&calendarDay(value)===null)throw Error(c.label+'은 YYYY-MM-DD 형식으로 입력하세요.');
 if(c.kind==='time'&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(value))throw Error(c.label+'은 HH:MM 형식으로 입력하세요.');
 return value;
}
function validate(store,r,old,changed,equipment){
 const has=prefix=>changed.some(k=>k===prefix||k.startsWith(prefix+'.'));
 if(has('operationProfile'))r.operationProfile=operationProfile(r.operationProfile);
 if(store==='drivers'){
   if(!validDriverName(r.name)||(has('aliases')&&r.aliases.some(a=>!validDriverName(a))))throw Error('연기·셀프 등 배차 상태나 업체명은 기사명·별칭으로 등록할 수 없습니다.');
   if(has('phone')&&!/^0\d{8,10}$/.test(digits(r.phone)))throw Error('연락처의 맨 앞 0과 전체 번호를 확인하세요.');
   if(has('skillLevel')&&(!Number.isInteger(r.skillLevel)||r.skillLevel<1||r.skillLevel>5))throw Error('숙련도는 1~5입니다.');
   if(has('qualifications'))r.qualifications=cleanDriverQualifications(r.qualifications,{today:todayStr()});
   if(has('schedule')){r.schedule.weekdays=(r.schedule.weekdays||[]).map(Number);r.schedule=validateSchedule(r.schedule);}
 }else{
   if(!old&&!EQUIPMENT_STRUCTURES.includes(r.structure))throw Error('신규 차량은 장비 구조를 선택하세요.');
   if((!old||has('capacity'))&&(!Number.isInteger(r.capacity)||r.capacity>50||capacityCategory(r.capacity)==='review'))throw Error('적재 가능 대수는 미설정 0 또는 1·2·4·5·6·7~50입니다.');
   if(has('equipmentSafety'))r.equipmentSafety=cleanEquipmentSafety(r.equipmentSafety,todayStr());
   for(const [k] of REGISTRATION_FIELDS)if(has(k)&&!(k==='maxLoadKg'&&r[k]===0)){
     const clean=cleanRegistrationFields({[k]:r[k]});r[k]=clean[k];
   }
   if(old&&has('vin')&&registrationValues(old).vin&&r.vin!==registrationValues(old).vin)throw Error('기존 차대번호와 다릅니다. 등록증에서 확인하세요.');
   if(has('structure'))r.type=r.structure==='세이프티로더'?'세이프티로더':'카캐리어';
   validateEquipmentDetails({...r,maxLoadKg:r.maxLoadKg??0},equipment);
 }
}
function fresh(store,id,now){
 const base={id,createdAt:now,updatedAt:now};
 return store==='drivers'?{...base,type:'개별',status:'active',schedule:{mode:'oncall',weekdays:[],exceptions:{}},aliases:[],preferred:[],avoid:[],vehicleNo:''}:
 {...base,status:'pending',capacity:0,maxLoadKg:0,type:'카캐리어',driverId:'',driverName:''};
}
// Preview and commit use identical inputs and generated IDs. Re-run inside the write transaction.
export function planMasterImport(input,values,now,ids){
 const current={drivers:new Map(values.drivers.map(r=>[r.id,r])),equipment:new Map(values.equipment.map(r=>[r.id,r]))};
 const errors=[],result=[],links=[],seen=new Set();
 for(const store of Object.keys(columns))for(const {row,cells,id:newId} of input[store]){
   const label=sheetNames[store]+' '+row+'행',natural=store==='drivers'?'name':'plateNo';
   try{
     const supplied=text(cells['등록키(유지)']),identity=text(cells[store==='drivers'?'기사명':'차량번호']);
     if(!identity)throw Error('기사명 또는 차량번호가 비어 있습니다.');
     const matches=values[store].filter(r=>key(r[natural])===key(identity));
     const old=supplied?current[store].get(supplied):matches.length===1?matches[0]:null;
     if(supplied&&(!old||key(old[natural])!==key(identity)))throw Error('등록키와 원장 이름·차량번호가 다릅니다.');
     if(!supplied&&matches.length>1)throw Error('동일한 이름·차량번호가 여러 건입니다. 기존 명부를 내려받으세요.');
     const recordKey=store+' '+(old?.id||key(identity));
     if(seen.has(recordKey))throw Error('파일 안에 같은 대상이 두 번 있습니다.');
     seen.add(recordKey);
     const legacy=store==='equipment'?(values.safety||[]).find(s=>s.recordType!=='vehicleSafety'&&normalizePlate(s.plateNo)===normalizePlate(old?.plateNo))||{}:{};
     const before=old?visibleRow(store,old,values.settings?.fleet,legacy):{},r=old?{...old}:fresh(store,newId,now),changed=[];
     for(const c of columns[store]){
       const v=text(cells[c.label]);
       if(!v||c.kind==='meta'||v===text(before[c.label])||(old&&c.key===natural))continue;
       if(c.kind==='read')throw Error(c.label+' 열은 조회용입니다. 최신 명부를 내려받거나 해당 관리 화면에서 변경하세요.');
       if(c.key.startsWith('equipmentSafety.')&&!changed.some(k=>k.startsWith('equipmentSafety.')))r.equipmentSafety=equipmentSafetyValues(old||{},legacy);
       if(c.key.startsWith('qualifications.')&&!changed.some(k=>k.startsWith('qualifications.')))r.qualifications=qualificationValues(old||{});
       put(r,c.key,parse(c,v));changed.push(c.key);
     }
     if(!changed.length&&old){result.push({label,identity,status:'동일',fields:[]});continue;}
     if(old&&(!supplied||text(cells['원장 버전(유지)'])!==before['원장 버전(유지)']))throw Error('기존 명부의 등록키·버전을 확인하고 최신 파일로 수정하세요.');
     validate(store,r,old,changed,values.equipment);
     if(store==='drivers'){
       const identifiers=[r.name,...(r.aliases||[])].map(key);
       if([...current.drivers.values()].some(d=>d.id!==r.id&&([d.name,...(d.aliases||[])].some(v=>identifiers.includes(key(v)))||digits(r.phone)&&digits(d.phone)===digits(r.phone))))throw Error('다른 기사와 이름·별칭 또는 연락처가 겹칩니다.');
       if(changed.includes('vehicleNo')){links.push({label,driver:r.id,plate:r.vehicleNo});r.vehicleNo=old?.vehicleNo||'';}
     }else{
       if(r.vin&&[...current.equipment.values()].some(e=>e.id!==r.id&&key(registrationValues(e).vin)===key(r.vin)))throw Error('같은 차대번호의 장비가 있습니다.');
       if(changed.includes('driverName')){links.push({label,name:r.driverName,plate:r.plateNo});r.driverName=old?.driverName||'';}
     }
     r.updatedAt=now;current[store].set(r.id,r);
     result.push({label,identity,status:old?'수정':'신규',fields:columns[store].filter(c=>changed.includes(c.key)).map(c=>c.label)});
   }catch(e){errors.push(label+' · '+e.message);}
 }
 for(const {label,driver,name,plate} of links)try{
   const drivers=[...current.drivers.values()],equipment=[...current.equipment.values()];
   const matches=drivers.filter(d=>driver?d.id===driver:key(d.name)===key(name));
   const eq=equipment.find(e=>key(e.plateNo)===key(plate));
   if(matches.length!==1||!eq)throw Error('기사와 장비를 양쪽 명부에 등록하고 이름·번호를 확인하세요.');
   const d=matches[0];
   if((eq.driverId&&eq.driverId!==d.id)||(eq.driverName&&key(eq.driverName)!==key(d.name))||(d.vehicleNo&&key(d.vehicleNo)!==key(plate))||equipment.some(e=>e.id!==eq.id&&e.driverId===d.id)||drivers.some(x=>x.id!==d.id&&key(x.vehicleNo)===key(plate)))throw Error('기존 승무와 충돌합니다. 차량 수정에서 변경일·사유를 입력하세요.');
   if(eq.driverId!==d.id||eq.driverName!==d.name){
     const after={...eq,driverId:d.id,driverName:d.name,updatedAt:now};
     for(const change of planCrewChange(eq,after,{drivers,equipment},{effectiveDate:now.slice(0,10),reason:'표준 엑셀 승무 연결',actor:ids.actor}))current[change.store].set(change.after.id,change.after);
   }else if(key(d.vehicleNo)!==key(plate))throw Error('기존 승무 연결을 차량 수정에서 확인하세요.');
 }catch(e){errors.push(label+' · '+e.message);}
 const writes=[];
 for(const store of Object.keys(current))for(const r of current[store].values()){
   const old=values[store].find(x=>x.id===r.id);
   if(r!==old)writes.push({store,record:r,prior:old?.updatedAt||old?.createdAt||''});
 }
 return {errors,result,writes};
}
