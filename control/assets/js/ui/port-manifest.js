import {listOrder} from './column-order.js';
import {esc,icon,loadWorkbookLibrary,todayStr} from '../core/utils.js';
import {workspaceRpc} from '../core/supabase-session.js';
import {brands} from '../core/port-transport.js';
import {mountPortCounts} from './port-counts.js';

import {mountPortCrew} from './port-crew.js';

const headers=['차종','차대번호','도착지'];
const states={planned:'예정',moving:'운송 중',done:'완료',cancelled:'취소'};

async function downloadTemplate(){
 const x=await loadWorkbookLibrary(),book=x.utils.book_new(),sheet=x.utils.aoa_to_sheet([headers]);
 sheet['!cols']=[{wch:24},{wch:27},{wch:35}];x.utils.book_append_sheet(book,sheet,'차량 명단');
 x.writeFile(book,'입항차_차량등록양식.xlsx');
}

async function readVehicles(file){
 if(file.size>8*1024*1024)throw Error('8MB 이하 파일로 나눠 주세요.');
 const x=await loadWorkbookLibrary(),csv=/\.csv$/i.test(file.name);
 const book=x.read(csv?await file.text():await file.arrayBuffer(),{type:csv?'string':'array',raw:true});
 const sheet=book.Sheets[book.SheetNames[0]];
 const [fields=[],...records]=x.utils.sheet_to_json(sheet,{header:1,raw:false,defval:'',blankrows:true});
 const names=fields.map(h=>String(h).trim().replace(/^\uFEFF/,''));
 if(names.includes('출발지'))throw Error('새 양식에 차종·차대번호·도착지 세 열을 복사하고 출발지는 화면에 입력하세요.');
 const [m,v,d]=headers.map(h=>names.indexOf(h));
 if(m<0||v<0||headers.some(h=>names.filter(n=>n===h).length>1))throw Error('차종·차대번호·도착지 열 제목을 확인하세요.');
 if(d<0&&names.filter(Boolean).length!==2)throw Error('도착지 열 제목을 확인하세요.');
 const items=[],routes=new Map();
 records.forEach((cells,i)=>{
  if(cells.every(c=>!String(c).trim()))return;
  const model=String(cells[m]??'').trim(),vin=String(cells[v]??'').trim().toUpperCase();
  if(!model||model.length>120||!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin))throw Error((i+2)+'행의 차종과 17자리 차대번호를 확인하세요.');
  const destination=d<0?undefined:String(cells[d]??'').trim();
  if(d>=0&&(!destination||destination.length>160))throw Error((i+2)+'행의 도착지를 1~160자로 입력하세요.');
  if(routes.has(vin)&&routes.get(vin)!==destination)throw Error((i+2)+'행의 차대번호가 서로 다른 도착지에 중복되어 있습니다.');
  routes.set(vin,destination);items.push(d<0?{model,vin}:{model,vin,destination});
 });
 if(!items.length||items.length>2000)throw Error('한 파일에 1~2,000대를 입력하세요.');
 return items;
}

export function mountManifest(host,{edit,from,to,onSaved,onSchedule,onPlannedOnly}){
 let crew,vehicles=[],pending=[],version=0,saving=false;
 const get=k=>host.querySelector('[data-'+k+']');
 host.classList.add('port-board');
 host.innerHTML='<div data-totals></div>'+
 (edit?'<div class="port-tools"><details class="card-pad"><summary>'+icon('upload')+' <strong>상품차량 운송 리스트 업로드</strong></summary><form data-entry>'+
 '<div class="toolbar"><label>운송일<input class="input" type="date" name="day" required></label>'+
 '<label>업무<select class="select" name="service"><option value="pls">PLS</option><option value="ph">PH선광</option></select></label>'+
 '<label>브랜드<input class="input" name="brand" list="port-brand-names" maxlength="60" required></label><datalist id="port-brand-names"></datalist></div>'+
 '<div class="toolbar"><label>출발지<input class="input" name="origin" maxlength="160" list="port-stop-names" required></label>'+
 '<span data-legacy-dest hidden><label>기존 양식의 공통 도착지<input class="input" name="destination" maxlength="160" list="port-stop-names"></label></span><datalist id="port-stop-names"></datalist></div>'+
 '<p class="small">운송일·브랜드·출발지가 같은 차량을 한 파일에 담고, 도착지는 차량마다 엑셀에 입력하세요.</p>'+
 '<div class="toolbar"><button type="button" class="btn" data-template>'+icon('download')+' 엑셀 양식 다운로드</button>'+
 '<label>상품차량 파일 선택<input type="file" data-file accept=".xlsx,.csv"></label><button class="btn btn-primary" data-save disabled>상품차량 등록</button></div>'+
 '<p data-preview role="status"></p></form></details>'+
 '<details class="card-pad"><summary>'+icon('pin')+' 거점 이름 등록</summary><form class="toolbar" data-stop-form><label>거점명<input class="input" name="stop" maxlength="160" required></label><button class="btn">등록</button></form></details></div>':'')+
 '<div class="port-workspace"><section class="port-products" data-roster><header><h3>'+icon('car')+' 상품차량 명단</h3><button class="btn btn-sm" data-refresh-list>새로고침</button></header><div data-list></div></section>'+
 (edit?'<section class="port-carriers" data-crew></section>':'')+'</div><p data-message role="status"></p>';
 let hasPlanned=false,emptyList=false,notified=false;
 function checkPlanned(){if(hasPlanned&&emptyList&&!notified){notified=true;onPlannedOnly?.();}}
 const counts=mountPortCounts(get('totals'),from,to,rows=>{hasPlanned=rows.some(row=>Number(row.remaining)>0);checkPlanned();}),msg=t=>{get('message').textContent=t;};
 let directoryRequest;
 async function getDirectory(){
  if(!directoryRequest)directoryRequest=workspaceRpc('mm_port_directory',{}).then(r=>{
   const stops=host.querySelector('#port-stop-names');
   if(stops)stops.innerHTML=r.stops.filter(s=>s.active).map(s=>'<option value="'+esc(s.name)+'"></option>').join('');
   return r;
  }).catch(e=>{directoryRequest=null;throw e;});
  return directoryRequest;
 }
 let listVersion=0,page=0;
 const columnOrder=listOrder();
  function drawList(){
   const pages=Math.max(1,Math.ceil(vehicles.length/25));page=Math.min(page,pages-1);
   const rows=columnOrder.rows(vehicles,r=>[r.day,r.brand+' '+r.model+' '+r.vin,r.origin+' '+r.destination,states[r.stage],r.driver_name]).slice(page*25,(page+1)*25).map(r=>'<tr><td>'+esc(r.day)+'</td><td>'+esc(r.brand)+' · '+esc(r.model)+'<br>'+esc(r.vin)+'</td><td>'+esc(r.origin)+' → '+esc(r.destination)+'</td><td>'+esc(states[r.stage])+'</td><td>'+esc(r.driver_name||'기사 미지정')+'<br>'+esc(r.equipment_plate||'화물차 미지정')+'</td>'+(edit?'<td>'+(r.stage==='planned'?'<button class="btn" data-assign="'+esc(r.job)+'" aria-pressed="false">선택</button>':'')+'</td>':'')+'</tr>').join('');
   get('list').innerHTML=rows?'<div class="table-scroll"><table class="data"><thead><tr><th>운송일</th><th>상품차종 · 차대번호</th><th>구간</th><th>상태</th><th>기사 · 화물차번호</th>'+(edit?'<th>배정</th>':'')+'</tr></thead><tbody>'+rows+'</tbody></table></div>':'선택 기간에 차대번호가 등록된 상품차량이 없습니다. <button class="btn" data-planned>같은 기간 출발 예정 일정 보기</button>';
   columnOrder.bind(get('list'),()=>{page=0;drawList();});
  if(!rows)get('planned').onclick=onSchedule;
   if(pages>1){
    get('list').insertAdjacentHTML('beforeend','<div class="toolbar"><button class="btn" data-prev>이전</button><span>'+(page+1)+' / '+pages+'</span><button class="btn" data-next>다음</button></div>');
    get('prev').disabled=page===0;get('next').disabled=page+1===pages;
    get('prev').onclick=()=>{page--;drawList();};get('next').onclick=()=>{page++;drawList();};
   }
 }
 async function loadList(){
  const seq=++listVersion;
  try{
   const result=await workspaceRpc('mm_port_vin_read',{p_from:from,p_to:to});if(!host.isConnected||seq!==listVersion)return;
   vehicles=result;emptyList=!result.length;drawList();checkPlanned();
  }catch(e){msg('상품차량 명단 조회 실패 · '+e.message);}
 }
 get('refresh-list').onclick=()=>{crew?.select(null);loadList();};
 loadList();
 if(!edit)return counts.stop;
 crew=mountPortCrew(get('crew'),{reload:loadList,onSaved});
 get('list').onclick=e=>{
  const button=e.target.closest('[data-assign]');if(!button)return;
  const row=vehicles.find(r=>r.job===button.dataset.assign);if(!row||!crew.select(row))return;
  get('list').querySelectorAll('[data-assign]').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));
 };
 const form=get('entry'),file=get('file'),save=get('save'),preview=get('preview');
 get('stop-form').onsubmit=async e=>{
  e.preventDefault();const f=e.currentTarget,field=f.elements.stop,button=f.querySelector('button'),name=field.value.trim();
  if(!name||button.disabled)return;button.disabled=true;
  try{
   const r=await workspaceRpc('mm_port_directory',{p_name:name,p_active:true});
   directoryRequest=Promise.resolve(r);
   form.querySelector('#port-stop-names').innerHTML=r.stops.filter(s=>s.active).map(s=>'<option value="'+esc(s.name)+'"></option>').join('');
   field.value='';msg('거점 등록 완료 · '+name);
  }catch(err){msg(err.message);}finally{button.disabled=false;}
 };
 const refreshBrands=()=>{form.querySelector('#port-brand-names').innerHTML=brands[form.elements.service.value].map(b=>'<option value="'+esc(b)+'"></option>').join('');};
 const updatePreview=()=>{
  const legacy=!!pending.length&&pending[0].destination===undefined;
  get('legacy-dest').hidden=!legacy;form.elements.destination.required=legacy;
  save.disabled=saving||!pending.length;
  const groups=new Map();
  for(const r of pending){
   const name=r.destination||form.elements.destination.value.trim()||'공통 도착지 입력 필요';
   if(!groups.has(name))groups.set(name,new Set());groups.get(name).add(r.vin);
  }
  preview.textContent=pending.length?'도착지별 대수 · '+Array.from(groups,([name,vins])=>name+' '+vins.size+'대').join(' / '):'';
 };
 form.elements.day.value=todayStr()>=from&&todayStr()<=to?todayStr():from;
 refreshBrands();form.elements.service.onchange=()=>{form.elements.brand.value='';refreshBrands();updatePreview();};
 form.oninput=updatePreview;
 form.closest('details').ontoggle=e=>{if(e.currentTarget.open)getDirectory().catch(()=>{});};
 get('template').onclick=()=>downloadTemplate().catch(e=>msg(e.message));
 file.onchange=async()=>{
  const seq=++version;pending=[];updatePreview();msg('');if(!file.files[0])return;
  try{const items=await readVehicles(file.files[0]);if(seq===version){pending=items;updatePreview();}}
  catch(e){if(seq===version)msg(e.message);}
 };
 form.onsubmit=async e=>{
  e.preventDefault();if(saving||!pending.length)return;
  const {day,service,brand,origin}=Object.fromEntries(new FormData(form));
  const fallback=pending[0].destination===undefined?form.elements.destination.value.trim():null;
  if(!brand.trim()||!origin.trim()||pending.some(r=>!(r.destination||fallback)||(r.destination||fallback)===origin.trim())){msg('브랜드와 서로 다른 출발지·도착지를 입력하세요.');return;}
  saving=true;for(const input of form.elements)input.disabled=true;
  try{
   const r=await workspaceRpc('mm_port_vehicle_batch',{p_day:day,p_service:service,p_brand:brand.trim(),p_origin:origin.trim(),p_destination:fallback,p_vehicles:pending});
   pending=[];file.value='';directoryRequest=null;
   msg('신규 '+r.added+'대 · 기존 일치 '+r.unchanged+'건 · '+day+' '+origin+' 출발');
   counts.refresh();await loadList();await onSaved(day);
  }catch(err){msg(err.message);}finally{saving=false;for(const input of form.elements)input.disabled=false;updatePreview();}
 };
 return counts.stop;
}

