// Staff list ordering only. Never change a ledger, a saved route or a form's model.
const collator=new Intl.Collator('ko-KR',{numeric:true,sensitivity:'base'});
const bindings=new WeakMap(), local=new WeakMap();
const action=/^(선택|전체 선택|페이지 선택|체크|계정 관리|기사 · 차량 조회|관리|작업|조작|기능|편집|수정|삭제|상세|상세보기|바로가기|조회|메뉴|버튼|배정|발급|저장|실행|처리 버튼|링크|열기|동작|사진|다운로드|전송|해제|보기)$/;
function key(raw){
  if(typeof raw==='number'&&Number.isFinite(raw))return raw;
  const s=String(raw??'').trim().replace(/\s+/g,' ');
  if(!s||/^(?:[-–—]+|없음|미입력|미기재|미등록|미확인|자료 없음|실적 확인 전|위치 미등록|조회 중…)$/.test(s))return null;
  const number=s.match(/^(?:₩\s*)?([+\-−]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*(?:원|건|명|차|대|회전|회|일|점|%|km|톤|kg|시간|분|곳|행)?(?:$|\s+[·/(]|\s+(?:VAT|부가세|편성|보기))/i);
  if(number)return Number(number[1].replaceAll(',','').replace('−','-'));
  const d=s.match(/^(\d{4})[.\-/년]\s*(\d{1,2})[.\-/월]\s*(\d{1,2})(?:일|\.)?(?:[T ]+(오전|오후)?\s*(\d{1,2})(?:시\s*|:)(\d{1,2})(?:분|:(\d{1,2}))?)?(?:$|\D)/);
  if(d)return Date.UTC(+d[1],+d[2]-1,+d[3],d[4]?(+d[5]%12+(d[4]==='오후'?12:0)):+d[5]||0,+d[6]||0,+d[7]||0);
  return s;
}
export function orderedRows(rows,value,dir){
  if(!dir||rows.length<2)return rows;
  const pairs=rows.map(row=>({row,k:key(value(row))}));
  pairs.sort(({k:a},{k:b})=>{
    if(a===b)return 0;
    if(a===null||b===null)return a===null?1:-1;
    if(typeof a!==typeof b)return typeof a==='number'?-1:1;
    return dir*(typeof a==='number'?a-b:collator.compare(a,b));
  });
  return pairs.map(p=>p.row);
}
function next(state,i){
  state.dir=state.col!==i||!state.dir?1:state.dir===1?-1:0;
  state.col=i;
}
function label(header){return header.textContent.trim().replace(/\s+/g,' ')}
function decorate(table,state){
  const head=table.tHead;
  if(!head||head.rows.length!==1||head.querySelector('[data-sort],[data-kg-sort],.th-sort'))return;
  for(const th of head.rows[0].cells){
    const name=label(th);
    if(th.tagName!=='TH'||!name||th.colSpan!==1||action.test(name)||th.querySelector('input,select,button,a,textarea,label')||th.onclick||th.hasAttribute('data-no-sort'))continue;
    const dir=state?.col===th.cellIndex?state.dir:0;
    const hint=dir===1?'내림차순':dir===-1?'기본 순서':'오름차순';
    if(!th.hasAttribute('data-list-sort')){
      th.dataset.listSort='';th.tabIndex=0;
      if(!th.scope)th.scope='col';
      if(th.title)th.dataset.listHint=th.title;
    }
    th.setAttribute('aria-sort',dir===1?'ascending':dir===-1?'descending':'none');
    th.title=(th.dataset.listHint?th.dataset.listHint+' · ':'')+name+' · '+hint+'으로 정렬';
  }
}
// Paginated views sort the filtered source before slicing it. Each view has its own state.
export function listOrder(){
  const state={col:-1,dir:0};
  return {
    rows(list,fields){return orderedRows(list,r=>fields(r)[state.col],state.dir)},
    bind(host,redraw){
      const table=host?.closest('table')||host?.querySelector('table');
      if(!table)return;
      bindings.set(table,i=>{
        next(state,i);
        redraw();
      });
      decorate(table,state);
    }
  };
}
function cellValue(td){
  if(!td)return '';
  if(td.hasAttribute('data-sort-value'))return td.dataset.sortValue;
  const input=td.querySelector('select,input:not([type=checkbox],[type=radio],[type=hidden])');
  if(input)return input.selectedOptions?.[0]?.textContent??input.value;
  const name=td.querySelector('button.row-detail');
  if(name?.textContent.trim())return name.textContent;
  const first=td.firstElementChild;
  if(first&&first===td.firstChild&&first.matches('b,strong,a,span,div,button,time')&&first.textContent.trim())return first.textContent;
  if(td.childElementCount&&td.firstChild?.nodeType===3&&td.firstChild.textContent.trim())return td.firstChild.textContent;
  return td.textContent;
}
function eligible(table){
  return table.tHead&&table.tBodies.length===1&&!table.closest('[data-no-sort],.kg-scroll,#board-scroll,.product-compare-table,.map-table')&&
    !table.tHead.querySelector('[data-sort],[data-kg-sort],.th-sort,[aria-sort]:not([data-list-sort])')&&
    !table.querySelector('tbody [contenteditable=true],tbody tr[draggable=true],tbody [rowspan]:not([rowspan="1"])');
}
function sortBody(table,state){
  const body=table.tBodies[0],rows=[...body.rows];
  if(!rows.length)return;
  const headers=[...table.tHead.rows[0].cells];
  const shown=headers.filter(h=>!h.hidden);
  if(headers[state.col]?.hidden){
    state.dir=0;
    decorate(table,state);
  }
  const index=row=>row.cells.length===headers.length?state.col:shown.indexOf(headers[state.col]);
  const original=state.base;
  if(original&&rows.length===original.length&&rows.every((r,i)=>r===state.last[i])&&state.applied===state.dir&&state.column===state.col)return;
  // A refreshed body establishes a new default order. Preserve headings and totals.
  const known=original&&new Set(original);
  if(!known||original.length!==rows.length||rows.some(r=>!known.has(r)))state.base=rows;
  let part=[],out=[];
  const flush=()=>{for(const row of orderedRows(part,r=>cellValue(r.cells[index(r)]),state.dir))out.push(row);part=[]};
  for(const row of state.base){
    const first=row.cells[0];
    if(!first||(row.cells.length!==headers.length&&row.cells.length!==shown.length)||/^(?:총계|합계|소계|전체 합계|총 합계)$/.test(first.textContent.trim())||row.matches('.total,.subtotal,.sc-total-row,[data-fixed-row]')){
      flush();out.push(row);
    }else part.push(row);
  }
  flush();
  state.last=out;state.applied=state.dir;state.column=state.col;
  if(out.some((r,i)=>rows[i]!==r)){
    const frag=document.createDocumentFragment();
    for(const row of out)frag.appendChild(row);
    body.appendChild(frag);
  }
}
export function installListOrder(){
  function prepare(table){
    if(!table.isConnected||bindings.has(table)||!eligible(table))return;
    const state=local.get(table);
    decorate(table,state);
    if(state&&state.dir&&table.tHead.rows.length===1&&!table.querySelector('tbody [colspan] input,tbody [colspan] form'))sortBody(table,state);
  }
  const observer=new MutationObserver(records=>{
    const tables=new Set();
    for(const m of records){
      const parent=m.target;
      if(parent.matches?.('table,thead,tbody,thead tr'))tables.add(parent.closest('table'));
      for(const node of m.addedNodes){
        if(node.nodeType!==1||node.matches('tr,td,th,tbody,thead'))continue;
        if(node.matches('table'))tables.add(node);
        else if(node.childElementCount)for(const table of node.querySelectorAll('table'))tables.add(table);
      }
    }
    for(const t of tables)if(t)prepare(t);
  });
  function activate(e){
    if(e.defaultPrevented||e.type==='keydown'&&(!['Enter',' '].includes(e.key)||e.repeat))return;
    const th=e.target.closest?.('th[data-list-sort]');
    if(!th||e.target.closest('button,input,select,a,label'))return;
    const table=th.closest('table');
    if(!table||!table.isConnected)return;
    e.preventDefault();
    const apply=bindings.get(table);
    if(apply){
      const i=th.cellIndex,scope=table.closest('dialog,.modal,#view')||document;
      const pos=[...scope.querySelectorAll('table')].indexOf(table);
      apply(i);
      if(!th.isConnected)scope.querySelectorAll('table')[pos]?.tHead?.rows[0]?.cells[i]?.focus({preventScroll:true});
      return;
    }
    if(!eligible(table)||table.querySelector('tbody [colspan] input,tbody [colspan] form'))return;
    const state=local.get(table)||{col:-1,dir:0};
    next(state,th.cellIndex);local.set(table,state);
    sortBody(table,state);decorate(table,state);
  }
  document.addEventListener('click',activate);
  document.addEventListener('keydown',activate);
  observer.observe(document.documentElement,{childList:true,subtree:true});
  document.querySelectorAll('table').forEach(prepare);
}
