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
 view.innerHTML=`<div class="inspection-admin">
  <section class="card card-pad">
   <h3>테슬라 검수 엑셀 등록</h3>
   <p class="muted">엑셀에서 검수할 시트 한 개를 선택하세요. 검수 목록에만 추가되며 배차 오더는 생기지 않습니다.</p>
   <div class="ia-controls">
    <label>검수 파일 (.xlsx)<input type="file" data-book accept=".xlsx"></label>
    <label>검수일 시트<select data-sheet disabled><option>파일을 먼저 선택하세요</option></select></label>
   </div>
   <p data-error role="alert"></p>
   <div data-preview hidden></div>
   <div class="ia-actions"><button class="btn btn-primary" type="button" data-import disabled>검수 목록에 등록</button><span data-result role="status"></span></div>
   <p class="small muted">같은 운송일에 다시 등록하면 기존 차량과 검수 기록은 유지하고 새 차량만 추가합니다. 일괄 반영이 시작된 목록은 추가 등록할 수 없습니다.</p>
  </section>
  <section class="card card-pad">
   <div class="row-between"><h3>등록 목록 · 검수 진행 현황</h3><button type="button" class="btn" data-reload>새로고침</button></div>
   <label>운송일 선택<select data-days disabled></select></label>
   <div data-report role="status"></div>
   <p class="small muted">전체 검수가 끝나거나 운송일 전날 17시가 되면 실제 배차와 위치를 연결합니다. 월요일 운송분은 직전 금요일 17시에 마감합니다.</p>
   <a class="btn" href="#/m/agent?task=yard" data-link>주재원용 앱 열기</a>
  </section>
 </div>`;
 const box=view.querySelector('.inspection-admin'),q=s=>box.querySelector(s);
 const file=q('[data-book]'),sheet=q('[data-sheet]'),preview=q('[data-preview]'),send=q('[data-import]'),msg=q('[data-error]'),result=q('[data-result]');
 const days=q('[data-days]'),report=q('[data-report]'),reload=q('[data-reload]');
 let book,options=[],selected=null,busy=false,tracking=0;
 function controls(value){
  busy=value;file.disabled=value;sheet.disabled=value||!options.length;send.disabled=value||!selected;
 }
 const stats=items=>'<div class="ia-stats">'+items.map(([key,value])=>'<div><span>'+esc(key)+'</span><strong>'+esc(String(value))+'</strong></div>').join('')+'</div>';
 async function progress(){
  const id=++tracking,day=days.value;
  if(!day){report.textContent='등록된 검수 목록이 없습니다.';return;}
  report.textContent='현장 검수 기록 확인 중…';
  try{
   const data=await call('list',day);if(id!==tracking)return;
   const rows=data.rows,done=rows.filter(r=>r.checked).length,sent=rows.filter(r=>r.sync==='sent').length,issues=rows.filter(r=>['ambiguous','conflict'].includes(r.sync)).length;
   report.innerHTML=stats([['전체',rows.length+'대'],['미검수',(rows.length-done)+'대'],['검수 완료',done+'대'],['위치 반영',sent+'대'],['충돌·중복',issues+'대']])+
     '<p>'+(data.released?'일괄 반영 시작 · '+(data.reason==='complete'?'전체 검수 완료':'마감 시각 경과'):'반영 대기 · 마감 '+esc(cutoff(day)))+'</p>';
  }catch(e){if(id===tracking)report.textContent=e.message||'검수 현황을 다시 조회하세요.';}
 }
 async function refresh(want){
  ++tracking;reload.disabled=days.disabled=true;report.textContent='등록 목록 조회 중…';
  try{
   const list=await call('days');if(!box.isConnected)return;
   days.innerHTML=list.length?list.map(x=>'<option value="'+esc(x.day)+'">'+esc(x.day)+' 운송 · '+esc(x.inspect)+' 검수</option>').join(''):'<option value="">등록 내역 없음</option>';
   if(list.some(x=>x.day===want))days.value=want;
   days.disabled=!list.length;await progress();
  }catch(e){report.textContent=e.message||'목록 조회에 실패했습니다. 다시 조회하세요.';}
  finally{reload.disabled=false;}
 }
 days.onchange=progress;reload.onclick=()=>refresh(days.value);
 function reset(){selected=null;send.disabled=true;preview.hidden=true;preview.replaceChildren();msg.textContent='';result.textContent='';}
 function inspect(){
  reset();
  try{
   const meta=options[Number(sheet.value)],rows=inspectionRows(book.Sheets[meta.name]);
   preview.innerHTML=stats([['검수일',meta.inspect],['운송일',meta.day],['파일 차량 수',rows.length+'대'],['마감 (한국 시간)',cutoff(meta.day)]])+'<p>엑셀의 출고일을 운송일로 사용합니다. 연도와 날짜를 확인하세요.</p>';
   preview.hidden=false;
   if(meta.day<today()||Date.parse(meta.day)-Date.parse(today())>14*86400000)throw Error('오늘부터 14일 이내의 운송일을 선택하세요.');
   selected={...meta,rows};send.disabled=busy;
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
  if(!selected||busy)return;
  const s=selected;
  if(!confirm(s.inspect+' 검수 · '+s.day+' 운송분 '+s.rows.length+'대를 검수 목록에 등록할까요? 기존 차량은 유지됩니다.'))return;
  controls(true);msg.textContent='';result.textContent='검수 목록 저장 중…';reload.disabled=days.disabled=true;
  try{
   const r=await call('import',s.day,{inspect:s.inspect,rows:s.rows});
   if(!Number.isInteger(r?.added)||!Number.isInteger(r?.existing)||r.added+r.existing!==s.rows.length)throw Error('저장 결과를 확인할 수 없습니다. 등록 목록을 새로고침하세요.');
   result.textContent=s.day+' 운송 · 신규 '+r.added+'대 등록 · 기존 '+r.existing+'대 유지';
   selected=book=null;options=[];preview.hidden=true;file.value='';sheet.innerHTML='<option>파일을 먼저 선택하세요</option>';
   await refresh(s.day);
  }catch(e){result.textContent='';msg.textContent=e.message||'등록 결과를 확인하세요.';reload.disabled=false;days.disabled=!days.value;}
  finally{controls(false);}
 };
 await refresh();
}
