import {canOpenPage} from '../../core/workspace-access.js';
import {workspaceProfile,supabaseMode} from '../../core/supabase-session.js';
import {truckDesk} from '../truck-desk.js';
import {matchMany} from '../../core/multi-search.js';
import {arrivalControls,arrivalFilter,matchesArrival,brandLabel} from '../../../../truck-customer/view.js';
import {defaults,readDetail,detailHeaders} from '../volvo-detail.js';
import {voyages,review} from '../volvo-panel.js';
import {protectedTruck,manageContacts,issueDashboard,scopeLabel} from './truck-accounts.js';
const expiryFormat=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'long',timeStyle:'short'});
function expiryLabel(value){const date=new Date(value);return value&&Number.isFinite(date.getTime())?expiryFormat.format(date):'확인 필요';}
import {STAGES,displayStages,truckImportTable,stageHeaders,parseStages,pendingStages,applyTruckPlan,truckKey} from '../truck-stages.js';
import {sharedCall,sharedSession} from '../../core/shared-auth.js';
import {esc,openModal,exportXlsx,toast,todayStr} from '../../core/utils.js';
const fields=[['brand','브랜드'],['customer','거래처'],['vin','VIN'],['bl','B/L번호'],['contract','계약번호'],['model','차종'],['vessel','선박명'],['voyage','항차'],['port','입항지'],['eta','입항예정일'],['origin','출발지'],['destination','도착지'],['note','내부메모']];
const stages=STAGES;
const stageViews=[
 ['active','진행 중 전체'],['arrival','입항·하역 대기'],['inspection','검수 대기'],
 ['transport','운송 대기'],['pool','공동 배차'],['destination','운송 중'],['unknown','실기사 미확인'],['skipped','도착 생략'],['complete','도착 완료'],['all','전체 이력']
];
function workStage(steps){
 if(steps.도착)return steps.도착.skipped?'skipped':'complete';
 if(steps.운송)return 'destination';
 if(steps.검수)return 'transport';
 if(steps['입항·하역'])return 'inspection';
 return 'arrival';
}
const safe=v=>/^[=+@\-\t\r]/.test(String(v||''))?"'"+v:v;
export default async function renderTrucks(view,{params}={}){
 const brand=params?.get('brand')==='Volvo'?'Volvo':'Mercedes-Benz';
 let rows=[],grants=[],selected=new Set(),stageView='all',filtered=[],busy=false;
 view.innerHTML=`<div class="card card-pad layout-padding-24px-a859f9"><div class="row"><h2>${brandLabel(brand)} 트럭 운송</h2>${sharedSession()?.role==='admin'?'<a id="truck-accounts" class="btn btn-primary" href="#/truck-accounts">고객 담당자 계정 관리</a>':''}<button type="button" class="btn btn-primary" data-crew-accounts hidden>상용트럭 기사 계정</button><a href="./truck-driver/" class="btn" target="_blank" rel="noopener noreferrer">상용트럭 기사 앱 ↗</a></div><p data-crew-note role="status"></p><p>출발·도착 시각은 저장 시 자동 기록됩니다. 바코드 없이도 아래에서 체크할 수 있습니다.</p><div class="row layout-gap-10px-010670"><label>브랜드 <select class="select layout-width-auto-75d5f7" id="truck-brand"><option value="Mercedes-Benz">벤츠</option><option value="Volvo">볼보</option></select></label>${arrivalControls('truck-')}<input class="input layout-width-270px-61ceac" id="truck-search" placeholder="VIN·기사·B/L·계약·고객·선박 검색"><button class="btn" id="truck-clear">조건 초기화</button><button class="btn" id="truck-refresh">새로고침</button><button class="btn btn-primary" id="truck-add">신규 등록</button><button class="btn" id="truck-template">업로드 양식</button><label class="btn">목록 업로드<input id="truck-file" type="file" accept=".xlsx,.xls,.csv" hidden></label><button class="btn" id="truck-export">조회 목록 다운로드</button><button class="btn" id="truck-stage">선택 단계 처리</button><button class="btn" id="truck-link">담당자 대시보드 발급</button></div><div class="toolbar"><button class="btn btn-primary" data-motion="depart">선택 차량 출발 체크</button><button class="btn" data-motion="arrive">선택 차량 도착 확인</button><button class="btn" data-motion="identify">실기사 기록</button></div><section id="volvo-groups"></section><div class="row" id="truck-stage-views" role="group" aria-label="단계별 조회" data-ui-layout="layout-gap-6px-4adecb"></div><p data-ui-layout="layout-margin-18px-0-c9e878" id="truck-message" role="status"></p><div data-ui-layout="layout-overflow-auto-e2c857" id="truck-table"></div><h3 data-ui-layout="layout-margin-top-24px-66d8b5">발급한 고객 링크</h3><div id="truck-grants"></div></div>`;
 const $=id=>view.querySelector('#'+id);const permitted=v=>!supabaseMode()||canOpenPage(workspaceProfile()?.role,v==='Volvo'?'commercial-volvo':'commercial-trucks');
 for(const o of [...$('truck-brand').options])if(!permitted(o.value))o.remove();
 if(!brand||!permitted(brand))throw Error('상용트럭 메뉴 권한을 확인하세요.');
 $('truck-brand').value=brand;
 const crew=truckDesk(view,load);
 const arrivals=arrivalFilter(view,'truck-',()=>{selected.clear();draw();});
 view.querySelectorAll('[data-motion]').forEach(b=>b.onclick=()=>{if(!busy)crew.report(b.dataset.motion,filtered.filter(r=>selected.has(r.id)));});
 async function load(){if(busy)return;busy=true;$('truck-message').textContent='공용 상용트럭 원장을 조회하고 있습니다…';try{const [data]=await Promise.all([sharedCall('truck.list'),crew.refresh()]);if(!view.isConnected)return;rows=data.rows.filter(r=>r.brand===brand);grants=data.grants.filter(g=>g.brand===brand);
 arrivals.update(rows);selected.clear();draw();return true;}catch(e){$('truck-message').textContent=e.message+' (상용트럭 서버 배포 여부를 확인하세요.)';}finally{busy=false;}}
 function draw(){const q=$('truck-search').value.trim().toLowerCase();
 const volvo=brand==='Volvo';
 if($('truck-accounts'))$('truck-accounts').href='#/truck-accounts?brand='+brand;
 $('truck-template').textContent=volvo?'볼보 이동리스트 양식':'업로드 양식';
 $('truck-search').placeholder=volvo?'VIN·기사·차대번호·선명·항차 검색':'VIN·기사·B/L·계약·고객·선명·항차 검색';
 const host=$('volvo-groups');
 host.hidden=!volvo;
 const arrival=arrivals.read();
 const byArrival=rows.filter(r=>matchesArrival(r,arrival));
 if(volvo)voyages(host,byArrival,g=>review({rows:g.rows,skipped:[]},saveVolvo,true));
 const candidates=byArrival.filter(r=>!q||matchMany([crew.details(r).name,...fields.map(([k])=>r[k])].join(' '),q));
 const counts=Object.fromEntries(stageViews.map(([key])=>[key,0]));
 const steps=new Map();filtered=[];
 for(const row of candidates){
  const progress=displayStages(row),d=crew.details(row);
  const key=d.end?'complete':d.moving?'destination':workStage(progress);steps.set(row.id,progress);
  if(d.waiting)counts.pool++;
  if(d.unknown)counts.unknown++;
  if((stageView==='pool'&&d.waiting)||(stageView==='unknown'&&d.unknown))filtered.push(row);
  counts[key]++;counts.all++;
  if(key!=='complete')counts.active++;
  if(stageView===key||stageView==='all'||(stageView==='active'&&key!=='complete'))filtered.push(row);
 }
 const tabs=$('truck-stage-views');
 tabs.innerHTML=stageViews.map(([key,label])=>`<button type="button" class="btn btn-sm ${stageView===key?'btn-primary':''}" data-truck-view="${key}" aria-pressed="${stageView===key}">${label} · ${counts[key]}대</button>`).join('');
 tabs.onclick=e=>{const btn=e.target.closest('[data-truck-view]');if(!btn||btn.dataset.truckView===stageView)return;stageView=btn.dataset.truckView;selected.clear();draw();tabs.querySelector('[aria-pressed="true"]').focus();};
 $('truck-message').textContent=`조회 ${filtered.length}대 · 선택 ${selected.size}대`;$('truck-table').innerHTML=`<table class="data layout-width-100--b600d0"><thead><tr><th><input type="checkbox" id="truck-all" aria-label="조회 목록 전체 선택"></th><th>거래처 / VIN</th><th>B/L / ${volvo?'차대번호':'계약'}</th><th>운행 상태 · 실기사</th><th>선명 / 항차 / 입항예정</th><th>구간</th>${stages.map(s=>`<th>${s}</th>`).join('')}<th>관리</th></tr></thead><tbody>${filtered.map(r=>`<tr><td><input type="checkbox" data-id="${esc(r.id)}" ${selected.has(r.id)?'checked':''} aria-label="${esc(r.vin)} 선택"></td><td>${esc(r.customer)}<br>${esc(r.vin)}<br>${esc(r.model)}</td><td>${esc(r.bl)}<br>${esc(r.contract)}<br><button type="button" class="btn btn-sm" data-bl-edit="${esc(r.id)}">B/L 수정</button></td><td>${crew.cell(r)}</td><td>${esc(r.vessel||'선명 미입력')}<br>${esc(r.voyage||'항차 미정')}<br>${esc(r.eta)}</td><td>${esc(r.origin)} → ${esc(r.destination)}</td>${stages.map(s=>`<td>${steps.get(r.id)[s]?esc(steps.get(r.id)[s].date)+'<br>'+(steps.get(r.id)[s].skipped?'생략':s==='운송'?'출발':'완료'):(s==='운송'&&crew.details(r).start?'출발':s==='도착'&&crew.details(r).end?'완료':'대기')}</td>`).join('')}<td><button class="btn btn-sm" data-stage-row="${esc(r.id)}">입항·검수</button><button class="btn btn-sm" data-edit="${esc(r.id)}">상세·수정</button></td></tr>`).join('')||`<tr><td colspan="${stages.length+7}">이 조건에 해당하는 차량이 없습니다.</td></tr>`}</tbody></table>`;
 crew.bind(filtered);
 const all=$('truck-all');
 function selection(){
  all.checked=filtered.length>0&&filtered.every(r=>selected.has(r.id));
  all.indeterminate=!all.checked&&filtered.some(r=>selected.has(r.id));
  $('truck-message').textContent=`조회 ${filtered.length}대 · 선택 ${selected.size}대`;
 }
 selection();all.onchange=()=>{view.querySelectorAll('input[data-id]').forEach(el=>{el.checked=all.checked;all.checked?selected.add(el.dataset.id):selected.delete(el.dataset.id);});selection();};view.querySelectorAll('[data-id]').forEach(el=>el.onchange=()=>{el.checked?selected.add(el.dataset.id):selected.delete(el.dataset.id);selection();});view.querySelectorAll('[data-edit]').forEach(el=>el.onclick=()=>edit(rows.find(r=>r.id===el.dataset.edit)));
 view.querySelectorAll('[data-stage-row]').forEach(el=>el.onclick=()=>stageEditor([rows.find(r=>r.id===el.dataset.stageRow)]));
 $('truck-grants').innerHTML=grants.filter(g=>g.brand===brand).map(g=>`<p>${esc(g.customer)} · ${esc(scopeLabel(g,rows))} · 만료 ${esc(expiryLabel(g.expiresAt))} ${g.revokedAt?'회수됨':`<button class="btn btn-sm" data-link="${esc(g.id)}">링크 보기</button> ${protectedTruck(g)&&sharedSession()?.role==='admin'?'<button class="btn btn-sm btn-primary" data-contacts="'+esc(g.id)+'">담당자 계정</button>':''} <button class="btn btn-sm" data-revoke="${esc(g.id)}">회수</button>`}</p>`).join('')||'발급된 링크가 없습니다.';
 view.querySelectorAll('[data-contacts]').forEach(el=>el.onclick=()=>run(()=>manageContacts(grants.find(g=>g.id===el.dataset.contacts))));
 view.querySelectorAll('[data-link]').forEach(el=>el.onclick=()=>run(async()=>showLink(await sharedCall('truck.link.get',{id:el.dataset.link}))));view.querySelectorAll('[data-revoke]').forEach(el=>el.onclick=()=>{if(confirm('이 링크의 고객 조회를 중단할까요?'))run(async()=>{await sharedCall('truck.link.revoke',{id:el.dataset.revoke});await load();});});}
 async function run(fn){try{await fn();}catch(e){toast(e.message,'error');}}
 function showLink(g){const url=new URL('truck-customer/',location.href.split('#')[0]);const guarded=protectedTruck(g);url.hash=new URLSearchParams(guarded?{scope:g.id}:{id:g.id,token:g.token}).toString();openModal({title:'상용트럭 고객 조회 링크',body:`<p>${guarded?'등록된 담당자가 문자 인증 후 같은 거래처·브랜드의 전 항차와 이후 등록 차량을 조회합니다.':'지정한 차량의 단계·VIN·B/L·계약 정보를 조회합니다.'} 내부메모와 금액은 제공하지 않습니다.</p><textarea data-ui-layout="layout-width-100--b7aa1e" rows="4" readonly aria-label="고객 링크">${esc(url.href)}</textarea><p>만료 ${esc(expiryLabel(g.expiresAt))}</p><button class="btn btn-primary" data-copy>링크 복사</button> ${guarded&&sharedSession()?.role==='admin'?'<button class="btn btn-primary" data-register>담당자 계정 설정</button>':''}`,onMount(el,close){const reg=el.querySelector("[data-register]");if(reg)reg.onclick=()=>{close();run(()=>manageContacts(g));};el.querySelector("[data-copy]").onclick=async()=>{try{await navigator.clipboard.writeText(url.href);toast("링크를 복사했습니다.");}catch{el.querySelector("textarea").select();toast("선택된 링크를 복사하세요.");}};}});}
 async function saveVolvo(items){
  await sharedCall('truck.save',{rows:items});arrivals.reset();stageView='all';$('truck-search').value='';await load();toast(items.length+'대 저장 완료');
 }
 function edit(old){
 const v=brand==='Volvo',route=(old?.origin||defaults.origin).split(' → ');
 const columns=v?fields.flatMap(([k,l])=>k==='origin'?[[k,l],['via','경유지 (선택)']]:[[k,k==='contract'?'차대번호':l]]):fields;
 openModal({title:old?'상용트럭 상세·수정':'상용트럭 신규 등록',body:`<form id="truck-form"><div data-ui-layout="layout-display-grid-28fe69">${columns.map(([k,label])=>`<label>${label}${k==='bl'&&old?' (목록의 B/L 수정 이용)':''}${['customer','vin','bl','contract'].includes(k)?' *':''}<input class="input layout-width-100--b7aa1e" name="${k}" value="${esc(v&&k==='origin'?route[0]:v&&k==='via'?route.slice(1).join(' → '):old?.[k]??(k==='brand'?brand:v&&!old?defaults[k]||'':''))}" ${k==='brand'||old&&['customer','vin','bl','contract'].includes(k)?'readonly':''} ${k==='eta'?'type="date"':''} maxlength="500" ${(['customer','vin','bl','contract'].includes(k)||v&&['origin','destination','vessel','eta'].includes(k))?'required':''}></label>`).join('')}</div><button class="btn btn-primary" type="submit">저장</button><p role="status"></p></form>${old?`<details><summary>처리·변경 이력 (${old.history.length}건)</summary>${old.history.map(h=>`<p>${esc(h.at)} · ${esc(h.actor)} · ${esc(h.stage||h.action)} · ${esc(h.reason)}</p>`).join('')}</details>`:''}`,onMount:(el,close)=>{el.querySelector('form').onsubmit=async e=>{e.preventDefault();const button=el.querySelector('.modal-body button');button.disabled=true;try{const item=Object.fromEntries(new FormData(e.target));
 if(v){
  if(!item.origin.trim()||!item.destination.trim()||!item.vessel.trim())throw Error('선명과 운송 구간을 입력하세요.');
  item.origin=[item.origin.trim(),item.via.trim()].filter(Boolean).join(' → ');delete item.via;
  if(!old&&rows.some(r=>r.brand===brand&&r.vin===item.vin.toUpperCase().replace(/\s/g,'')))throw Error('이미 등록된 VIN입니다.');
  arrivals.reset();
 }
 await sharedCall('truck.save',{rows:[{...item,id:old?.id,revision:old?.revision}]});close();await load();}catch(err){el.querySelector('[role=status]').textContent=err.message;}finally{button.disabled=false;}};}});}
 $('truck-add').onclick=()=>edit();$('truck-refresh').onclick=load;$('truck-brand').onchange=()=>{
  const next=$('truck-brand').value;
  $('truck-brand').value=brand;
  if(next!==brand&&permitted(next))location.hash=next==='Volvo'?'#/commercial-volvo':'#/commercial-trucks';
 };
 $('truck-clear').onclick=()=>{arrivals.reset();stageView='all';$('truck-search').value='';selected.clear();draw();};
 $('truck-search').oninput=()=>{selected.clear();draw();};
 const uploadHeaders=fields.map(([,l])=>l).concat(stageHeaders);
 $('truck-template').onclick=()=>brand==='Volvo'?exportXlsx({Detail:[detailHeaders],작성안내:[['Detail 시트 · 1행 머리글, 2행부터 차량별 입력'],['ETA는 입항예정일입니다. 항차는 업로드 시 입력하거나 마지막 열에 항차를 추가하세요.'],['필수 · Vessel Name, ETA, 차대번호, VIN Number, Model, BL No'],['경로 · 평택항 → 평택 PDI. 기존 차량은 유지됩니다.']]},'볼보차량이동리스트.xlsx'):exportXlsx({'상용트럭':[uploadHeaders.slice(0,-6)],'작성안내':[['항목','작성 기준'],['단계별 처리','완료 / 생략 / 대기. 해당 단계명(예: 입항·하역)도 완료로 인식. 빈칸은 변경하지 않음'],['단계별 일','YYYY-MM-DD. 완료·생략 시 필수'],['단계별 사유','생략 시 필수'],['처리 순서','입항·하역 → 검수. 출발과 도착은 운행 화면에서만 기록합니다'],['기존 차량','브랜드·VIN·B/L·계약 일치 시 미처리 단계만 추가. 기존 기본정보·완료 단계는 유지'],['중단 시','일부 단계가 저장될 수 있음. 새로고침 후 같은 파일로 재확인하면 저장된 단계는 건너뜀']]},'상용트럭_단계포함_업로드양식.xlsx');
 const stamp=t=>t?new Date(Date.parse(t)+32400000).toISOString().slice(0,19).replace('T',' '):'';
 const tripExport=d=>[d.label,safe(d.name||''),stamp(d.start),stamp(d.end)];
 $('truck-export').onclick=()=>exportXlsx({'상용트럭':[uploadHeaders.map(h=>brand==='Volvo'&&h==='계약번호'?'차대번호':h).concat(['운행 상태','실기사','출발 시각(KST)','도착 시각(KST)']),...filtered.map(r=>fields.map(([k])=>safe(r[k]||'')).concat(stages.flatMap(s=>[displayStages(r)[s]?(displayStages(r)[s].skipped?'생략':s==='운송'?'출발':'완료'):'대기',displayStages(r)[s]?.date||'',safe(displayStages(r)[s]?.reason||'')])).concat(tripExport(crew.details(r))))]},'상용트럭_조회목록.xlsx');
 async function savePlan(plans,el,close){const button=el.querySelector('button[type=submit]'),message=el.querySelector('[role=status]');button.disabled=true;try{await applyTruckPlan(sharedCall,plans,text=>message.textContent=text);close();await load();toast('선택한 단계 저장 완료');}catch(err){message.textContent=err.message+' 일부 단계가 이미 저장됐을 수 있습니다. 창을 닫고 새로고침 후 다시 확인하세요.';await load();}finally{button.disabled=false;}}
 function stageEditor(chosen){if(!chosen.length)return toast('처리할 차량을 선택하세요.');openModal({title:`${chosen.length}대 단계 체크·저장`,body:`<p>입항·하역과 검수만 처리합니다. 운송은 목록에서 출발 체크와 도착 확인을 사용하세요.</p><form><table class="data"><thead><tr><th>선택 / 단계</th><th>처리일</th><th>생략</th><th>메모 / 생략 사유</th></tr></thead><tbody>${stages.slice(0,2).map((s,i)=>{const done=chosen.length===1&&displayStages(chosen[0])[s];return `<tr><td><label><input type="checkbox" name="step-${i}" ${done?'checked disabled':''}>${s}${done?' (저장됨)':''}</label></td><td><input aria-label="${s} 처리일" type="date" name="date-${i}" value="${esc(done?.date||todayStr())}" ${done?'disabled':''}></td><td><input aria-label="${s} 생략" type="checkbox" name="skip-${i}" ${done?.skipped?'checked':''} ${done?'disabled':''}></td><td><input aria-label="${s} 사유" name="reason-${i}" maxlength="500" value="${esc(done?.reason||'')}" ${done?'disabled':''}></td></tr>`;}).join('')}</tbody></table><p>여러 단계를 저장하는 중 오류가 나면 완료된 단계는 유지됩니다. 재시도 전 현황을 확인하세요.</p><button class="btn btn-primary" type="submit">체크한 단계 저장</button><p role="status"></p></form>`,onMount:(el,close)=>{el.querySelector('form').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target),wanted={};stages.slice(0,2).forEach((s,i)=>{if(f.has('step-'+i))wanted[s]={date:f.get('date-'+i),skipped:f.has('skip-'+i),reason:f.get('reason-'+i)};});try{if(!Object.keys(wanted).length)throw Error('새로 처리할 단계를 체크하세요.');const plans=chosen.map(row=>({row,stages:pendingStages(row,wanted)}));await savePlan(plans,el,close);}catch(err){el.querySelector('[role=status]').textContent=err.message;}};}});}
 $('truck-stage').textContent='입항·하역 및 검수';$('truck-stage').onclick=()=>stageEditor(rows.filter(r=>selected.has(r.id)));
 $('truck-file').onchange=async e=>{const file=e.target.files[0];e.target.value='';if(!file)return;await run(async()=>{if(file.size>10*1024*1024)throw Error('파일은 10MB 이내로 선택하세요.');if(!window.XLSX)throw Error('엑셀 기능을 불러오지 못했습니다. 새로고침하세요.');const target=brand;if(!await load())throw Error('기존 차량 조회 후 다시 시도하세요.');const csv=/\.csv$/i.test(file.name),wb=window.XLSX.read(csv?await file.text():await file.arrayBuffer(),{type:csv?'string':'array'});if(target!==brand)throw Error('브랜드가 변경됐습니다. 다시 선택하세요.');if(brand==='Volvo')return review(readDetail(window.XLSX,wb,rows),saveVolvo);const data=truckImportTable(window.XLSX,wb),headers=(data.shift()||[]).map(v=>String(v).trim()),errors=[],plans=[],seen=new Set(),existing=new Map(rows.map(r=>[truckKey(r),r]));for(const [,l] of fields.slice(0,5))if(!headers.includes(l))errors.push('필수 열 없음: '+l);if(new Set(headers).size!==headers.length)errors.push('중복된 열 이름이 있습니다.');data.forEach((values,i)=>{if(!values.some(v=>String(v).trim()))return;try{const row=Object.fromEntries(fields.map(([k,l])=>[k,String(values[headers.indexOf(l)]??'').trim()]));row.vin=row.vin.toUpperCase().replace(/\s/g,'');if(row.brand!==brand)throw Error('현재 브랜드와 다릅니다.');for(const k of ['customer','vin','bl','contract'])if(!row[k])throw Error(k+' 누락');if(!/^[A-HJ-NPR-Z0-9]{17}$/.test(row.vin))throw Error('VIN 17자리 확인');if(row.eta&&!/^20\d{2}-\d{2}-\d{2}$/.test(row.eta))throw Error('입항예정일 YYYY-MM-DD 형식 확인');const key=truckKey(row);if(seen.has(key))throw Error('파일 내 중복 차량');seen.add(key);const old=existing.get(key);if(old&&old.customer!==row.customer)throw Error('기존 차량의 거래처와 다릅니다.');if(values[headers.indexOf('운송처리')]==='출발')values[headers.indexOf('운송처리')]='완료';const wanted=parseStages(headers,values);const delta=pendingStages(old,wanted);if(delta.운송||delta.도착)throw Error('출발·도착 시각은 운행 화면에서 기록하세요.');plans.push({row,stages:wanted,existing:!!old});}catch(err){errors.push(`${i+2}행: ${err.message}`);}});const inputCount=data.filter(row=>row.some(v=>String(v).trim())).length;if(!inputCount||inputCount>500)errors.push('한 파일은 1~500행이어야 합니다.');const newCount=plans.filter(p=>!p.existing).length;openModal({title:'상용트럭 단계 업로드 미리보기',body:`<p>입력 ${inputCount}행 · 검증 통과 ${plans.length}행 · 오류 ${errors.length}건<br>신규 ${newCount}대 · 기존 ${plans.length-newCount}대. 기존 기본정보는 유지하고 미처리 단계만 추가합니다.</p><p>엑셀 날짜는 YYYY-MM-DD로 정리하며, 해당 단계명 입력은 완료로 표시합니다. 빈 단계는 변경하지 않습니다. 오류가 있으면 반영하지 않습니다.</p><div data-ui-layout="layout-max-height-280px-193432">${errors.length?errors.map(x=>`<p>${esc(x)}</p>`).join(''):plans.map(p=>`<p>${esc(p.row.vin)} · ${p.existing?'기존':'신규'} · ${Object.keys(p.stages).map(s=>esc(s+' '+p.stages[s].date+' '+(p.stages[s].skipped?'생략':'완료'))).join(' / ')||'단계 변경 없음'}</p>`).join('')}</div><form><button class="btn btn-primary" type="submit" ${errors.length?'disabled':''}>확인한 목록·단계 반영</button><p role="status"></p></form>`,onMount:(el,close)=>{el.querySelector('form').onsubmit=e=>{e.preventDefault();savePlan(plans,el,close);};}});});};
 $('truck-link').onclick=()=>{
  const customers=new Set(filtered.filter(r=>selected.has(r.id)).map(r=>r.customer));
  issueDashboard({brand,rows,customer:customers.size===1?[...customers][0]:'',onCreated:async g=>{showLink(g);await load();}});
 };
 await load();
}
