import {currentLoad,loadBands,loadLabel,loadRanges} from '../core/driver-load.js';
import {esc,icon,loadWorkbookLibrary,todayStr,toast} from '../core/utils.js';
import {workspaceProfile,workspaceSession,supabaseMode} from '../core/supabase-session.js';
import {canOpenPage} from '../core/workspace-access.js';
import {directoryDrivers} from '../core/driver-directory.js';
import {driverIdentity} from '../core/driver-master.js';
import {affiliation} from '../core/fleet-lifecycle.js';
import {registrationValues} from '../core/vehicle-registration.js';
import {equipmentStructure} from '../core/equipment-policy.js';
import {EQUIPMENT_STATUS} from '../core/equipment-management.js';
import {OPERATIONS} from '../core/operation-profile.js';
import {fleetClass} from '../core/fleet.js';

export function loadFilter(){
  return '<select class="select select-sm" id="f-load" aria-label="기사 적재 구분"><option value="">전체 기사 적재 구분</option>'+
    loadBands.map((v,i)=>'<option value="'+v+'">'+v+' · '+loadRanges[i]+'</option>').join('')+
    '<option value="pending">잠정 · 1~2회전</option><option value="none">미분류</option></select>';
}
export function matchesLoad(d,key){
  const h=currentLoad(d);
  if(!key)return true;
  if(key==='pending')return !!h?.provisional;
  return key==='none'?!h:h?.category===key;
}
export function loadTag(d){
  const h=currentLoad(d);
  return '<div class="small" title="기사별 배차 이력 기준 · 차량 제원과 별도">기사 적재 · <strong>'+esc(loadLabel(h))+'</strong></div>';
}
const rule='회전당 1~2대 세이프티로더, 3~5대 파비스, 6대 세미트레일러, 7대 이상 풀트레일러';
const policy='최근 10회전 이내에서 가장 잦은 구간을 적용합니다. 빈도가 같으면 최근 구간을, 마지막 3회전이 같은 구간이면 그 구간을 우선합니다. 전체 이력이 1~2회전이면 잠정으로 표시합니다.';
export function historyView(d){
  const h=currentLoad(d);
  const heading='<div class="section-head"><h3>기사 운행 이력 · 적재 구분</h3></div>';
  if(!h)return '<div class="section">'+heading+'<p class="small muted">미분류 · 기사별 적재 이력이 확인되지 않았습니다.</p></div>';
  const rows=(h.months||[]).map(m=>'<tr>'+[m.month,m.trips,m.units,...m.distribution,m.category].map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('');
  return `<div class="section" data-load-history>${heading}
    <strong>${esc(loadLabel(h))}</strong> · ${loadRanges[loadBands.indexOf(h.category)]} · 최근 ${esc(h.sample.trips)}회전 기준
    <p class="small">${esc(h.from)} ~ ${esc(h.to)} · 총 ${esc(h.trips)}회전 / ${esc(h.units)}대<br>마지막 배차 ${esc(h.last)} · ${esc(h.lastTurn)}회전 · ${esc(h.lastUnits)}대</p>
    <p class="small muted">기사별 배차 실적입니다. 등록 차량의 구조와 적재 대수는 별도로 관리합니다.</p>
    <div class="scroll-x"><table class="data"><thead><tr><th>운행월</th><th>회전</th><th>총 대수</th>${loadRanges.map(v=>'<th>'+v+'</th>').join('')}<th>월별 주요 구간</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="small muted">구간별 숫자는 해당 적재량으로 운행한 회전 수입니다.</p>
    <details><summary>적재 구분 기준</summary><p class="small">${rule}</p><p class="small">${policy}</p></details></div>`;
}
const allowed=page=>!supabaseMode()||canOpenPage(workspaceProfile()?.role,page);
export function downloadButton(page){
  const kind=page==='drivers'?'기사':'장비';
  return allowed(page)?`<button class="btn btn-ghost" type="button" id="fleet-all-download" title="검색과 필터를 해제하지 않고 ${kind} 전체 명부를 엑셀로 받습니다">${icon('download')} 전체 리스트 다운로드</button>`:'';
}
const org=r=>[OPERATIONS[r.operationProfile?.primary]||'',r.operationProfile?.team||'',(r.operationProfile?.preferred||[]).map(k=>OPERATIONS[k]||k).join(' / ')];
const status=d=>d.status==='active'?'활동':d.status==='inactive'?'비활동':d.status||'미입력';
const sort=(a,b)=>String(a||'').localeCompare(String(b||''),'ko',{numeric:true});
const phone=v=>{const digits=String(v||'').replace(/\D/g,'');return digits.length>=8?'***-****-'+digits.slice(-4):'';};
const orgHead=['주력 부서','운영 팀','지원 부서'];
export function makeRoster(page,state){
  if(page==='drivers'){
    const list=[['순번','기사명','소속회사',...orgHead,'기사 적재 구분','판정','기준 회전 수','최종 운행일','최근 회전 적재 대수','기간 회전 수','기간 운송 대수','집계 시작일','집계 종료일','상태','고용 유형','명부 차량번호','회사 용차 구분','연락처 끝 4자리','입사일']];
    const detail=[['순번','기사명','소속회사','운행월','회전 수','운송 대수',...loadRanges.map(r=>r+' 회전 수'),'월별 주요 구간']];
    const drivers=directoryDrivers(state.drivers).sort((a,b)=>sort(a.name,b.name)||sort(a.vehicleNo,b.vehicleNo));
    drivers.forEach((d,i)=>{
      const h=currentLoad(d),who=driverIdentity(d.name,affiliation(d)),id=[i+1,who.name,who.company];
      list.push([...id,...org(d),h?.category||'미분류',h?(h.provisional?'잠정':'이력 기준'):'이력 확인 필요',h?.sample?.trips,h?.last,h?.lastUnits,h?.trips,h?.units,h?.from,h?.to,status(d),d.type,d.vehicleNo,fleetClass(d,state.equipment,state.settings.fleet).label,phone(d.phone),d.joinedAt]);
      for(const m of h?.months||[])detail.push([...id,m.month,m.trips,m.units,...m.distribution,m.category]);
    });
    return {'기사 전체 명부':list,'기사 운행 이력':detail,'구분 기준':[['기사별 회전 적재량','기사 적재 구분'],...loadBands.map((v,i)=>[loadRanges[i],v]),['산정 기준','최근 10회전 이내 최빈 구간'],['동률','최근 구간 우선'],['최근 3회전 동일','해당 구간 우선'],['잠정','총 1~2회전'],['월별 주요 구간','해당 월 최빈 구간'],['차량 제원','기사 구분과 별도 관리']]};
  }
  if(page!=='equipment')throw Error('명부 종류를 확인하세요.');
  const list=[['순번','차량번호','운송사','소속 구분',...orgHead,'장비 구조','제작사','차명 / 원본 제원','연식','제작연월','등록 적재 대수','배정 기사','운행 상태','최초등록일','검사 만료일','보험 만료일','운영 종료 구분']];
  [...state.equipment].sort((a,b)=>sort(a.plateNo,b.plateNo)).forEach((e,i)=>{
    const v=registrationValues(e);
    list.push([i+1,e.plateNo,e.company??e.sourceRoster?.affiliation,e.ownership,...org(e),equipmentStructure(e),v.manufacturer,v.model,v.year||e.sourceRoster?.vehicleYear,v.manufacturedAt,Number(e.capacity)>0?Number(e.capacity):'',e.driverName,EQUIPMENT_STATUS[e.status]||e.status,v.firstRegisteredAt,v.inspectionExpiry,e.insuranceExpiry,e.retiredKind]);
  });
  return {'장비 전체 명부':list};
}
export function bindDownload(view,page,state){
  const btn=view.querySelector('#fleet-all-download');
  if(!btn)return;
  btn.onclick=async()=>{
    if(btn.disabled||!allowed(page))return;
    const session=workspaceSession()?.nonce;
    btn.disabled=true;
    try{
      const X=await loadWorkbookLibrary();
      if(!btn.isConnected||!allowed(page)||workspaceSession()?.nonce!==session)return;
      const sheets=makeRoster(page,state),wb=X.utils.book_new();
      for(const [name,rows] of Object.entries(sheets)){
        const ws=X.utils.aoa_to_sheet(rows.map(r=>r.map(v=>v==null?'':typeof v==='number'?v:String(v))));
        ws['!cols']=rows[0].map((_,i)=>({wch:Math.max(9,Math.min(56,...rows.map(r=>String(r[i]??'').replace(/[^ -~]/g,'aa').length+3)))}));
        if(rows.length>1)ws['!autofilter']={ref:ws['!ref']};
        X.utils.book_append_sheet(wb,ws,name);
      }
      const n=Object.values(sheets)[0].length-1;
      if(!n)return toast('다운로드할 명부가 없습니다.','warn');
      X.writeFile(wb,'M&M통운_'+(page==='drivers'?'기사':'장비')+'_전체명부_'+todayStr()+'.xlsx',{compression:true});
      toast('전체 명부 '+n+'건을 엑셀로 내보냈습니다.','success');
    }catch(e){toast(e.message||'명부 저장에 실패했습니다.','error');}
    finally{btn.disabled=false;}
  };
}
