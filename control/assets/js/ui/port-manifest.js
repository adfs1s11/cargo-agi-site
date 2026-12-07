import {esc,exportXlsx,loadWorkbookLibrary,todayStr} from '../core/utils.js';
import {workspaceRpc} from '../core/supabase-session.js';
import {mountPortCounts} from './port-counts.js';

const headings=['운송일','업무','브랜드','차종','차대번호','출발지','도착지'];
const keys=['day','service','brand','model','vin','origin','destination'];
const states={planned:'상차 대기',moving:'운송 중',done:'도착 완료',cancelled:'취소'};
const button=(action,label)=>'<button type="button" class="btn" data-act="'+action+'">'+label+'</button>';
const stopOptions=stops=>'<option value="">거점 선택</option>'+stops.filter(s=>s.active).map(s=>'<option>'+esc(s.name)+'</option>').join('');

export function mountManifest(host,{edit,from,to,onSaved}){
 let directory={stops:[],drivers:[]},vehicles=[],batch=[],busy=false,fileVersion=0;
 const get=name=>host.querySelector('[data-'+name+']');
 host.innerHTML='<section class="card card-pad"><div data-totals></div><h3>차량별 운송 명단</h3>'+
 (edit?'<details><summary>출발지·도착지 관리</summary><label>거점명 <input class="input" data-stop maxlength="160"></label>'+button('register','거점 등록·재사용')+'<div data-stops></div></details>'+
 '<details><summary>차량 직접 입력 · 엑셀 업로드</summary><form class="toolbar" data-entry><label>운송일 <input class="input" name="day" type="date" required></label><label>업무 <select name="service"><option value="pls">PLS</option><option value="ph">PH선광</option></select></label>'+
 ['brand','model','vin'].map((k,i)=>'<label>'+headings[i+2]+' <input class="input" name="'+k+'" required '+(k==='vin'?'minlength="17" maxlength="17"':'')+'></label>').join('')+
 ['origin','destination'].map((k,i)=>'<label>'+headings[i+5]+' <select name="'+k+'" required></select></label>').join('')+
 '<button class="btn">입력한 차량 등록</button></form><div class="toolbar">'+button('template','명단 양식 다운로드')+'<label>명단 선택 <input data-file type="file" accept=".xlsx,.csv"></label>'+button('upload','검토한 명단 등록')+'</div><div data-preview></div></details>':'')+
 '<p data-message role="status"></p><div data-list></div></section>';
 const msg=t=>{get('message').textContent=t;};
 const stopCounts=mountPortCounts(get('totals'),from,to);
 function displayStops(){
  if(!edit)return;
  get('stops').innerHTML=directory.stops.map(s=>'<button class="btn" data-toggle="'+esc(s.name)+'" data-active="'+s.active+'">'+esc(s.name)+' · '+(s.active?'사용 중 (중지)':'중지 (재사용)')+'</button>').join('');
  for(const k of ['origin','destination'])get('entry').elements[k].innerHTML=stopOptions(directory.stops);
 }
 function draw(){
  const label=r=>'<td>'+esc(r.day)+'</td><td>'+esc(r.brand)+' · '+esc(r.model)+'<br><strong>'+esc(r.vin)+'</strong></td><td>'+esc(r.origin)+' → '+esc(r.destination)+'</td><td>'+esc(r.driver_name||'미지정')+'</td><td>'+states[r.stage]+'</td>';
  get('list').innerHTML=vehicles.length?'<div class="table-scroll"><table class="data"><thead><tr><th>운송일</th><th>상품차 · VIN</th><th>구간</th><th>실제 기사</th><th>진행</th><th>처리</th></tr></thead><tbody>'+vehicles.map(r=>'<tr>'+label(r)+'<td>'+(edit&&r.stage==='planned'?'<button class="btn" data-assign="'+esc(r.job)+'">기사 지정</button>':'')+'</td></tr>').join('')+'</tbody></table></div>':'선택 기간의 차량별 운송 명단이 없습니다.';
 }
 async function load(){vehicles=await workspaceRpc('mm_port_vin_read',{p_from:from,p_to:to});draw();}
 async function run(fn){if(busy){msg('현재 처리 중입니다. 잠시 후 다시 시도하세요.');return;}busy=true;if(edit)get('file').disabled=true;try{await fn();}catch(e){msg(e.message);}finally{busy=false;if(edit)get('file').disabled=false;}}
 function verify(row){
  const names=new Set(directory.stops.filter(s=>s.active).map(s=>s.name));
  if(!/^\d{4}-\d{2}-\d{2}$/.test(row.day)||!['pls','ph'].includes(row.service)||!row.model||!row.brand||!/^[A-HJ-NPR-Z0-9]{17}$/.test(row.vin))throw Error('운송일(YYYY-MM-DD), 업무(PLS 또는 PH선광), 브랜드, 차종, VIN 17자리를 확인하세요.');
  if(!names.has(row.origin)||!names.has(row.destination)||row.origin===row.destination)throw Error('거점 관리에서 서로 다른 출발지와 도착지를 먼저 등록하세요.');
  return row;
 }
 async function save(rows){
  const result=await workspaceRpc('mm_port_manifest',{p_rows:rows});batch=[];get('preview').textContent='';get('file').value='';
  get('entry').elements.vin.value='';msg('등록 '+result.added+'대 · 기존 일치 '+result.unchanged+'대');await load();await onSaved();
 }
 function assign(row){
  const dialog=document.createElement('dialog');dialog.className='card card-pad kgm-dialog';
  dialog.innerHTML='<h3>실제 운송 기사 지정</h3><p>'+esc(row.vin)+' · '+esc(row.origin)+' → '+esc(row.destination)+'</p><label>기사 <select class="select"><option value="">배정 해제</option>'+directory.drivers.map(d=>'<option value="'+esc(d.id)+'" '+(d.id===row.driver?'selected':'')+'>'+esc([d.name,d.plate,d.app?'앱 연결':'앱 미연결',d.id].filter(Boolean).join(' · '))+'</option>').join('')+'</select></label><p role="alert"></p>'+button('cancel','닫기')+button('confirm','배정 저장');
  host.append(dialog);dialog.showModal();dialog.onclose=()=>dialog.remove();dialog.onclick=async e=>{const a=e.target.dataset.act;if(a==='cancel')dialog.close();if(a!=='confirm')return;
   const b=e.target;b.disabled=true;try{await workspaceRpc('mm_port_assign',{p_job:row.job,p_revision:row.revision,p_driver:dialog.querySelector('select').value||null});dialog.close();await load();await onSaved();}catch(err){dialog.querySelector('p[role]').textContent=err.message;}finally{b.disabled=false;}};
 }
 host.onclick=e=>{
  const b=e.target.closest('button');if(!b||b.closest('dialog'))return;
  if(b.dataset.assign){assign(vehicles.find(r=>r.job===b.dataset.assign));return;}
  if(b.hasAttribute('data-toggle')||b.dataset.act==='register')run(async()=>{
   const name=(b.dataset.toggle||get('stop').value).trim();if(!name)throw Error('거점명을 입력하세요.');
   directory=await workspaceRpc('mm_port_directory',{p_name:name,p_active:b.dataset.active!=='true'});displayStops();get('stop').value='';msg('거점을 저장했습니다.');});
  if(b.dataset.act==='template')exportXlsx({'항작업':[headings]},'입항차_운송명단.xlsx');
  if(b.dataset.act==='upload')run(()=>{if(!batch.length)throw Error('명단을 선택해 미리보기를 확인하세요.');return save(batch);});
 };
 if(edit){
  get('entry').elements.day.value=todayStr();
  get('entry').onsubmit=e=>{e.preventDefault();run(()=>{const row=Object.fromEntries(new FormData(e.target));row.vin=row.vin.trim().toUpperCase();return save([verify(row)]);});};
  get('file').onchange=e=>{const f=e.target.files[0],version=++fileVersion;batch=[];get('preview').textContent='';if(!f)return;run(async()=>{
   if(f.size>8*1024*1024)throw Error('8MB 이하 파일로 나눠주세요.');
   const x=await loadWorkbookLibrary(),book=x.read(/\.csv$/i.test(f.name)?await f.text():await f.arrayBuffer(),{type:/\.csv$/i.test(f.name)?'string':'array',cellDates:false,raw:true});
   const [headers=[],...records]=x.utils.sheet_to_json(book.Sheets[book.SheetNames[0]],{header:1,defval:'',blankrows:false,raw:true});
   const idx=headings.map(h=>headers.findIndex(c=>String(c).trim()===h));if(idx.includes(-1))throw Error('다운로드한 양식의 7개 열 제목을 유지하세요.');
   if(records.length<1||records.length>2000)throw Error('한 파일에 1~2,000대를 입력하세요.');
   const next=records.map((cells,i)=>{const row=Object.fromEntries(keys.map((k,n)=>[k,String(cells[idx[n]]??'').trim()]));
    if(typeof cells[idx[0]]==='number'){const d=x.SSF.parse_date_code(cells[idx[0]]);if(d)row.day=[d.y,String(d.m).padStart(2,'0'),String(d.d).padStart(2,'0')].join('-');}
    row.vin=row.vin.toUpperCase();row.service=({'ph선광':'ph','ph':'ph','pls':'pls'})[row.service.toLowerCase()];try{return verify(row);}catch(err){throw Error((i+2)+'행 · '+err.message);}});
   if(version!==fileVersion)return;batch=next;get('preview').textContent=next.length+'대 검토 완료 · '+next.slice(0,3).map(r=>r.vin+' '+r.origin+' → '+r.destination).join(' / ');msg('명단을 확인한 뒤 등록하세요.');
  });};
 }
 run(async()=>{if(edit){directory=await workspaceRpc('mm_port_directory',{});displayStops();}await load();});
 return stopCounts;
}

