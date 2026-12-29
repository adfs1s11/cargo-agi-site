import {mountKgmRegions} from '../kgm-regions.js';
import {listOrder} from '../column-order.js';
import {matchMany} from '../../core/multi-search.js';
import {state} from '../../core/data.js';
import {workspaceProfile,workspaceRpc} from '../../core/supabase-session.js';
import {ensureReferenceHistory} from '../../core/supabase-cloud.js';
import {REGIONS,REGION_STATES,mappingKey,buildRegionCandidates,mergeMappings,mappingSheet,parseMappingSheet} from '../../core/destination-regions.js';
import {loadRegionMappings,saveRegionMappings} from '../../core/destination-regions-store.js';
import {esc,nf,exportXlsx,readFile,openModal,confirmBox,todayStr} from '../../core/utils.js';
import {pageHead} from '../components.js';

function mountRegionReview(view,{getRows,getRevision,commit,editing,busy}) {
 const panel=view.querySelector('#region-review'), body=panel.querySelector('tbody');
 const search=panel.querySelector('input'),summary=panel.querySelector('[data-summary]'),status=panel.querySelector('[data-status]');
 const prev=panel.querySelector('[data-prev]'),next=panel.querySelector('[data-next]');
 const reload=panel.querySelector('[data-refresh]');
 const columnOrder=listOrder();
 let pending=[],stamp=null,mapVersion=null,page=0,incomplete=0,loading=false,loaded=false;
 let failure='',failures=0,retryAt=0,lastSuccess='';
 function controlState(){
   reload.disabled=loading||busy();
   reload.textContent=loading?'대조 중…':failure?'다시 조회':'목록 새로고침';
   panel.dataset.reviewState=loading?'loading':failure?'failed':'ready';
   panel.setAttribute('aria-busy',String(loading));
   prev.hidden=next.hidden=!loaded;
 }
 function draw(){
   if(!panel.isConnected)return;
   controlState();
   if(!loaded){
     summary.textContent=failure?'신규 도착지 건수 미확인':'운영 배차 대조 중…';
     panel.querySelector('[data-page]').textContent='';
     prev.disabled=next.disabled=true;
     body.innerHTML='<tr><td colspan="5">'+(failure?'조회가 완료되지 않았습니다. 다시 조회해 주세요.':'조회 중…')+'</td></tr>';
     return;
   }
   const registered=new Set(getRows().map(mappingKey));
   const active=pending.filter(r=>!registered.has(mappingKey(r))&&!registered.has(mappingKey({...r,customer:''})));
   const q=search.value.trim().toLowerCase();
   const shown=q?active.filter(r=>matchMany((r.customer+' '+r.destination).toLowerCase(), q)):active;
   const pages=Math.max(1,Math.ceil(shown.length/15));
   page=Math.min(page,pages-1);
   summary.textContent=`${failure?'이전 조회 · ':''}확인 필요 ${nf(active.length)}곳 · ${nf(active.reduce((n,r)=>n+r.records,0))}개 배차 기록${incomplete?' · 원본 입력 확인 '+nf(incomplete)+'행':''}`;
   panel.querySelector('[data-page]').textContent=`${page+1} / ${pages} · 검색 ${nf(shown.length)}곳`;
   prev.disabled=busy()||!page;next.disabled=busy()||page+1>=pages;
   const slice=columnOrder.rows(shown,r=>[r.customer,r.destination,r.records,r.latest]).slice(page*15,(page+1)*15);
   body.innerHTML=slice.map((r,i)=>`<tr><td>${esc(r.customer)}</td><td>${esc(r.destination)}</td><td>${nf(r.records)}</td><td>${esc(r.latest)}</td><td><button class="btn btn-sm btn-primary" data-pick="${i}">권역 지정</button></td></tr>`).join('')||`<tr><td colspan="5">${failure?'최신 목록을 확인하지 못했습니다.':q?'검색 결과가 없습니다.':'확인할 신규 도착지가 없습니다.'}</td></tr>`;
   columnOrder.bind(body,()=>{page=0;draw();});
   for(const b of body.querySelectorAll('[data-pick]')){
     b.disabled=busy()||!!failure;
     b.onclick=()=>open(slice[Number(b.dataset.pick)]);
   }
 }
 function open(row){
   editing(true);
   openModal({title:'도착 권역 지정',sub:row.customer+' · '+row.destination,onClose:()=>editing(false),
     body:`<form><label>도착 권역<select name="region" class="select" required><option value="">권역 선택</option>${REGIONS.filter(r=>r!=='기타/미확인').map(r=>`<option>${esc(r)}</option>`).join('')}</select></label><p role="alert"></p><button class="btn btn-primary" type="submit">권역 저장</button></form>`,
     onMount(el,close){const form=el.querySelector('form'),button=form.querySelector('button');form.onsubmit=async e=>{
       e.preventDefault();if(button.disabled)return;button.disabled=true;
       if(failure){form.querySelector('[role=alert]').textContent='창을 닫고 최신 배차를 다시 조회한 후 지정하세요.';return;}
       try{await commit(row,form.elements.region.value);close();draw();await refresh(true);}
       catch(error){form.querySelector('[role=alert]').textContent=error.message;button.disabled=false;}
     };}
   });
 }
 async function refresh(force=false){
   if(loading||!panel.isConnected||(!force&&(busy()||Date.now()<retryAt)))return;
   loading=true;
   controlState();
   if(force||failure)status.textContent=loaded?'기존 목록을 유지하며 최신 배차와 대조 중입니다.':'운영 배차에서 신규 도착지를 찾고 있습니다.';
   try{
     const data=await workspaceRpc('tms_destination_region_review',{p_known_dispatch:force?null:stamp,p_known_mapping:force?null:mapVersion},{timeoutMs:15000});
     if(!panel.isConnected)return;
     if(!data||!Number.isSafeInteger(data.mappingRevision)||!data.dispatchRevision||
        (data.unchanged&&(!loaded||data.dispatchRevision!==stamp||data.mappingRevision!==mapVersion)))throw Error('invalid review');
     if(!data.unchanged){
       if(!Array.isArray(data.pending)||data.pending.some(r=>!r||typeof r.customer!=='string'||typeof r.destination!=='string'||!Number.isSafeInteger(r.records)))throw Error('invalid review');
       pending=data.pending;incomplete=data.incomplete;stamp=data.dispatchRevision;mapVersion=data.mappingRevision;loaded=true;
     }
     lastSuccess=new Date().toLocaleTimeString('ko-KR',{timeZone:'Asia/Seoul',hour12:false});
     if(!data.unchanged||failure){failure='';draw();}
     failures=0;retryAt=0;
     status.classList.remove('text-amber');
     status.textContent=mapVersion!==getRevision()?'다른 직원이 전환표를 저장했습니다. 아래 서버 조회로 최신 등록 기준을 확인하세요.':'새 배차가 저장되면 자동으로 대조합니다.';
   }catch(error){
     if(!panel.isConnected)return;
     const denied=[401,403].includes(error?.status)||error?.code==='42501';
     const timeout=error?.code==='57014'||error?.name==='AbortError'||/timed?\s*out|시간\s*초과/i.test(error?.message||'');
     failure=denied?'직원 로그인과 도착지 관리 권한을 확인해 주세요.':timeout?'배차 대조 시간이 초과되었습니다.':'신규 도착지 조회를 완료하지 못했습니다.';
     if(denied){pending=[];loaded=false;stamp=mapVersion=null;}
     const delay=Math.min(120,30*2**Math.min(failures++,2));
     retryAt=denied?Infinity:Date.now()+delay*1000;
     status.classList.add('text-amber');
     status.textContent=failure+(loaded?' '+lastSuccess+' 기준 목록입니다. 권역 지정은 재조회 후 가능합니다.':'')+(denied?'':' 잠시 후 자동으로 다시 조회합니다.');
     draw();
   }finally{loading=false;if(panel.isConnected)controlState();}
 }
 search.oninput=()=>{page=0;draw();};prev.onclick=()=>{if(page)page--;draw();};next.onclick=()=>{page++;draw();};
 reload.onclick=()=>refresh(true);
 const timer=setInterval(()=>{if(!panel.isConnected){clearInterval(timer);return;}if(!document.hidden&&!panel.closest('[hidden]'))refresh();},10000);
 return {draw,refresh};
}

export default async function renderDestinationRegions(view){
 const role=workspaceProfile()?.role,editable=['admin','dispatch','safety'].includes(role),token=Symbol();
 const kgmAccess=editable||role==='settlement';view.regionRequest=token;
 let review=null,reviewEditing=false;
 let rows=[],revision=0,dirty=false,q='',filter='',page=0,busy=false;
 view.innerHTML=pageHead('도착지·권역 전환표',kgmAccess?'공용 전환표와 KGM 도착지 코드 기준을 구분해 조회합니다.':'거래처별 도착지 이름을 찾아 공통 권역으로 자동 분류합니다.')+`${kgmAccess?`<nav class="tabs" aria-label="도착지 전환표 선택"><button type="button" class="active" data-table="common" aria-pressed="true">공용 전환표</button><button type="button" data-table="kgm" aria-pressed="false">KGM 전용 도착 전환표</button></nav><section class="card card-pad" id="kgm-regions" hidden></section>`:''}<div id="common-regions">${editable?`<section id="region-review" class="card card-pad layout-margin-bottom-16px-bf4a21"><h2>확인 필요 · 신규 도착지</h2><p data-summary role="status">운영 배차 대조 중…</p><div class="row layout-gap-10px-010670"><input class="input" aria-label="신규 도착지 검색" placeholder="거래처·도착지 검색" data-ui-layout="layout-max-width-390px-24332f"><button class="btn" data-refresh>목록 새로고침</button></div><p data-status class="small muted"></p><div class="scroll-x"><table class="data"><thead><tr><th>거래처</th><th>도착지</th><th>배차 기록</th><th>최근 운송일</th><th>권역 지정</th></tr></thead><tbody></tbody></table></div><div class="row layout-gap-10px-297096"><button class="btn" data-prev>이전</button><span data-page></span><button class="btn" data-next>다음</button></div></section>`:''}<section class="card card-pad"><h2>등록된 권역 기준</h2><p>적용 순서: <b>거래처별 전환표 → 공통 전환표 → 도착지의 시·도/시·군 명칭</b>. 공백·영문 대소문자만 무시하고 도착지 전체 이름을 비교합니다.</p><p>원본 도착지·차대번호·금액·마감본은 변경하지 않습니다. 확인필요·사용안함은 기타/미확인으로 표시합니다.</p><div class="row layout-gap-8px-19678f"><button class="btn" id="region-reload">서버 조회</button>${editable?'<button class="btn" id="region-history">과거 참고 이력도 추가</button><button class="btn" id="region-new">직접 추가</button><button class="btn" id="region-upload">엑셀 업로드</button>':''}<button class="btn" id="region-download">전환표 다운로드</button><button class="btn" id="region-template">업로드 양식</button>${editable?'<button class="btn btn-primary" id="region-save">공용 전환표 저장</button>':''}<input type="file" id="region-file" accept=".xlsx,.xls" hidden></div><p id="region-message" role="status">전환표 조회 중…</p><div class="row layout-gap-10px-010670"><input class="input" id="region-query" aria-label="전환표 검색" placeholder="거래처·도착지·검토 메모 검색" data-ui-layout="layout-max-width-420px-df5afa"><select class="select" id="region-filter" aria-label="전환표 상태"><option value="">전체 상태</option>${REGION_STATES.map(x=>`<option>${x}</option>`).join('')}</select></div><p id="region-summary"></p><div class="scroll-x"><table class="data"><thead><tr><th>거래처 (빈칸=공통)</th><th>원본 도착지</th><th>권역</th><th>적용상태</th><th>검토 메모</th><th>관리</th></tr></thead><tbody id="region-body"></tbody></table></div><div class="row layout-gap-12px-c32df1"><button class="btn" id="region-prev">이전</button><span id="region-page"></span><button class="btn" id="region-next">다음</button></div></section></div>`;
 const common=view.querySelector('#common-regions');
 if(kgmAccess){
  const kgm=view.querySelector('#kgm-regions'),showKgm=mountKgmRegions(kgm);
  const tabs=view.querySelectorAll('[data-table]');
  for(const tab of tabs)tab.onclick=()=>{
   common.hidden=tab.dataset.table==='kgm';kgm.hidden=!common.hidden;
   for(const t of tabs){t.classList.toggle('active',t===tab);t.setAttribute('aria-pressed',String(t===tab));}
   if(common.hidden)showKgm();else review?.draw();
  };
 }
 const $=s=>common.querySelector(s),message=t=>{if(view.isConnected&&$('#region-message'))$('#region-message').textContent=t;};
 const columnOrder=listOrder();
  function lock(value){busy=value;for(const b of common.querySelectorAll('button'))b.disabled=value;if(!value)draw();}
 function draw(){
  if(!view.isConnected||view.regionRequest!==token)return;
  view.dataset.regionDirty=String(dirty||reviewEditing);
  review?.draw();
  const found=rows.filter(r=>(!filter||r.status===filter)&&(!q||matchMany([r.customer,r.destination,r.note].join(' ').toLowerCase(), q)));
  page=Math.min(page,Math.max(0,Math.ceil(found.length/50)-1));
  $('#region-summary').textContent=`전체 ${nf(rows.length)}곳 · 자동 ${nf(rows.filter(r=>r.status==='자동').length)} · 확정 ${nf(rows.filter(r=>r.status==='확정').length)} · 확인필요 ${nf(rows.filter(r=>r.status==='확인필요').length)} · ${dirty?'미저장 변경 있음':`서버 ${revision}차`}`;
  $('#region-body').innerHTML=columnOrder.rows(found,r=>[r.customer||'공통',r.destination,r.region,r.status,r.note]).slice(page*50,page*50+50).map(r=>`<tr><td>${esc(r.customer||'공통')}</td><td>${esc(r.destination)}</td><td>${esc(r.region)}</td><td><span class="badge ${r.status==='확인필요'?'amber':'green'}">${esc(r.status)}</span></td><td>${esc(r.note)}</td><td>${editable?`<button class="btn btn-sm" data-region-edit="${rows.indexOf(r)}">수정</button>`:'조회 전용'}</td></tr>`).join('')||'<tr><td colspan="6">전환표가 없습니다. 기존 배차에서 만들거나 업로드하세요.</td></tr>';
  columnOrder.bind($('#region-body'),()=>{page=0;draw();});
  $('#region-page').textContent=`${page+1} / ${Math.max(1,Math.ceil(found.length/50))} 페이지 · 검색 ${nf(found.length)}곳`;
  $('#region-prev').disabled=busy||page===0;$('#region-next').disabled=busy||(page+1)*50>=found.length;
  if($('#region-save'))$('#region-save').disabled=busy||!dirty;
  for(const b of view.querySelectorAll('[data-region-edit]'))b.onclick=()=>edit(Number(b.dataset.regionEdit));
 }
 async function run(fn){if(busy)return;lock(true);try{await fn();}catch(e){message(e.message);}finally{if(view.regionRequest===token&&view.isConnected)lock(false);}}
 async function reload(){const data=await loadRegionMappings({force:true});if(!view.isConnected||view.regionRequest!==token)return;rows=data.rows;revision=data.revision;dirty=false;message('공용 전환표 조회 완료. 변경 후 공용 전환표 저장을 눌러주세요.');}
 function addCandidates(records){const added=buildRegionCandidates(records,rows);rows=mergeMappings(rows,added);dirty=dirty||added.length>0;message(`${nf(added.length)}곳 추가 · 원문과 기존 권역이 충돌하거나 위치가 불명확하면 확인필요로 남깁니다. 저장 전 검토하세요.`);draw();}
 function edit(index=-1){const old=rows[index]||{customer:'',destination:'',region:'기타/미확인',status:'확인필요',note:''};
  openModal({title:'도착지 권역 지정',body:`<form id="region-edit-form"><label>거래처 (빈칸이면 모든 거래처 공통)<input class="input" name="customer" value="${esc(old.customer)}" maxlength="200"></label><label>원본 도착지<input class="input" name="destination" value="${esc(old.destination)}" maxlength="500" required></label><label>권역<select class="select" name="region">${REGIONS.map(r=>`<option ${r===old.region?'selected':''}>${r}</option>`).join('')}</select></label><label>적용상태<select class="select" name="status">${REGION_STATES.map(r=>`<option ${r==='확정'?'selected':''}>${r}</option>`).join('')}</select></label><label>검토 메모<input class="input" name="note" value="${esc(old.note)}" maxlength="600"></label><p role="alert" id="region-edit-error"></p><button class="btn btn-primary" type="submit">목록에 적용</button></form>`,onMount(el,close){el.querySelector('form').onsubmit=e=>{e.preventDefault();try{const v=Object.fromEntries(new FormData(e.currentTarget));const others=rows.filter((_,i)=>i!==index);if(others.some(r=>mappingKey(r)===mappingKey(v)))throw Error('같은 거래처·도착지가 이미 있습니다. 기존 항목을 수정하세요.');rows=mergeMappings(others,[v]);dirty=true;draw();message('목록 변경 완료 · 공용 전환표 저장을 눌러야 다른 직원과 공유됩니다.');close();}catch(e){el.querySelector('#region-edit-error').textContent=e.message;}};}});
 }
 $('#region-query').oninput=e=>{q=e.target.value.trim().toLowerCase();page=0;draw();};$('#region-filter').onchange=e=>{filter=e.target.value;page=0;draw();};$('#region-prev').onclick=()=>{page--;draw();};$('#region-next').onclick=()=>{page++;draw();};
 $('#region-reload').onclick=()=>run(async()=>{if(dirty&&!await confirmBox('변경 취소','저장하지 않은 전환표 변경을 버리고 서버에서 다시 조회할까요?'))return;await reload();});
 $('#region-download').onclick=()=>exportXlsx({'권역 전환표':mappingSheet(rows)},`도착지_권역전환표_${todayStr()}${dirty?'_검토중':''}.xlsx`);
 $('#region-template').onclick=()=>exportXlsx({'권역 전환표':mappingSheet([]),'작성 안내':[['항목','설명'],['거래처','빈칸이면 공통, 입력하면 해당 거래처 우선'],['원본 도착지','배차판에 입력된 전체 명칭. 원문은 변경하지 않음'],['권역',REGIONS.join(', ')],['적용상태',REGION_STATES.join(', ')],['업로드','같은 거래처·도착지는 갱신, 나머지는 유지. 삭제하려면 사용안함'],['확인필요','명칭이 모호하거나 기존 권역이 다른 경우 직접 확인 후 확정']]},'도착지_권역전환표_업로드양식.xlsx');
 if(editable){
  $('#region-new').onclick=()=>edit();
  $('#region-history').onclick=()=>run(async()=>{message('과거 참고 이력을 추가 조회 중입니다. 최초 접속 시에는 읽지 않습니다.');await ensureReferenceHistory(p=>message(`${nf(p.loaded)} / ${nf(p.total)}건 조회 중…`));addCandidates([...(state.dispatch||[]),...(state.transportHistory||[])]);});
  $('#region-upload').onclick=()=>$('#region-file').click();$('#region-file').onchange=e=>{const file=e.target.files[0];e.target.value='';if(!file)return;run(async()=>{if(file.size>10*1024*1024)throw Error('엑셀 파일은 10MB 이하로 나누어 주세요.');const wb=XLSX.read(await readFile(file),{type:'array'}),sheet=wb.Sheets['권역 전환표'];if(!sheet)throw Error('권역 전환표 시트가 없습니다. 업로드 양식을 사용하세요.');const incoming=parseMappingSheet(XLSX.utils.sheet_to_json(sheet,{header:1,defval:'',raw:false}));const merged=mergeMappings(rows,incoming),oldKeys=new Set(rows.map(mappingKey)),updates=incoming.filter(r=>oldKeys.has(mappingKey(r))).length;
   if(!await confirmBox('전환표 업로드 검토',`신규 ${incoming.length-updates}곳 · 기존 ${updates}곳 갱신. 다른 항목은 유지합니다. 목록에 적용한 뒤 공용 전환표 저장을 눌러주세요.`))return;rows=merged;dirty=true;message('엑셀 반영 완료 · 목록 검토 후 공용 전환표 저장을 눌러주세요.');});};
  $('#region-save').onclick=()=>run(async()=>{const data=await saveRegionMappings(rows,revision);revision=data.revision;rows=data.rows;dirty=false;message(`서버 ${revision}차 저장 완료 · 기존 배차 조회와 앞으로 불러오는 배차에 같은 기준을 적용합니다.`);});
 }
 if(editable){
   review=mountRegionReview(common,{getRows:()=>rows,getRevision:()=>revision,busy:()=>busy,
     editing:open=>{reviewEditing=open;view.dataset.regionDirty=String(dirty||open);},
     commit:async(candidate,region)=>{
       if(!REGIONS.includes(region)||region==='기타/미확인')throw Error('도착 권역을 선택하세요.');
       if(dirty)throw Error('등록 기준에 미저장 변경이 있습니다. 아래 공용 전환표를 저장한 뒤 지정하세요.');
       const latest=await loadRegionMappings({force:true});
       if(!view.isConnected)throw Error('전환표 화면을 다시 여세요.');
       const keys=new Set(latest.rows.map(mappingKey));
       if(keys.has(mappingKey(candidate))||keys.has(mappingKey({...candidate,customer:''})))throw Error('이미 적용된 권역 기준이 있습니다. 목록을 새로고침하세요.');
       const item={customer:candidate.customer,destination:candidate.destination,region,status:'확정',note:'신규 도착지 검토'};
       const saved=await saveRegionMappings(mergeMappings(latest.rows,[item]),latest.revision);
       rows=saved.rows;revision=saved.revision;draw();message('서버 저장 완료 · 고객 화면에서 다시 조회하면 지정한 권역이 적용됩니다.');
     }
   });
 }
 await run(reload);
 if(review)await review.refresh(true);
}
