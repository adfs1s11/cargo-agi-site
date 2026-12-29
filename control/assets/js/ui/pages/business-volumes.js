import {add} from './business-forecast.js';

// Group labels may repeat. Only the original work code owns a quantity.
export const baseQty=r=>add(r.qty,n=>n);
export function changePrice(draft,row,key,value){
 const delta=key==='price'?'s':key==='cost'?'b':null;
 if(!delta||!row.id||row.unlinked||!editableVolume(row))throw Error('부서 연결과 기준 대수를 확인하세요.');
 const edit=draft.edits[row.code]??={};
 if(value!=null){
  if(!Number.isFinite(value)||value<0||value>1e10)throw Error('평균단가는 0~100억 원 범위의 숫자로 입력하세요.');
  edit[key]=value;
 }else delete edit[key];
 delete edit[delta];
 if(!Object.keys(edit).length)delete draft.edits[row.code];
}
export function editableVolume(r){
 if(r.off)return false;
 if(r.edit.price!=null&&r.edit.cost!=null)return true;
 return !r.unlinked&&baseQty(r)>0;
}
export function changeVolume(draft,row,value,percent=false){
 if(!editableVolume(row))throw Error('업무의 부서 연결과 기준 대수를 확인하세요.');
 const code=row.code;
 if(value===null){
  const edit=draft.edits[code];
  if(edit){
   delete edit.units;delete edit.q;
   if(!Object.keys(edit).length)delete draft.edits[code];
  }
  return;
 }
 const base=baseQty(row);
 if(percent&&(!base||value< -100||value>10000))throw Error('기준 대수가 있는 행에 −100~10,000% 범위로 입력하세요.');
 const target=percent?Math.round(base*(1+value/100)):value;
 if(!Number.isSafeInteger(target)||target<0||target>1e10)throw Error('계획 대수는 0 이상의 정수로 입력하세요.');
 const edit=draft.edits[code]??={};
 delete edit.q;edit.units=target;
}

// Save only user quantity assumptions. Never persist source ledgers or rates.
export function quantityDraft(rows){
 return rows.filter(editableVolume).filter(r=>r.edit.units!=null||r.edit.q!=null)
  .map(r=>({code:r.code,unit:r.unit,units:r.units}));
}
export function loadQuantities(rows,options,saved){
 if(!Array.isArray(saved)||!saved.length)throw Error('저장한 대수가 없습니다.');
 const draft=structuredClone(options);
 const lookup=new Map(rows.filter(r=>!r.off).map(r=>[r.code,r]));
 for(const row of rows)if(editableVolume(row))changeVolume(draft,row,null);
 for(const item of saved){
  const r=lookup.get(item?.code);
  if(!r||r.unit!==item.unit||!editableVolume(r))throw Error('현재 포함 업무와 부서 연결, 신규 단가를 확인하세요. 저장할 때와 조건이 다릅니다.');
  if(!Number.isSafeInteger(item.units)||item.units<0||item.units>1e10)throw Error('저장된 대수를 확인하세요.');
  (draft.edits[r.code]??={}).units=item.units;
  lookup.delete(r.code);
 }
 return draft;
}
