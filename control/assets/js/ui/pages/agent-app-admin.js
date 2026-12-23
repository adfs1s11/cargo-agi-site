import {esc,loadWorkbookLibrary} from '../../core/utils.js';
import {workspaceRpc,workspaceProfile} from '../../core/supabase-session.js';
import {canOpenPage} from '../../core/workspace-access.js';
import {inspectionRows,inspectionSheets} from '../../core/tesla-inspection.js';

const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
const call=(p_action,p_day=null,p_data={})=>workspaceRpc('mm_tesla_inspection',{p_action,p_day,p_data});
const cutoff=day=>{
 const date=new Date(day+'T00:00:00Z');
 date.setUTCDate(date.getUTCDate()-(date.getUTCDay()===1?3:1));
 return date.toISOString().slice(0,10)+' 17:00';
};
export default async function renderAgentAdmin(view){
 if(!canOpenPage(workspaceProfile()?.role,'agent-app-admin')){
  view.textContent='관리자 또는 배차 담당자 권한이 필요합니다.';return;
 }
 view.innerHTML=`<details class="inspection-admin ti-legacy"><summary>이전 사전 검수 목록 · 진행 현황</summary>
  <section class="card card-pad">
   <h3>테슬라 검수 엑셀 등록</h3>
   <p class="muted">엑셀에서 검수할 시트 한 개를 선택하세요. 검수 목록에만 추가되며 배차 오더는 생기지 않습니다.</p>
   <div class="ia-controls">
    <label>검수 파일 (.xlsx)<input type="file" data-book accept=".xlsx"></label>
    <label>검수일 시트<select data-sheet disabled><option>파일을 먼저 선택하세요</option></select></label>
   </div>
   <p data-error role="alert"></p>
   <div data-preview hidden></div>
   <div class="ia-actions"><button class="btn btn-primary" type="button" data-import disabled>검수 목록에 등록</button></div>
   <div data-result role="status" aria-atomic="true"></div>
   <p class="small muted">같은 운송일에 다시 등록하면 기존 차량과 검수 기록은 유지하고 새 차량만 추가합니다. 일괄 반영이 시작된 목록은 추가 등록할 수 없습니다.</p>
  </section>
  <section class="card card-pad">
   <div class="row-between"><h3>등록 목록 · 검수 진행 현황</h3><button type="button" class="btn" data-reload>새로고침</button></div>
   <label>운송일 선택<select data-days disabled></select></label>
   <div data-report role="status"></div>
   <div class="small muted" data-checked></div>
   <p class="small muted">전체 검수가 끝나거나 운송일 전날 17시가 되면 실제 배차와 위치를 연결합니다. 월요일 운송분은 직전 금요일 17시에 마감합니다.</p>
   <a class="btn" href="#/m/agent?task=yard" data-link>주재원용 앱 열기</a>
  </section>
 </details>`;
 const box=view.querySelector('.inspection-admin'),q=s=>box.querySelector(s);
 const file=q('[data-book]'),sheet=q('[data-sheet]'),preview=q('[data-preview]'),send=q('[data-import]'),msg=q('[data-error]'),result=q('[data-result]');
 const days=q('[data-days]'),report=q('[data-report]'),reload=q('[data-reload]'),checked=q('[data-checked]');
 let book,options=[],selected=null,busy=false,refreshing=false,tracking=0,timer;
 function controls(value){
  busy=value;file.disabled=value;sheet.disabled=value||!options.length;send.disabled=value||refreshing||!selected;
 }
 const stats=items=>'<div class="ia-stats">'+items.map(([key,value])=>'<div><span>'+esc(key)+'</span><strong>'+esc(String(value))+'</strong></div>').join('')+'</div>';
 const clock=()=>new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date());
 const banner=(tone,title,detail)=>'<div class="ia-notice ia-'+tone+'"><strong>'+esc(title)+'</strong><span>'+esc(detail)+'</span></div>';
 function schedule(day){
  clearTimeout(timer);
  if(!day||day<today())return;
  timer=setTimeout(()=>{
   if(!box.isConnected||day!==days.value)return;
   if(document.hidden||busy||days.disabled){schedule(day);return;}
   progress(true);
  },60000);
 }
 async function progress(background=false){
  clearTimeout(timer);
  const id=++tracking,day=days.value;
  if(!day){report.textContent='등록된 검수 목록이 없습니다.';return;}
  if(!background)report.textContent='현장 검수 기록 확인 중…';
  try{
   const data=await call('list',day);
   if(id!==tracking||!box.isConnected)return;
   const rows=data?.rows;
   if(!Array.isArray(rows)||!rows.length)throw Error('등록 차량을 확인하지 못했습니다. 목록을 새로고침하세요.');
   const total=rows.length,done=rows.filter(r=>r.checked).length,sent=rows.filter(r=>r.sync==='sent').length;
   const waiting=rows.filter(r=>r.sync==='waiting').length,issues=rows.filter(r=>['ambiguous','conflict'].includes(r.sync)).length;
   // Release opens the matching window. Only per-vehicle acknowledgements prove completion.
   const complete=sent===total&&done===total,auto=!complete&&day>=today();
   let title='배차판 위치 반영 대기',detail='전체 검수 완료 또는 '+cutoff(day)+' 마감 후 위치를 연결합니다.';
   if(complete){
    title='배차판 위치 반영 완료';detail='등록 차량 '+total+'대 모두 배차판에 위치가 반영됐습니다.';
   }else if(data.released||sent||issues||waiting){
    title=issues?'배차판 위치 반영 · 확인 필요':sent?'배차판 위치 일부 반영':'배차판 위치 반영 대기';
    const status=['전체 '+total+'대 중 '+sent+'대 반영'];
    if(done<total)status.push('미검수 '+(total-done)+'대');
    if(waiting)status.push('배차 연결 대기 '+waiting+'대');
    if(issues)status.push('충돌·중복 '+issues+'대');
    if(done>sent+issues+waiting)status.push('반영 처리 중 '+(done-sent-issues-waiting)+'대');
    detail=status.join(' · ')+(issues?' — 운송일과 차대번호, 기존 위치를 확인하세요.':'');
   }
   const label=day+' 운송 · 검수 목록 등록 완료 · '+(done===total?'현장 검수 완료':'현장 검수 '+done+'/'+total+'대');
   report.innerHTML='<p class="ia-registered">'+esc(label)+'</p>'+
     banner(complete?'ok':issues?'warn':'info',title,detail)+
     stats([['전체',total+'대'],['미검수',(total-done)+'대'],['검수 완료',done+'대'],['위치 반영',sent+'대'],['충돌·중복',issues+'대']]);
   checked.textContent=clock()+' 조회 (한국 시간)'+(auto?' · 1분마다 자동 확인':'');
   if(auto)schedule(day);
  }catch(e){
   if(id!==tracking||!box.isConnected)return;
   report.innerHTML=banner('warn','반영 현황 확인 필요',e.message||'검수 현황을 다시 조회하세요.');
   checked.textContent='';schedule(day);
  }
 }
 async function refresh(want){
  clearTimeout(timer);
  const id=++tracking;
  refreshing=true;send.disabled=reload.disabled=days.disabled=true;report.textContent='등록 목록 조회 중…';checked.textContent='';
  try{
   const list=await call('days');if(!box.isConnected||id!==tracking)return;
   days.innerHTML=list.length?list.map(x=>'<option value="'+esc(x.day)+'">'+esc(x.day)+' 운송 · '+esc(x.inspect)+' 검수</option>').join(''):'<option value="">등록 내역 없음</option>';
   days.disabled=!list.length;
   if(want){
    days.value=want;
    if(!days.value)throw Error('선택한 운송일이 목록에 없습니다. 등록 목록을 새로고침하세요.');
   }
   await progress();
  }catch(e){if(id===tracking)report.innerHTML=banner('warn','등록 목록 확인 필요',e.message||'목록 조회에 실패했습니다. 다시 조회하세요.');}
  finally{refreshing=false;reload.disabled=false;send.disabled=busy||!selected;}
 }
 days.onchange=()=>{checked.textContent='';progress();};
 reload.onclick=()=>refresh(days.value);
 function reset(){selected=null;send.disabled=true;preview.hidden=true;preview.replaceChildren();msg.textContent='';result.textContent='';}
 function inspect(){
  reset();
  try{
   const meta=options[Number(sheet.value)],rows=inspectionRows(book.Sheets[meta.name]);
   preview.innerHTML=stats([['검수일',meta.inspect],['운송일',meta.day],['파일 차량 수',rows.length+'대'],['마감 (한국 시간)',cutoff(meta.day)]])+'<p>엑셀의 출고일을 운송일로 사용합니다. 연도와 날짜를 확인하세요.</p>';
   preview.hidden=false;
   if(meta.day<today()||Date.parse(meta.day)-Date.parse(today())>14*86400000)throw Error('오늘부터 14일 이내의 운송일을 선택하세요.');
   selected={...meta,rows};send.disabled=busy||refreshing;
  }catch(e){msg.textContent=e.message||'선택한 시트를 확인하세요.';}
 }
 file.onchange=async()=>{
  const f=file.files[0];reset();book=null;options=[];sheet.disabled=true;sheet.innerHTML='<option>파일을 먼저 선택하세요</option>';
  if(!f)return;
  controls(true);result.textContent='시트 확인 중…';
  try{
   if(!/\.xlsx$/i.test(f.name)||f.size>15000000)throw Error('15MB 이하의 xlsx 파일을 선택하세요.');
   const X=await loadWorkbookLibrary();
   book=X.read(await f.arrayBuffer(),{type:'array',cellHTML:false});
   options=inspectionSheets(book,today());
   if(!options.length)throw Error('검수일·출고일과 차대번호 열을 확인하세요.');
   sheet.innerHTML=options.map((s,i)=>'<option value="'+i+'">'+esc(s.name)+' → '+esc(s.day)+' 운송</option>').join('');
   sheet.selectedIndex=options.length-1;inspect();
  }catch(e){result.textContent='';msg.textContent=e.message||'파일을 다시 확인하세요.';}
  finally{controls(false);}
 };
 sheet.onchange=inspect;
 send.onclick=async()=>{
  if(!selected||busy||refreshing)return;
  const s=selected;
  if(!confirm(s.inspect+' 검수 · '+s.day+' 운송분 '+s.rows.length+'대를 검수 목록에 등록할까요? 기존 차량은 유지됩니다.'))return;
  const priorDisabled=days.disabled;
  controls(true);msg.textContent='';result.textContent='검수 목록 저장 중…';reload.disabled=days.disabled=true;
  try{
   const r=await call('import',s.day,{inspect:s.inspect,rows:s.rows});
   if(!Number.isInteger(r?.added)||!Number.isInteger(r?.existing)||r.added<0||r.existing<0||r.added+r.existing!==s.rows.length)throw Error('저장 결과를 확인할 수 없습니다. 등록 목록을 새로고침하세요.');
   result.innerHTML=banner('ok','엑셀 업로드 및 검수 목록 반영 완료',
     s.day+' 운송 · 파일 '+s.rows.length+'대 중 신규 '+r.added+'대 등록 · 기존 '+r.existing+'대 유지 · '+clock()+' 확인 (한국 시간)')+
     '<p class="small muted">배차판 위치 반영 여부는 아래 검수 진행 현황에서 확인하세요.</p>';
   selected=book=null;options=[];preview.hidden=true;file.value='';sheet.innerHTML='<option>파일을 먼저 선택하세요</option>';
   await refresh(s.day);
  }catch(e){result.textContent='';msg.textContent=e.message||'등록 결과를 확인하지 못했습니다. 다시 등록하기 전 목록을 새로고침하세요.';days.disabled=priorDisabled;}
  finally{controls(false);reload.disabled=false;}
 };
 box.ontoggle=()=>{if(box.open)refresh();else clearTimeout(timer)};
 await mountDaily(view);
}
function mountDaily(view){
 const area=document.createElement('section');area.className='inspection-admin ti-customer';
 view.prepend(area);
 area.innerHTML=`<section class="card card-pad">
 <div class="row-between"><h3>테슬라 · 고객 제출용 검수 리스트</h3><a class="btn" href="#/m/agent?task=yard" data-link>주재원 QR 위치 입력</a></div>
 <p>위치 입력은 배차판 기준입니다. 엑셀의 출고일과 배차일을 맞춰 대조하며 배차를 추가하거나 변경하지 않습니다.</p>
 <div class="ia-controls"><label>출고일 · 배차 기준일<input type="date" data-date></label><button type="button" class="btn" data-load>등록본 다시 조회</button></div>
 <div class="ia-controls"><label>Daily Inspection List (.xlsx)<input type="file" data-pick accept=".xlsx"></label>
 <label>검수일 → 출고일<select data-tab disabled><option>파일 선택 후 시트를 지정하세요</option></select></label>
 <button class="btn btn-primary" type="button" data-keep disabled>대조한 목록 등록</button></div>
 <p data-msg role="status"></p><div data-summary></div>
 <div data-tools hidden>
 <div class="row"><select data-filter aria-label="대조 결과"><option value="all">엑셀 전체</option><option value="missing">배차 누락</option><option value="dup">배차 중복</option><option value="wait">QR 확인 필요</option><option value="ok">QR·위치 완료</option><option value="extra">배차판에만 있음</option></select>
 <input type="search" data-search placeholder="차대번호 검색" aria-label="차대번호 검색"><strong data-count></strong></div>
 <div class="ti-grid"><table class="data"><thead><tr><th>순번</th><th>차대번호</th><th>예정 위치</th><th>배차 대조</th><th>실제 위치</th><th>QR 확인 (한국 시간)</th></tr></thead><tbody></tbody></table></div>
 <h4>고객 제출용 출력</h4>
 <p class="small">검색과 관계없이 원본 순서대로 출력합니다. 배차가 한 건으로 일치하고 QR로 확인한 위치만 기재합니다. 담당자·메모·배차판에만 있는 차량은 제외합니다.</p>
 <div class="row"><select data-scope aria-label="출력 범위"><option value="ok">QR·위치 완료분만</option><option value="all">원본 전체 · 미확인 포함</option></select>
 <button class="btn" type="button" data-print>인쇄 · PDF</button><button type="button" class="btn" data-excel>고객 제출용 엑셀</button></div>
 </div></section>`;
 const el=s=>area.querySelector(s),date=el('[data-date]'),tab=el('[data-tab]'),file=el('[data-pick]'),msg=el('[data-msg]'),tools=el('[data-tools]'),keep=el('[data-keep]'),filter=el('[data-filter]'),search=el('[data-search]');
 const stamp=v=>v?new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).format(new Date(v)):'';
 let wb,meta=[],doc,data,working=false;
 date.value=today();
 const kind=r=>r.hits===0?'missing':r.hits!==1?'dup':r.position&&r.qr?'ok':'wait';
 const tags={missing:'배차 누락',dup:'중복 확인',ok:'일치',wait:'일치',extra:'목록 외'};
 function draw(){
  const k=filter.value,needle=search.value.trim().toUpperCase();
  const list=k==='extra'?data.extra.map(vin=>({vin,place:[],extra:true})):data.rows;
  let n=0;
  el('tbody').innerHTML=list.map((r,i)=>{
   const a=r.extra?'extra':kind(r);
   if((k!=='all'&&a!==k)||!r.vin.includes(needle))return '';
   n++;
   return '<tr><td>'+(i+1)+'</td><td>'+esc(r.vin)+'</td><td>'+esc(r.place.filter(Boolean).join(' / '))+'</td><td class="ti-'+a+'">'+tags[a]+'</td><td>'+esc(r.position||'—')+'</td><td>'+esc(stamp(r.qr)||'—')+'</td></tr>';
  }).join('')||'<tr><td colspan="6">해당 차량이 없습니다.</td></tr>';
  el('[data-count]').textContent=n+'대';
 }
 filter.onchange=search.oninput=draw;
 function display(r){
  data=r;filter.value='all';search.value='';const count=k=>r.rows.filter(v=>kind(v)===k).length;
  el('[data-summary]').innerHTML='<div class="ia-stats">'+[['배차판',r.board],['검수 목록',r.rows.length],['배차 누락',count('missing')],['중복 확인',count('dup')],['QR·위치 완료',count('ok')],['배차판에만 있음',r.extra.length]].map(([k,v])=>'<div><span>'+k+'</span><strong>'+v+'대</strong></div>').join('')+'</div>';
  tools.hidden=!r.rows.length;
  if(r.rows.length)draw();
 }
 const rpc=(p_mode,p_doc={})=>workspaceRpc('mm_inspection_report',{p_day:date.value,p_mode,p_doc});
 function reset(){data=doc=null;tools.hidden=true;el('[data-summary]').replaceChildren();el('tbody').replaceChildren();}
 async function task(fn){
  if(working)return;working=true;
  const controls=area.querySelectorAll('input,button,select');controls.forEach(c=>c.disabled=true);
  msg.textContent='배차판과 검수 내역을 대조하고 있습니다…';
  try{await fn()}catch(e){msg.textContent=e.message||'대조에 실패했습니다. 다시 조회하세요.';}
  finally{working=false;controls.forEach(c=>c.disabled=false);keep.disabled=!doc;tab.disabled=!meta.length;}
 }
 function clearBook(){wb=null;file.value='';meta=[];tab.innerHTML='<option>파일 선택 후 시트를 지정하세요</option>';}
 function load(){return task(async()=>{
  reset();clearBook();const r=await rpc('load');display(r);
  msg.textContent=r.rows.length?r.inspect+' 검수 → '+r.day+' 출고 · 등록본 '+r.version+' · '+stamp(r.saved)+' 저장':'선택한 출고일의 고객 제출용 등록본이 없습니다. 엑셀을 선택해 대조하세요.';
 });}
 date.onchange=el('[data-load]').onclick=load;
 async function preview(){
  reset();const m=meta[Number(tab.value)];if(!m)return;
  date.value=m.day;
  const rows=inspectionRows(wb.Sheets[m.name],true).map(({vin,place})=>({vin,place}));
  const r=await rpc('preview',{inspect:m.inspect,rows});
  doc={inspect:m.inspect,rows,version:r.version};display(r);
  msg.textContent='미리보기 · '+m.inspect+' 검수 → '+m.day+' 출고 · '+(r.version?'기존 등록본 '+r.version+'판이 있습니다.':'아직 등록되지 않았습니다.');
 }
 tab.onchange=()=>task(preview);
 file.onchange=()=>task(async()=>{
  reset();const f=file.files[0];meta=[];tab.replaceChildren();
  if(!f||!/[.]xlsx$/i.test(f.name)||f.size>15000000)throw Error('15MB 이하의 xlsx 파일을 선택하세요.');
  wb=(await loadWorkbookLibrary()).read(await f.arrayBuffer(),{type:'array',cellHTML:false});
  meta=inspectionSheets(wb,today());
  if(!meta.length)throw Error('검수일, 출고일과 차대번호 열을 확인하세요.');
  meta.forEach((m,i)=>tab.add(new Option(m.name.trim()+' → '+m.day,String(i))));
  const idx=meta.findIndex(m=>m.day===date.value);
  tab.selectedIndex=idx<0?meta.length-1:idx;await preview();
 });
 keep.onclick=()=>{if(!doc||!confirm(date.value+' 출고 · '+doc.rows.length+'대를 고객 제출용 기준으로 등록할까요? 이전 등록본과 기존 배차·위치는 보존됩니다.'))return;
  task(async()=>{const r=await rpc('store',doc);doc=null;clearBook();display(r);msg.textContent=r.day+' 출고 · 등록 완료 '+r.version+'판 · '+stamp(r.saved);});
 };
 const cols=['Yard','Line','Cell','차대번호','차대번호2','실제위치','QR 확인','확인 시각 (KST)'];
 async function output(print){
  if(!data||!area.isConnected)return;
  const r=await rpc(doc?'preview':'load',doc||{});
  if(!area.isConnected)return;
  if(JSON.stringify(r)!==JSON.stringify(data)){reset();throw Error('배차나 위치가 변경되었습니다. 등록본을 다시 조회하거나 파일을 다시 대조하세요.');}
  const all=el('[data-scope]').value==='all';
  const rows=r.rows.filter(v=>all||kind(v)==='ok').map(v=>{
   const done=kind(v)==='ok';
   return [...v.place,v.vin,v.vin.slice(-7),done?v.position:'',done?'확인':'미확인',done?stamp(v.qr):''];
  });
  if(!rows.length)throw Error('QR과 실제 위치가 모두 확인된 차량이 없습니다.');
  const title='[Tesla] Daily Inspection List',label='검수일 '+r.inspect+'   출고일 '+r.day+'   '+(all?'전체':'QR 확인분')+' '+rows.length+'대';
  if(!print){
   const X=await loadWorkbookLibrary(),book=X.utils.book_new(),s=X.utils.aoa_to_sheet([[title,'','','','','검수일 '+r.inspect],['','','','','','출고일 '+r.day],['차량위치','','',...cols.slice(3)],cols.slice(0,3),...rows],{origin:'B1'});
   s['!cols']=[3,10,9,9,25,14,19,12,24].map(wch=>({wch}));
   s['!merges']=['B1:F2','G1:I1','G2:I2','B3:D3','E3:E4','F3:F4','G3:G4','H3:H4','I3:I4'].map(v=>X.utils.decode_range(v));
   X.utils.book_append_sheet(book,s,r.inspect.slice(5,7)+'월'+r.inspect.slice(-2)+'일');
   X.writeFile(book,'Tesla_Inspection_'+r.day+'_'+(all?'all':'QR')+'.xlsx');
  }else{
   const page=document.createElement('article');page.id='ti-print-page';
   page.innerHTML='<h2>'+title+'</h2><p>'+esc(label)+'</p><table><thead><tr>'+cols.map(v=>'<th>'+esc(v)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
   document.body.append(page);
   try{window.print()}finally{page.remove()}
  }
  msg.textContent=label+' · 출력 준비 완료';
 }
 el('[data-print]').onclick=()=>task(()=>output(true));el('[data-excel]').onclick=()=>task(()=>output(false));
 return load();
}
