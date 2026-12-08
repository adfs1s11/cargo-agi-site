import {normalizePlate,uid} from './utils.js';
export function affiliation(row){return String(row?.company??row?.affiliation??row?.sourceRoster?.affiliation??'').trim();}
export function recordChanges(previous,row,fields,meta={}){
 const entries=fields.filter(([,a,b])=>String(a??'')!==String(b??'')).map(([label,a,b])=>({
   id:uid('change'),label,before:String(a??''),after:String(b??''),recordedAt:row.updatedAt,
   effectiveDate:meta.effectiveDate||'',reason:meta.reason||'',actor:meta.actor||''
 }));
 if(entries.length)row.changeHistory=[...(previous?.changeHistory||[]),...entries];
}
export function phoneChangeFields(previous,row){
 const digits=v=>String(v||'').replace(/\D/g,'');
 const old=digits(previous?.phone),next=digits(row.phone);
 if(!previous||old===next)return [];
 const tail=v=>v?'끝 '+v.slice(-4):'미등록';
 return [['휴대폰 번호',tail(old),tail(next)+(old.slice(-4)===next.slice(-4)?' (번호 변경)':'')]];
}
export function validateIdentity(record,drivers){
 const name=s=>String(s||'').normalize('NFC').replace(/\s/g,'').toLowerCase();
 const others=drivers.filter(d=>d.id!==record.id&&name(d.name)===name(record.name));
 if(!others.length)return;
 const phone=s=>String(s||'').replace(/\D/g,'');
 if(!/^01[016789]\d{7,8}$/.test(phone(record.phone))||others.some(d=>phone(d.phone)===phone(record.phone)))throw Error('동명이인은 서로 다른 휴대폰 번호로 구분해 등록하세요.');
}
export function prepareEquipmentChange(previous,row,values,meta){
 if(values.equipment.some(e=>e.id!==row.id&&normalizePlate(e.plateNo)===row.plateNo))throw Error('이미 등록된 차량번호입니다. 기존 장비와 대조하세요.');
 if(previous?.replacesEquipmentId&&previous.replacesEquipmentId!==row.replacesEquipmentId)throw Error('연결된 대체 전 장비는 변경할 수 없습니다.');
 if(previous?.retiredKind&&previous.retiredKind!==row.retiredKind)throw Error('종료한 장비의 처리 구분을 확인하세요.');
 if(previous?.retiredKind&&(!row.retiredKind||row.driverId||row.status!=='idle'))throw Error('매각·대폐차 종료 장비입니다. 새 장비는 별도로 등록하세요.');
 if(row.retiredKind&&(row.driverId||row.status!=='idle'))throw Error('매각·대폐차 종료 시 배정 기사를 미배정으로, 상태를 휴차로 선택하세요.');
 if(previous?.equipmentSafety?.structureWatch==='중점 관리'&&!row.equipmentSafety?.structureWatch)throw Error('중점 관리를 해제하려면 조치 확인과 근거를 입력하세요.');
 if(row.retiredKind&&!['매각','대폐차'].includes(row.retiredKind))throw Error('운영 종료 구분을 확인하세요.');
 const plateChanged=previous&&normalizePlate(previous.plateNo)!==row.plateNo;
 if((plateChanged||previous?.retiredKind!==row.retiredKind&&row.retiredKind)&&(!meta.reason?.trim()||!meta.effectiveDate))throw Error('변경일과 사유를 입력하세요.');
 recordChanges(previous,row,[
 ['차량번호',previous?.plateNo,row.plateNo],['운영 종료',previous?.retiredKind,row.retiredKind],
 ['구조 중점 점검',previous?.equipmentSafety?.structureWatch,row.equipmentSafety?.structureWatch],
 ['점검 부위·근거',previous?.equipmentSafety?.structureNote,row.equipmentSafety?.structureNote],
 ['대체 전 장비',previous?.replacesEquipmentId,row.replacesEquipmentId],
 ['장비 구조',previous?.structure,row.structure],['적재 대수',previous?.capacity,row.capacity],['운행 상태',previous?.status,row.status]
 ],meta);
 if(row.replacesEquipmentId&&row.replacesEquipmentId!==previous?.replacesEquipmentId){
  const old=values.equipment.find(e=>e.id===row.replacesEquipmentId);
  if(!old||old.id===row.id||old.retiredKind!=='대폐차'||values.equipment.some(e=>e.id!==row.id&&e.replacesEquipmentId===old.id))throw Error('대체 전 장비는 대폐차 종료 후 새 장비 한 대에만 연결할 수 있습니다.');
 }
}
