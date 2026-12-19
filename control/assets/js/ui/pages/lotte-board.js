import {clipboardRows,dayPlus,matchesPeriod,monthTab,readMonth,states} from '../../core/lotte-board.js';
import {seoulWorkday} from '../../core/data.js';
import {esc,nf,loadWorkbookLibrary} from '../../core/utils.js';
import {canOpenPage} from '../../core/workspace-access.js';
import {matchMany} from '../../core/multi-search.js';
import {workspaceProfile,supabaseMode,readLotteBoard} from '../../core/supabase-session.js';

const option=(v,t)=>'<option value="'+esc(v)+'">'+esc(t)+'</option>';
const b=(action,t)=>'<button type="button" class="btn btn-sm" data-act="'+action+'">'+t+'</button>';
const cell=v=>esc(v||'—');
const date=(day,raw)=>day?day.slice(5).replace('-','.'):(raw?esc(raw):'—');
const status=r=>'<span class="lt-mark lt-'+r.status+'">'+states[r.status]+'</span>';
function style(){
 if(document.querySelector('[data-lotte-style]'))return;
 const link=document.createElement('link');link.dataset.lotteStyle='';link.rel='stylesheet';
 const url=document.querySelector('link[href*="assets/css/app.css"]')?.href||location.href;
 link.href='./assets/css/lotte-board.css?v='+encodeURIComponent(new URL(url).searchParams.get('v')||'1');
 document.head.append(link);
}
export default function renderLotte(view){
 if(!supabaseMode()||!canOpenPage(workspaceProfile()?.role,'lotte-board')){
  view.innerHTML='<p class="card card-pad">직원 관제에서 관리자 또는 배차 담당자로 로그인해 주세요.</p>';return;
 }
 style();
 const today=seoulWorkday();
 view.innerHTML=`<section class="lt-board">
 <div class="lt-head"><div><strong>경부선 상행</strong><span class="lt-tag">별도 배차판</span>
 <p>출고일은 계산서 발행 기준입니다. 운송 일정은 출발일과 도착일을 따로 확인하세요.</p></div>
 <div class="lt-bar"><button class="btn btn-primary" type="button" data-act="open">배차표 불러오기</button></div></div>
 <div class="lt-load" data-box>
 <div class="lt-bar"><label>원본 탭 연월 <input type="month" data-month value="${today.slice(0,7)}"></label>
 <button type="button" class="btn btn-primary" data-act="sheet">구글시트 조회</button>
 <label class="lt-file">월별 엑셀 <input type="file" accept=".xlsx" data-file></label>
 <button type="button" class="btn" data-act="paste">복사한 표 읽기</button></div>
 <textarea data-paste rows="3" spellcheck="false" autocomplete="off" aria-label="롯데렌터카 월별 배차표 붙여넣기" placeholder="월별 배차 탭에서 머리글을 포함해 A~U열을 복사한 뒤 여기에 붙여넣으세요."></textarea>
 <p>선택한 연월의 배차 탭만 읽습니다. 현재 창에서만 조회하며 원본·수입차 원장·정산·기사 앱에 저장하지 않습니다.</p>
 </div>
 <div class="lt-message" role="status" aria-live="polite" data-msg></div>
 <div data-panel hidden>
 <div class="lt-source"><strong data-source></strong><span data-count></span>${b('clear','자료 닫기')}</div>
 <div class="lt-tiles" data-tiles></div>
 <div class="lt-search">
 <div class="lt-bar">
 <select data-period aria-label="조회 기준">${[['all','월 탭 전체'],['span','운송 기간과 겹치는 배차'],['trip','출발 또는 도착일'],['start','출발일'],['end','도착일'],['bill','출고일 · 계산서'],['pending','일정 미정 · 전체']].map(a=>option(...a)).join('')}</select>
 <input data-from aria-label="조회 시작일" type="date" value="${dayPlus(today,-6)}"> ~ <input data-to aria-label="조회 종료일" type="date" value="${today}">
 ${b('today','오늘')+b('next','내일')+b('week','최근 7일')+b('ahead','향후 7일')+b('all','월 탭 전체')}</div>
 <div class="lt-bar"><input type="search" data-q aria-label="계약번호, 차대번호, 임판, 기사, 지역 검색" placeholder="계약번호 · 차대번호 · 임판 · 기사 · 지역">
 <select data-origin aria-label="출고장"></select><select data-via aria-label="경유지"></select>
 <select data-state aria-label="운송일 입력 상태">${option('','모든 상태')+Object.entries(states).map(a=>option(...a)).join('')}</select>
 <select data-sort aria-label="정렬 기준">${[['line','원본 순서'],['start','출발일순'],['end','도착일순'],['bill','출고일순'],['via','경유지순'],['driver','기사순']].map(a=>option(...a)).join('')}</select>${b('reset','조건 초기화')}</div></div>
 <div class="lt-result"><b data-result></b><span data-note></span></div>
 <div class="lt-scroll" role="region" aria-label="롯데렌터카 배차 목록" tabindex="0"><table><thead><tr><th>상태 · 행</th><th>출고장 → 경유지</th><th>계약번호 · 차종명</th><th>차대번호 · 임판</th><th>탁송기사</th><th>출발일</th><th>도착일</th><th>출고일<br>계산서 기준</th><th>전산처리</th><th>비고</th></tr></thead><tbody data-body></tbody></table></div>
 <div class="lt-pages">${b('prev','이전')}<span data-page></span>${b('nextPage','다음')}</div>
 </div></section>`;
 const root=view.querySelector('.lt-board'),el=k=>root.querySelector('[data-'+k+']'),act=k=>root.querySelector('[data-act="'+k+'"]');
 let data=null,page=0,request=0,show=[],pageSize=60;
 function msg(s,err=false){el('msg').textContent=s;el('msg').classList.toggle('lt-error',err)}
 async function loadSheet(){
  const month=el('month').value;
  if(!month)return msg('먼저 원본 탭의 연월을 선택하세요.',true);
  const id=++request;
  const errors={SHARING:'원본 시트를 읽지 못했습니다. 파일 위치와 회사 서버의 뷰어 권한을 확인하세요. 월별 엑셀 또는 A~U열 붙여넣기로 조회할 수 있습니다.',TAB:'지정한 월의 배차 탭이 없거나 여럿입니다. 탭 이름을 확인하세요.',LAYOUT:'배차 탭 또는 열 구성이 달라 조회를 보류했습니다.',SIZE:'자료가 없거나 월별 조회 한도를 넘었습니다.',DELAY:'원본 조회가 지연되고 있습니다. 잠시 후 다시 시도하세요.'};
  act('sheet').disabled=true;
  msg(month+' 배차 탭을 읽고 있습니다.');
  try{
   const res=await readLotteBoard(month);
   if(id!==request||!root.isConnected)return;
   if(res?.problem)return msg(errors[res.problem]||errors.DELAY,true);
   if(res?.month!==month||!Array.isArray(res.rows))return msg(errors.LAYOUT,true);
   const at=new Date(res.at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'});
   install(res.rows,month,'구글시트 · '+at+' 조회'+(res.hidden?' · 숨김 '+nf(res.hidden)+'행 제외':''));
  }catch(e){
   if(id===request&&root.isConnected)msg(e.status===403?'이 계정은 롯데 배차 조회 권한이 없습니다.':e.status===401?'직원 로그인 상태를 확인하세요.':'원본 연결을 확인하세요. 현재 조회한 자료는 유지합니다.',true);
  }finally{act('sheet').disabled=false}
 }
 function reset(){
  for(const k of ['q','state','origin','via'])el(k).value='';
  el('sort').value='line';el('period').value='all';el('from').value=dayPlus(today,-6);el('to').value=today;page=0;
 }
 function schedule(mode){
  if(!['start','end','bill','trip','span'].includes(el('period').value))el('period').value='span';
  const first=mode==='week'?-6:mode==='next'?1:0;
  el('from').value=dayPlus(today,first);el('to').value=dayPlus(today,mode==='ahead'?6:mode==='next'?1:0);
 }
 function install(matrix,month,source){
  const next=readMonth(matrix,month);
  for(const r of next.rows)r.find=[r.ref,r.contract,r.origin,r.via,r.vin,r.plate,r.model,r.driver,r.note,r.first,r.driver1,r.second,r.driver2,r.extra].join(' ');
  data=next;reset();
  for(const [k,label] of [['origin','출고장'],['via','경유지']])el(k).innerHTML=option('','전체 '+label)+[...new Set(data.rows.map(r=>r[k]).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ko')).map(x=>option(x,x)).join('');
  el('source').textContent=month+' 배차 · '+source;
  el('count').textContent='계약번호 입력 '+nf(data.rows.length)+'행 · 계약번호 없는 '+nf(data.blankContracts)+'행 제외';
  el('panel').hidden=false;el('box').hidden=true;el('paste').value='';el('file').value='';msg('');paint();
 }
 async function loadExcel(file){
  if(!file)return;
  const id=++request,month=el('month').value;
  const current=()=>id===request&&root.isConnected;
  msg('월별 머리글과 자료를 확인하는 중입니다.');
  try{
   if(!/\.xlsx$/i.test(file.name)||file.size>20*1024*1024)throw Error('20MB 이하 .xlsx 파일 또는 월 탭 복사 기능을 이용하세요.');
   const X=await loadWorkbookLibrary(),buffer=await file.arrayBuffer();if(!current())return;
   const opts={type:'array',cellHTML:false,cellFormula:false,bookVBA:false};
   const tabs=X.read(buffer,{...opts,bookSheets:true}).SheetNames.filter(t=>monthTab(t)===month);
   if(tabs.length!==1)throw Error('선택 연월에 맞는 배차 탭이 하나여야 합니다. 원본 탭 이름과 연월을 확인하세요.');
   const wb=X.read(buffer,{...opts,sheets:tabs,sheetRows:10002}),sh=wb.Sheets[tabs[0]];
   const ref=sh?.['!fullref']||sh?.['!ref'];if(!ref)throw Error('선택한 월의 시트가 비어 있습니다.');
   const last=X.utils.decode_range(ref).e.r;
   if(last>10000)throw Error('10,000행 이내로 나누어 조회하세요.');
   const rows=X.utils.sheet_to_json(sh,{header:1,range:{s:{r:0,c:0},e:{r:last,c:20}},defval:'',blankrows:true,raw:false});
   if(wb.Workbook?.WBProps?.date1904)throw Error('날짜 형식을 확인하기 위해 월 탭을 복사해서 조회하세요.');
   for(let i=1;i<rows.length;i++)for(const key of ['H','I','J','S','T']){
    const cell=sh[key+(i+1)];if(cell?.t==='n'&&cell.v>=36525&&cell.v<73051)rows[i][key.charCodeAt(0)-65]=cell.v;
   }
   if(current())install(rows,month,'엑셀');
  }catch(e){if(current())msg(/20MB|탭|10,000|계약번호|시트가 비어/.test(e.message)?e.message:'엑셀을 읽지 못했습니다. 파일 형식과 배차 탭을 확인하세요.',true)}
  finally{if(current())el('file').value=''}
 }
 function paint(){
  if(!data)return;
  const all=data.rows,mode=el('period').value,from=el('from').value,to=el('to').value;
  const ranged=!['all','pending'].includes(mode);
  el('from').disabled=el('to').disabled=!ranged;
  const bad=ranged&&(!from||!to||from>to);
  const q=el('q').value;
  const base=all.filter(r=>(!el('origin').value||r.origin===el('origin').value)&&(!el('via').value||r.via===el('via').value)&&matchMany(r.find,q));
  const tiles=[['all','월 탭 전체',base.length],['start','오늘 출발',base.filter(r=>r.start===today&&r.status!=='cancel').length],['end','오늘 도착',base.filter(r=>r.end===today&&r.status!=='cancel').length],['pending','일정 미정',base.filter(r=>matchesPeriod(r,'pending')).length],['check','확인 필요',base.filter(r=>r.status==='check').length],['cancel','취소',base.filter(r=>r.status==='cancel').length]];
  const selected=mode==='all'?(el('state').value||'all'):mode==='pending'&&!el('state').value?'pending':from===today&&to===today&&!el('state').value?mode:'';
  el('tiles').innerHTML=tiles.map(([id,label,n])=>'<button type="button" aria-pressed="'+(selected===id)+'" data-tile="'+id+'">'+label+'<b>'+nf(n)+'<small>건</small></b></button>').join('');
  const key=el('sort').value;
  show=bad?[]:base.filter(r=>matchesPeriod(r,mode,from,to)&&(!el('state').value||el('state').value===r.status)&&(!['span','trip','start','end'].includes(mode)||el('state').value==='cancel'||r.status!=='cancel'));
  if(key!=='line')show.sort((a,b)=>!a[key]&&!b[key]?a.line-b.line:!a[key]?1:!b[key]?-1:a[key].localeCompare(b[key],'ko')||a.line-b.line);
  el('result').textContent=bad?'조회 시작일과 종료일을 확인하세요.':el('period').selectedOptions[0].textContent+' · '+nf(show.length)+'건';
  el('note').textContent=mode==='span'?'선택한 월 탭에서 출발~도착 사이도 포함합니다. 날짜가 하나뿐이면 입력된 날만 표시합니다.':'일정은 입력 기준이며 전산처리와 실제 운송 완료는 구분됩니다.';
  const pages=Math.max(1,Math.ceil(show.length/pageSize));page=Math.max(0,Math.min(page,pages-1));
  el('body').innerHTML=show.slice(page*pageSize,(page+1)*pageSize).map(r=>{
   const serial=/^[A-Za-z0-9-]{5,17}$/.test(r.vin);
   const notes=[...r.warnings,!serial?r.vin:'',r.note,r.extra].filter(Boolean).join(' · ');
   return '<tr><td><button type="button" data-detail="'+r.line+'" aria-expanded="false">'+status(r)+'<small>'+r.line+'행  ＋</small></button></td><td><b>'+cell(r.origin)+'</b><small>→ '+cell(r.via)+'</small></td><td>'+cell(r.contract)+'<small>'+cell(r.model)+'</small></td><td>'+cell(serial?r.vin:'')+'<small>'+cell(r.plate)+'</small></td><td>'+cell(r.status==='cancel'?'':r.driver)+'</td><td>'+date(r.start,r.departure)+'</td><td>'+date(r.end,r.arrival)+'</td><td>'+date(r.bill,r.invoice)+'</td><td>'+cell(r.system)+'</td><td>'+cell(notes)+'</td></tr>';
  }).join('')||'<tr><td colspan="10">조건에 맞는 배차가 없습니다. 월 탭 전체 또는 일정 미정을 확인하세요.</td></tr>';
  el('page').textContent=(page+1)+' / '+pages+' 쪽';act('prev').disabled=!page;act('nextPage').disabled=page>=pages-1;
  root.querySelector('.lt-scroll').scrollTop=0;
 }
 root.addEventListener('input',e=>{if(e.target.matches('[data-q]')){page=0;paint()}});
 root.addEventListener('change',e=>{
  if(e.target===el('file'))return loadExcel(e.target.files[0]);
  if(e.target===el('month')){request++;el('file').value='';el('paste').value='';msg('선택한 연월의 자료를 새로 불러오세요.');return}
  if(e.target.closest('.lt-search')){page=0;paint()}
 });
 root.addEventListener('click',e=>{
  const button=e.target.closest('button');if(!button)return;
  const {act:a,tile,detail}=button.dataset;
  if(a==='sheet')return loadSheet();
  if(a==='open'){el('box').hidden=data?!el('box').hidden:false;if(!el('box').hidden)el('paste').focus();return}
  if(a==='paste'){request++;try{install(clipboardRows(el('paste').value),el('month').value,'붙여넣기')}catch(err){msg(err.message,true)}return}
  if(!data)return;
  if(a==='clear'){request++;data=null;show=[];el('panel').hidden=true;el('box').hidden=false;el('body').replaceChildren();el('paste').value='';el('file').value='';el('origin').replaceChildren();el('via').replaceChildren();el('q').value='';msg('조회 자료를 닫았습니다.');return}
  if(detail){
    const r=show.find(x=>x.line===Number(detail));if(!r)return;
    const tr=button.closest('tr'),opened=button.getAttribute('aria-expanded')==='true';button.setAttribute('aria-expanded',String(!opened));
    button.querySelector('small').textContent=r.line+'행  '+(opened?'＋':'−');
    if(opened){tr.nextElementSibling?.remove();return}
    const fields=[['원본 첫 열',r.ref],['원본 차대번호 칸',r.vin],['출고일 · 계산서',r.bill||r.invoice],['출발일',r.start||r.departure],['도착일',r.end||r.arrival],['실출문일',r.gate],['재출문일',r.reGate],['1차 지역 / 기사',[r.first,r.driver1].filter(Boolean).join(' / ')],['2차 지역 / 기사',[r.second,r.driver2].filter(Boolean).join(' / ')],['순번',r.order],['비고',r.note],['추가 메모',r.extra]];
    tr.insertAdjacentHTML('afterend','<tr><td colspan="10"><dl>'+fields.map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+cell(v)+'</dd></div>').join('')+'</dl></td></tr>');return;
  }
  if(a==='prev'||a==='nextPage')page+=a==='prev'?-1:1;
  else{
   page=0;
   if(a==='reset')reset();
   if(a==='all'||tile){el('period').value='all';el('state').value=''}
   if(tile==='start'||tile==='end'){el('period').value=tile;schedule('today')}
   if(tile==='check'||tile==='cancel')el('state').value=tile;
   if(tile==='pending')el('period').value='pending';
   if(['today','next','week','ahead'].includes(a))schedule(a);
  }
  paint();
 });
}
