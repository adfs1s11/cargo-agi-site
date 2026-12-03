import {esc,openModal,todayStr} from '../core/utils.js';
import {inspectionResult} from '../core/vehicle-safety-policy.js';

const periodicNames=['청결','CI','도장','등화★','누유★','타이어★','부대★','안전용구★','반사','빗물','구조★','추락★','서류★'];
const complianceLabels={complete:'누락 없음 확인',insufficient:'이행 미흡',unknown:'미확인'};
const mark=value=>value==='O'?'○':value||'';
export function reportSheets(equipment,documents,month,vehicle='',asOf=todayStr()){
 if(!/^20\d\d-(0[1-9]|1[0-2])$/.test(month))throw Error('기준 연월을 확인하세요.');
 const quarter=Math.floor((Number(month.slice(5))-1)/3);
 const months=Array.from({length:3},(_,i)=>month.slice(0,5)+String(quarter*3+i+1).padStart(2,'0'));
 const records=documents.filter(d=>(!vehicle||d.vehicleId===vehicle)&&months.includes(d.date?.slice(0,7))&&d.date<=asOf);
 const fleet=new Map(equipment.filter(e=>!vehicle||e.id===vehicle).map(e=>[e.id,e]));
 const monthly=[['No','점검연월','운송사','차량번호','운전자','앞·뒷면 사진 제출','출입 중 점검 누락일수','이상(△·X) 건수','이행 판정','주요 이상내용·조치','확인일','확인자','점검일수','제출 횟수']];
 const detail=[['점검일','운송사','차량번호','점검자','작성 경로','접수번호','항목','핵심','결과','이상내용·조치']];
 const periodic=[['No','운송사','차종','차량번호','피견인번호','운전자','점검일','점검자',...periodicNames,'★X 건수','일반 지적','점검 판정','유효기한','PDI 출입 검토','시정기한','직전 3개월 일일점검 이행','지적내용 / 비고']];
 const byMonth=new Map(),byVehicle=new Map(),reportedMonths=new Set();
 for(const doc of records.filter(d=>['daily','periodic'].includes(d.kind)&&d.status==='submitted').sort((a,b)=>a.date.localeCompare(b.date)||String(a.createdAt).localeCompare(String(b.createdAt))||String(a.id).localeCompare(String(b.id)))){
  if(!fleet.has(doc.vehicleId))fleet.set(doc.vehicleId,{id:doc.vehicleId,plateNo:doc.plateNo,company:doc.company});
  const eq=fleet.get(doc.vehicleId);
  if(doc.kind==='periodic'){byVehicle.set(doc.vehicleId,doc);continue;}
  const m=doc.date.slice(0,7),id=JSON.stringify([m,doc.vehicleId,doc.driverId||doc.inspector]);
  const entry=byMonth.get(id)||{m,eq,doc,days:new Set(),count:0,issues:[]};entry.days.add(doc.date);entry.count++;
  for(const item of doc.items||[]){
   const a=doc.answers?.[item.id]||{};detail.push([doc.date,doc.company||eq.company,doc.plateNo,doc.inspector,doc.source==='driverApp'?'기사 앱':'기존 웹 기록',doc.id,item.label,item.critical?'★':'',mark(a.value),a.note||'']);
   if(['△','X'].includes(a.value))entry.issues.push(doc.date+' '+item.label+' '+mark(a.value)+' '+(a.note||''));
  }
  byMonth.set(id,entry);reportedMonths.add(JSON.stringify([doc.vehicleId,m]));
 }
 for(const eq of fleet.values())for(const m of months){
  if(m>asOf.slice(0,7)||reportedMonths.has(JSON.stringify([eq.id,m])))continue;
  monthly.push([monthly.length,m,eq.company,eq.plateNo,'','','','','제출 기록 없음','','','',0,0]);
 }
 for(const e of byMonth.values())monthly.push([monthly.length,e.m,e.doc.company||e.eq.company,e.doc.plateNo,e.doc.inspector,'','',e.issues.length,'확인 필요',e.issues.join('\n').slice(0,32000),'','',e.days.size,e.count]);
 for(const [id,eq] of fleet){
  const doc=byVehicle.get(id),items=doc?.items||[],answers=doc?.answers||{};
  const checks=Array.from({length:13},(_,i)=>answers['p'+(i+1)]?.value);
  const result=inspectionResult(items,answers,{periodic:true,compliance:doc?.compliance});
  const incomplete=checks.some(v=>!['O','△','X'].includes(v))||items.length!==13;
  const label=!doc?'미실시':result.critical.length?'불합격':incomplete?'점검미완료':result.outcome==='pass'?'합격':'조건부합격';
  const overdue=doc?.validUntil&&doc.validUntil<asOf;
  const pastDue=label==='조건부합격'&&doc.conditionDue&&doc.conditionDue<asOf;
  const gate=eq.vehicleSafetyHold?.active?'안전 보류':overdue?'기한 만료':pastDue?'시정기한 경과':label==='합격'||label==='조건부합격'?'SDS 출입 판정 확인':'출입제한 대상';
  const notes=items.filter(i=>['△','X'].includes(answers[i.id]?.value)).map(i=>i.label+' '+mark(answers[i.id].value)+' '+(answers[i.id].note||''));
  periodic.push([periodic.length,doc?.company||eq.company,doc?.vehicleSnapshot?.structure||eq.structure,doc?.plateNo||eq.plateNo,(doc?doc.vehicleSnapshot?.trailerPlateNo:eq.trailerPlateNo)||'',(doc?doc.vehicleSnapshot?.driverName:eq.driverName)||'',doc?.date||'',doc?.inspector||'',...checks.map(mark),doc?result.critical.length:'',doc?result.abnormal.length-result.critical.length+(doc.compliance==='complete'?0:1):'',label,doc?.validUntil||'',gate,doc?.conditionDue||'',doc?(complianceLabels[doc.compliance]||'미확인'):'',notes.join('\n')]);
 }
 return {'양식1-2_일일점검취합':monthly,'양식3_점검결과종합':periodic,'일일점검 상세':detail,'집계 기준':[['대상 기간',months[0]+' ~ '+months[2]],['조회 기준일',asOf],['분기 대상',vehicle?'선택한 차량':'등록 차량 및 해당 분기에 제출된 점검 차량. PDI 적용 대상은 담당자 확인.'],['일일점검','제출 기록만 집계. 점검일수는 같은 차량·기사의 같은 날짜를 한 번 계산하며 이상 건수는 제출별 이상 항목 수입니다.'],['월말 확인','사진과 출입 기록 대조 후 담당자가 사진 제출, 누락일수, 이행 판정, 확인일·확인자를 기입하세요. 제출 기록만으로 누락일수를 산정할 수 없습니다.'],['정기점검','해당 분기에 제출한 최신 점검을 표시하며 초안과 계획서는 제외합니다. PDI 최종 출입 판정은 SDS가 확인합니다.']]};
}
export function openInspectionReport({equipment,docs,vehicle}){
 openModal({title:'월간·분기 점검결과',body:'<label>조회할 분기의 기준 연월<input class="input" type="month" name="month" value="'+todayStr().slice(0,7)+'"></label><label>차량<select name="vehicle" class="select"><option value="">전체 등록 차량</option>'+equipment.map(e=>'<option value="'+esc(e.id)+'" '+(vehicle===e.id?'selected':'')+'>'+esc(e.plateNo)+'</option>').join('')+'</select></label><p role="status"></p><p>엑셀에는 월별 일일점검 취합, 분기 정기점검 결과, 일일 항목별 기록이 포함됩니다.</p>',foot:'<button class="btn btn-ghost" data-close>닫기</button><button class="btn btn-primary" data-download>점검결과 엑셀 다운로드</button>',onMount(el){
  const month=el.querySelector('[name=month]'),car=el.querySelector('[name=vehicle]'),msg=el.querySelector('[role=status]'),button=el.querySelector('[data-download]');
  const build=()=>reportSheets(equipment,docs,month.value,car.value);
  const preview=()=>{try{const sheets=build(),rows=sheets['양식3_점검결과종합'].slice(1);msg.textContent='일일점검 차량·기사 월별 '+(sheets['양식1-2_일일점검취합'].length-1)+'행 · 분기 정기점검 제출 '+rows.filter(r=>r[6]).length+'대 / 조회 대상 '+rows.length+'대';button.disabled=false;}catch(e){msg.textContent=e.message;button.disabled=true;}};
  month.onchange=car.onchange=preview;preview();button.onclick=()=>{
   const book=XLSX.utils.book_new();
   for(const [name,rows] of Object.entries(build())){
    const sheet=XLSX.utils.aoa_to_sheet(rows);
    sheet['!cols']=rows[0].map(label=>({wch:Math.min(38,Math.max(12,label.length*2+2))}));
    sheet['!autofilter']={ref:sheet['!ref']};
    XLSX.utils.book_append_sheet(book,sheet,name);
   }
   XLSX.writeFile(book,'안전점검결과_'+month.value+'.xlsx');
  };
 }});
}
