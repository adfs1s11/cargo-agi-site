import {esc,loadWorkbookLibrary} from '../core/utils.js';
import {workspaceRpc,workspaceProfile} from '../core/supabase-session.js';
import {inspectionRows,inspectionSheets} from '../core/tesla-inspection.js';

const fmt=v=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).format(new Date(v));
const state={hold:'일괄 반영 대기',waiting:'배차 대기',ambiguous:'배차 중복',conflict:'위치 충돌',sent:'위치 반영'};
const photo=async file=>{
 if(file.size>25000000)throw Error('사진은 한 장당 25MB 이내로 선택하세요.');
 const image=await createImageBitmap(file);
 try{
  const canvas=document.createElement('canvas');
  for(const w of [1600,1280,960,720]){
   const scale=Math.min(1,w/Math.max(image.width,image.height));
   canvas.width=Math.max(1,Math.round(image.width*scale));canvas.height=Math.max(1,Math.round(image.height*scale));
   canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
   const data=canvas.toDataURL('image/jpeg',.8).split(',')[1];
   if(data.length<=520000)return data;
  }
  throw Error('사진 용량을 줄여 주세요.');
 }finally{image.close();}
};
export function mountInspection(host,api,call=(p_action,p_day,p_data={})=>workspaceRpc('mm_tesla_inspection',{p_action,p_day,p_data}),manager=['admin','dispatch'].includes(workspaceProfile()?.role)){
 const box=document.createElement('section');box.className='role-card ti';
 host.prepend(box);
 box.innerHTML=`
 <div class="row-between"><strong>테슬라 검수 목록</strong><button class="btn" type="button" data-reload>새로고침</button></div>
 <select data-days aria-label="검수일과 운송일"><option>목록 확인 중…</option></select>
 <p role="status" data-info></p><div data-report hidden></div>
 <details data-search hidden><summary>차량 찾기 · 검수 진행 현황</summary>
 <div class="ti-row"><input data-key type="search" placeholder="차대번호·위치" aria-label="차대번호 또는 위치 검색">
 <select data-filter aria-label="검수 상태"><option value="">전체</option><option value="todo">미검수</option><option value="done">검수 완료</option><option value="issue">사진·리마크</option><option value="wait">배차 대기</option><option value="review">충돌·중복</option><option value="sent">반영 완료</option></select></div>
 <p data-result></p><div class="ti-list"></div><button class="btn" type="button" data-more>더 보기</button></details>
 ${manager?'<details data-upload><summary>검수 엑셀 등록</summary><p>Daily Inspection List에서 한 시트를 선택하세요. 기존 검수 기록은 유지하고 새 차량만 추가합니다. 배차 오더는 생성되지 않습니다.</p><input type="file" accept=".xlsx" data-book><select hidden data-sheet aria-label="검수 시트"></select><p data-preview></p><button type="button" class="btn btn-primary" data-import hidden>검수 목록에 등록</button></details>':''}`;
 const q=s=>box.querySelector(s),sel=q('[data-days]'),info=q('[data-info]'),report=q('[data-report]'),search=q('[data-search]'),list=q('.ti-list');
 const now=()=>fmt(Date.now()).slice(0,10);
 let days=[],day='',rows=[],loading=true,busy=false,failed=false,seq=0,limit=40,editor=null,changed=false;
 const unlock=()=>{busy=false;box.querySelectorAll('button,input,select').forEach(b=>b.disabled=false);};
 const lock=()=>{busy=true;box.querySelectorAll('button,input,select').forEach(b=>b.disabled=true);};
 function allowReset(){
  if(busy||changed&&!confirm('저장하지 않은 검수 입력을 닫을까요?'))return false;
  editor=null;changed=false;return true;
 }
 function showList(){
  const needle=q('[data-key]').value.trim().toUpperCase(),filter=q('[data-filter]').value;
  const found=rows.filter(r=>(!needle||[r.vin,r.planned,r.position].join(' ').toUpperCase().includes(needle))&&(!filter||({
   todo:!r.checked,done:r.checked,issue:r.photos||r.remark,wait:r.checked&&['hold','waiting'].includes(r.sync),review:['ambiguous','conflict'].includes(r.sync),sent:r.sync==='sent'
  })[filter]));
  q('[data-result]').textContent=found.length+'대';
  list.innerHTML=found.slice(0,limit).map(r=>'<button type="button" data-car="'+esc(r.vin)+'"><b>'+esc(r.vin.slice(-7))+'</b> · '+esc(r.position||'미검수')+' · '+esc(r.checked?state[r.sync]:'위치 미입력')+'<small>'+esc(r.vin)+' · 예정 '+esc(r.planned||'없음')+(r.photos?' · 사진 '+r.photos:'')+(r.remark?' · '+esc(r.remark):'')+'</small></button>').join('');
  q('[data-more]').hidden=found.length<=limit;
 }
 async function refresh(want,notice=''){
  const token=++seq;loading=true;failed=false;box.dataset.ready='no';rows=[];report.hidden=search.hidden=true;sel.disabled=true;
  info.textContent='검수 목록 확인 중…';
  try{
   days=await call('days',null);if(token!==seq)return;
   const auto=days.find(x=>x.inspect===now())||days.filter(x=>x.inspect<=now()&&x.day>=now()).at(-1);
   day=want===undefined?auto?.day||'':want;
   sel.innerHTML=days.map(x=>'<option value="'+esc(x.day)+'">검수 '+esc(x.inspect.slice(5))+' · 운송 '+esc(x.day)+'</option>').join('')+'<option value="">기존 배차 직접 조회</option>';
   if(day&&!days.some(x=>x.day===day))throw Error('선택한 검수일이 없습니다.');
   sel.value=day;
   if(!day){info.textContent=days.length?'기존 배차에 직접 저장합니다. 사전 검수는 위에서 날짜를 선택하세요.':'등록된 검수 목록이 없습니다. 기존 배차를 조회할 수 있습니다.';return;}
   const data=await call('list',day);if(token!==seq)return;rows=data.rows;
   const done=rows.filter(r=>r.checked).length,sent=rows.filter(r=>r.sync==='sent').length,review=rows.filter(r=>['ambiguous','conflict'].includes(r.sync)).length;
   info.textContent=(notice?notice+' · ':'')+(data.released?'일괄 반영 시작 · '+(data.reason==='complete'?'전체 검수 완료':'마감 시각 경과'):'전체 검수 완료 또는 '+fmt(data.cutoff)+'에 위치 일괄 반영');
   report.hidden=search.hidden=false;
   report.innerHTML='<div class="ti-result"><b>검수 '+done+' / '+rows.length+'대 · 미검수 '+(rows.length-done)+'대</b><p>위치 반영 '+sent+' · 대기 '+(done-sent-review)+' · 확인 필요 '+review+'</p><p>'+(data.last?'최근 대조 '+fmt(data.last):'실제 배차와 연결된 차량의 위치만 반영됩니다.')+'</p></div>';
   showList();
  }catch(e){failed=true;info.textContent=(e.message||'검수 목록 조회 실패')+' · 새로고침으로 다시 확인하세요.';}
  finally{if(token===seq){loading=false;sel.disabled=false;box.dataset.ready='yes';}}
 }
 function reset(want){if(!allowReset()){sel.value=day;return;}api.clear();search.open=false;q('[data-key]').value=q('[data-filter]').value='';limit=40;refresh(want);}
 q('[data-reload]').onclick=()=>reset(failed?undefined:day);
 sel.onchange=()=>reset(sel.value);
 q('[data-filter]').onchange=q('[data-key]').oninput=()=>{limit=40;showList();};
 q('[data-more]').onclick=()=>{limit+=40;showList();};
 list.onclick=e=>{const b=e.target.closest('[data-car]');if(b&&!busy&&allowReset()){search.open=false;api.open(b.dataset.car);}};
 if(manager){
  const file=q('[data-book]'),sheet=q('[data-sheet]'),preview=q('[data-preview]'),send=q('[data-import]');
  let book,options,selected;
  function previewSheet(){
   selected=null;send.hidden=true;
   try{
    const meta=options[Number(sheet.value)],items=inspectionRows(book.Sheets[meta.name]);
    selected={...meta,rows:items};
    preview.textContent='검수일 '+meta.inspect+' · 운송일 '+meta.day+' · '+items.length+'대. 연도와 운송일을 확인하세요. 예정 위치는 자동 확정되지 않습니다.';
    send.hidden=false;
   }catch(e){preview.textContent=e.message;}
  }
  file.onchange=async()=>{
   selected=null;send.hidden=sheet.hidden=true;const f=file.files[0];if(!f)return;
   lock();preview.textContent='시트 확인 중…';
   try{
    if(!/\.xlsx$/i.test(f.name)||f.size>15000000)throw Error('15MB 이하의 xlsx 파일을 선택하세요.');
    const X=await loadWorkbookLibrary();
    book=X.read(await f.arrayBuffer(),{type:'array',cellHTML:false});
    options=inspectionSheets(book,now());
    if(!options.length)throw Error('검수일·출고일과 차대번호 열이 있는 시트를 확인하세요.');
    sheet.innerHTML=options.map((x,i)=>'<option value="'+i+'">'+esc(x.name)+' → '+esc(x.day)+'</option>').join('');
    sheet.selectedIndex=options.length-1;sheet.hidden=false;previewSheet();
   }catch(e){preview.textContent=e.message;}finally{unlock();}
  };
  sheet.onchange=previewSheet;
  send.onclick=async()=>{
   if(!selected||busy)return;
   const s=selected;
   if(!confirm(s.day+' 운송분 '+s.rows.length+'대를 검수 전용 목록에 등록할까요?')||!allowReset())return;
   api.clear();lock();
   try{
    const r=await call('import',s.day,{inspect:s.inspect,rows:s.rows});
    file.value='';send.hidden=sheet.hidden=true;book=selected=null;
    preview.textContent='신규 '+r.added+'대 · 기존 '+r.existing+'대 유지';q('[data-upload]').open=false;
    await refresh(s.day,preview.textContent);
   }catch(e){preview.textContent=e.message;}finally{unlock();}
  };
 }
 function edit(vin,area,status,picker){
  if(loading||busy||failed){status.textContent=failed?'검수 목록을 먼저 새로고침하세요.':'목록 확인 후 다시 시도하세요.';return true;}
  if(!day)return false;
  const r=rows.find(x=>x.vin===vin);
  if(!r){status.textContent='선택한 검수 목록에 없는 차량입니다. 검수일과 차대번호를 확인하세요.';return true;}
  const readonly=day<now(),target=day;
  area.innerHTML=`<section class="ti-edit role-card"><strong>${esc(vin)} · ${esc(day)} 운송</strong>
  <p>예정 위치 ${esc(r.planned||'없음')}${r.hint?' · 엑셀 실제위치 '+esc(r.hint):''}</p>
  <p>${r.checked?esc(fmt(r.checked))+' 검수 · '+esc(state[r.sync]):'미검수'}</p>
  <label>실제 위치<input maxlength="120" data-loc placeholder="아래 구역 선택 또는 직접 입력"></label>
  <label>특이사항 / 리마크<textarea data-note maxlength="300" rows="2" placeholder="예) 좌측 도어 흠집"></textarea></label>
  <div data-saved></div><div data-new></div>
  <div class="ti-files"><label class="btn">사진 촬영<input hidden type="file" accept="image/*" capture="environment"></label>
  <label class="btn">앨범 선택<input hidden type="file" multiple accept="image/*"></label></div>
  <p data-count></p><p data-error role="alert"></p><button type="button" class="btn btn-primary" data-check>검수 저장</button></section>`;
  const el=area.firstElementChild,get=s=>el.querySelector(s),loc=get('[data-loc]'),note=get('[data-note]'),err=get('[data-error]'),send=get('[data-check]');
  loc.value=r.position||'';note.value=r.remark||'';
  loc.oninput=note.oninput=()=>{changed=true;};
  const images=[];let converting=false;
  editor={fill:value=>{if(!readonly&&!busy){loc.value=value;changed=true;send.scrollIntoView({block:'center'});}}};
  function render(){
   get('[data-new]').innerHTML=images.map((s,i)=>'<img alt="추가 사진" src="data:image/jpeg;base64,'+s+'"><button type="button" class="btn" data-remove="'+i+'">사진 빼기</button>').join('');
   get('[data-count]').textContent='사진 '+(r.photos+images.length)+' / 3장';
   get('.ti-files').hidden=readonly||r.photos+images.length>=3;
  }
  get('[data-new]').onclick=e=>{if(e.target.dataset.remove!==undefined&&!busy){images.splice(+e.target.dataset.remove,1);render();}};
  render();
  if(r.photos)call('photos',day,{vin}).then(a=>{for(const src of a){const img=new Image();img.alt='등록한 검수 사진';img.src='data:image/jpeg;base64,'+src;get('[data-saved]').append(img);}}).catch(()=>{err.textContent='사진을 불러오지 못했습니다. 다시 조회하세요.';});
  if(readonly){loc.readOnly=note.readOnly=true;send.hidden=true;status.textContent='지난 운송일 · 조회 전용';}
  else{
   status.textContent='실제 위치를 확인한 뒤 검수 저장을 누르세요.';
   api.draw();
  }
  el.scrollIntoView({block:'start'});
  for(const input of el.querySelectorAll('[type=file]'))input.onchange=async()=>{
   const files=Array.from(input.files);input.value='';
   if(converting||busy||!files.length)return;
   if(files.length+r.photos+images.length>3){err.textContent='사진은 차량당 최대 3장입니다.';return;}
   converting=true;send.disabled=true;changed=true;err.textContent='사진 준비 중…';
   try{for(const f of files)images.push(await photo(f));err.textContent='';}
   catch{err.textContent='사진을 준비하지 못했습니다. 다른 사진을 선택하세요.';}
   finally{render();converting=false;send.disabled=false;}
  };
  send.onclick=async()=>{
   if(busy||converting||readonly||!el.isConnected)return;
   const position=loc.value.trim();
   if(!position){err.textContent='실제 위치를 입력하세요.';loc.focus();return;}
   lock();send.disabled=true;loc.disabled=note.disabled=true;err.textContent='검수 기록 저장 중…';
   try{
    const result=await call('save',target,{vin,rev:r.rev,position,remark:note.value.trim(),images});
    if(result?.position!==position||result.vin!==vin||result.rev!==r.rev+1)throw Error('저장 결과를 다시 확인하세요.');
    changed=false;editor=null;api.clear(position+' 검수 저장 완료 · 다음 차량을 확인하세요.');
    await refresh(target);host.scrollIntoView({block:'start'});
   }catch(e){err.textContent=(e.message||'저장 확인 실패')+' · 입력 내용을 확인하세요.';}
   finally{unlock();send.disabled=loc.disabled=note.disabled=false;}
  };
  return true;
 }
 refresh();
 return {edit,allowReset,fill(value){if(!editor)return false;editor.fill(value);return true;},active:()=>!!editor};
}
