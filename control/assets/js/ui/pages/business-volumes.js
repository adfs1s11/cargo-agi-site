import {add,allocate} from './business-forecast.js';

// Each work item has one quantity. Department and brand edits both update
// that same item, so overlapping adjustments are never multiplied twice.
const baseQty=r=>add(r.qty,n=>n);
export const volumeType=r=>r.port?'항작업':r.exclude?'운송 외':'운송';
export function volumeGroups(rows){
 const kinds=new Map();
 for(const r of rows){
  if(r.off)continue;
  const direct=r.edit.price!=null&&r.edit.cost!=null;
  if(r.unlinked&&!direct||!baseQty(r)&&!direct)continue;
  const kind=volumeType(r);
  if(!kinds.has(kind))kinds.set(kind,[]);
  kinds.get(kind).push(r);
 }
 return ['운송','항작업','운송 외'].filter(k=>kinds.has(k)).map(kind=>{
  const items=kinds.get(kind);
  const base=add(items,baseQty),current=add(items,r=>r.units);
  return {kind,items,base,current,changed:items.some(r=>r.edit.units!=null||r.edit.q!=null)};
 });
}
export function changeVolume(draft,group,value,percent=false){
 const {items,base,current}=group;
 if(!items.length)throw Error('조정할 업무가 없습니다.');
 if(value===null){
  for(const r of items){
   const edit=draft.edits[r.code];
   if(!edit)continue;
   delete edit.units;delete edit.q;
   if(!Object.keys(edit).length)delete draft.edits[r.code];
  }
  return;
 }
 if(percent&&(!base||value< -100||value>10000))throw Error('기준 대수가 있는 행에 −100~10,000% 범위로 입력하세요.');
 const target=percent?Math.round(base*(1+value/100)):value;
 if(!Number.isSafeInteger(target)||target<0||target>1e10)throw Error('계획 대수는 0 이상의 정수로 입력하세요.');
 if(current===target)return;
 // Retain the current mix across active work. At zero, restore the base mix.
 const parts=items.map(r=>current?r.units/current:base?baseQty(r)/base:1/items.length);
 const quantities=allocate(target,parts,true);
 items.forEach((r,i)=>{
  const edit=draft.edits[r.code]??={};
  delete edit.q;edit.units=quantities[i];
 });
}

// Save only user quantity assumptions. Never persist source ledgers or rates.
export function quantityDraft(rows){
 return volumeGroups(rows).flatMap(g=>g.items).filter(r=>r.edit.units!=null||r.edit.q!=null)
  .map(r=>({code:r.code,unit:r.unit,units:r.units}));
}
export function loadQuantities(rows,options,saved){
 if(!Array.isArray(saved)||!saved.length)throw Error('저장한 대수가 없습니다.');
 const draft=structuredClone(options);
 const lookup=new Map(rows.filter(r=>!r.off).map(r=>[r.code,r]));
 for(const g of volumeGroups(rows))changeVolume(draft,g,null);
 for(const item of saved){
  const r=lookup.get(item?.code);
  if(!r||r.unit!==item.unit||!volumeGroups([r]).length)throw Error('현재 포함 업무와 부서 연결, 신규 단가를 확인하세요. 저장할 때와 조건이 다릅니다.');
  if(!Number.isSafeInteger(item.units)||item.units<0||item.units>1e10)throw Error('저장된 대수를 확인하세요.');
  (draft.edits[r.code]??={}).units=item.units;
  lookup.delete(r.code);
 }
 return draft;
}
