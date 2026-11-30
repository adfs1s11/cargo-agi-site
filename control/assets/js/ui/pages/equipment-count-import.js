import {openDb} from '../../core/db.js';
import {reloadStores,state} from '../../core/data.js';
import {SAFETY_COUNTS,equipmentSafetyValues} from '../../core/equipment-safety.js';
import {canManageEquipment} from '../../core/equipment-service-store.js';
import {supabaseMode} from '../../core/supabase-session.js';
import {confirmSupabaseSaved} from '../../core/supabase-cloud.js';
import {openModal,normalizePlate} from '../../core/utils.js';

const headers=[['차량번호'],['스토퍼','스톱퍼',SAFETY_COUNTS[0][1]],['래싱벨트',SAFETY_COUNTS[1][1]],['고무판',SAFETY_COUNTS[2][1]]];
function parseRows(book){
  const source=new Map();
  let found=false;
  for(const sheet of book.SheetNames){
    const grid=XLSX.utils.sheet_to_json(book.Sheets[sheet],{header:1,defval:'',raw:true});
    const header=grid.findIndex(row=>headers.every(names=>row.some(v=>names.includes(String(v).trim()))));
    if(header<0)continue;
    found=true;
    const columns=headers.map(names=>grid[header].findIndex(v=>names.includes(String(v).trim())));
    for(const row of grid.slice(header+1)){
      const plate=normalizePlate(row[columns[0]]);
      if(!plate)continue;
      if(source.has(plate))throw Error('중복 차량번호를 먼저 확인하세요: '+plate);
      const patch={};
      SAFETY_COUNTS.forEach(([key],i)=>{
        const raw=String(row[columns[i+1]]??'').trim();
        if(/^\d+$/.test(raw)&&Number.isSafeInteger(Number(raw)))patch[key]=String(Number(raw));
      });
      source.set(plate,patch);
    }
  }
  if(!found)throw Error('차량번호·스토퍼·래싱벨트·고무판 열이 있는 시트를 선택하세요.');
  return source;
}
function match(source,equipment){
  const plates=new Map();
  for(const item of equipment){
    const plate=normalizePlate(item.plateNo);
    plates.set(plate,plates.has(plate)?null:item);
  }
  const changes=[];
  let matched=0;
  for(const [plate,counts] of source){
    const item=plates.get(plate);
    if(!item)continue;
    matched++;
    const previous=equipmentSafetyValues(item);
    const patch=Object.fromEntries(Object.entries(counts).filter(([key,v])=>v!==previous[key]));
    if(Object.keys(patch).length)changes.push({id:item.id,updatedAt:item.updatedAt,patch});
  }
  return {changes,matched};
}
async function apply(source,review){
  if(!canManageEquipment())throw Error('관리자 권한이 필요합니다.');
  const database=await openDb();
  await new Promise((resolve,reject)=>{
    const tx=database.transaction('equipment','readwrite'),store=tx.objectStore('equipment');
    let problem;
    tx.oncomplete=resolve;
    tx.onabort=()=>reject(problem||tx.error||Error('저장이 취소되었습니다.'));
    store.getAll().onsuccess=event=>{
      try{
        const rows=event.target.result;
        const latest=match(source,rows);
        if(JSON.stringify(latest)!==JSON.stringify(review))throw Error('차량정보가 변경되었습니다. 파일을 다시 선택해 주세요.');
        const byId=new Map(rows.map(row=>[row.id,row]));
        for(const {id,patch} of latest.changes){
          const row=byId.get(id);
          store.put({...row,updatedAt:new Date().toISOString(),equipmentSafety:{...row.equipmentSafety,...patch}});
        }
      }catch(e){problem=e;tx.abort();}
    };
  });
}
export function openCountImport(){
  if(!canManageEquipment())throw Error('관리자 권한이 필요합니다.');
  const {el}=openModal({title:'안전장치 수량 엑셀 반영',body:'<label class="field">장비점검표 파일<input type="file" accept=".xlsx" class="input"></label><p>차량번호 전체가 일치하는 기존 차량에 숫자만 반영합니다. 0은 0개로 저장하고, 공란이나 OK는 기존 수량을 유지합니다.</p><p role="status"></p>',foot:'<button class="btn btn-ghost" data-close>닫기</button><button class="btn btn-primary" data-apply disabled>수량 저장</button>'});
  const file=el.querySelector('input'),button=el.querySelector('[data-apply]'),status=el.querySelector('[role=status]');
  let source,review,applied=false;
  file.onchange=async()=>{
    button.disabled=true;
    const selected=file.files[0];
    if(!selected)return;
    file.disabled=true;
    try{
      if(selected.size>5*1024*1024)throw Error('5MB 이하 엑셀을 선택하세요.');
      source=parseRows(XLSX.read(await selected.arrayBuffer(),{type:'array'}));
      review=match(source,state.equipment);
      const count=review.changes.reduce((n,r)=>n+Object.keys(r.patch).length,0);
      status.textContent='원본 '+source.size+'대 · 등록 일치 '+review.matched+'대 · 변경 '+review.changes.length+'대 ('+count+'개 수량)';
      button.disabled=!count;
    }catch(e){status.textContent=e.message;}finally{file.disabled=false;}
  };
  button.onclick=async()=>{
    button.disabled=true;file.disabled=true;
    try{
      if(!applied){await apply(source,review);applied=true;}
      status.textContent='수량 저장 확인 중…';
      if(supabaseMode())await confirmSupabaseSaved();
      await reloadStores(['equipment']);
      status.textContent=review.changes.length+'대 안전장치 수량 '+(supabaseMode()?'서버 저장 확인 완료':'이 기기에 저장 완료');
    }catch(e){status.textContent=e.message;file.disabled=applied;button.disabled=false;if(applied)button.textContent='저장 다시 확인';}
  };
}
