import {workspaceRpc} from '../core/supabase-session.js';
import {esc,loadWorkbookLibrary} from '../core/utils.js';
import {matchPls,plsBoard,inPlsYard} from '../core/pls-driver.js';
import {parsePls,plsStates} from '../core/pls-report.js';

const headings=['구분','차대번호','배차 기사','실운송 확인 기사','운송차량','회전','대조 결과','T/P','T/P 기사 후보','배차 출발지','배차 도착지','브랜드','차종','도착지','출고승인일','출고일','시간','PDI완료일','딜러','외장','딜러도착일','원본 행'];
const cells=r=>[plsStates[r.state],r.vin,r.assigned,r.verified,r.plate,r.turn,r.match,r.tp,r.candidate,r.boardOrigin,r.boardDest,r.brand,r.model,r.dest,r.approval,r.release,r.time,r.pdi,r.dealer,r.color,r.arrival,r.line];
const isPending=r=>r.state==='pending'||r.state==='noApproval';
const filters=[
  ['미출고',isPending],['승인 후 미출고',r=>r.state==='pending'],['승인일 미기재',r=>r.state==='noApproval'],
  ['당일 출고',r=>r.state==='today'],['이전 출고',r=>r.state==='before'],['시각 확인',r=>r.state==='check'],['전체',()=>true]
];
const columns=['편성 기사 · 회전 · 운송차량','차대번호 · 차종','일자 · 도착지','출고 여부 · 출고일','기사 대조 · T/P','배차 구간','딜러 · 외장','PDI 완료일 · 원본'];
const lines=(...values)=>values.filter(Boolean).map(v=>esc(String(v))).join('<br>');
const td=html=>'<td><div>'+(html||'—')+'</div></td>';
function screenRow(r){
  const badge='<span class="badge '+(isPending(r)?'amber':r.state==='check'?'red':'gray')+'">'+esc(plsStates[r.state])+'</span>';
  const crew='<strong>'+esc(r.assigned||'기사 미연결')+'</strong>'+
    (r.verified?'<br><span class="badge green">실운송 확인</span>':'');
  const truck=lines([Number(r.turn)>0?r.turn+'회전':r.turn&&r.turn!=='0'&&r.turn,r.plate].filter(Boolean).join(' · '));
  return '<tr>'+
    td(crew+(truck?'<br>'+truck:''))+
    td('<strong>'+esc(r.vin)+'</strong><br>'+lines([r.brand,r.model].filter(Boolean).join(' · ')))+
    td(lines(r.arrival,r.dest))+
    td(badge+'<br>'+lines(r.approval&&'승인 '+r.approval,[r.release,r.time].filter(Boolean).join(' ')))+
    td(lines(r.match,r.tp&&'PLS T/P '+r.tp,r.candidate&&'T/P 기사 후보 '+r.candidate))+
    td(lines(r.boardOrigin,r.boardDest&&'→ '+r.boardDest))+
    td(lines(r.dealer,r.color))+
    td(lines(r.pdi,r.line&&'원본 '+r.line+'행'))+'</tr>';
}

function scrollControls(q){
  const pane=q('grid'),bar=q('nav'),slider=q('slider'),left=q('left'),right=q('right');
  function sync(){
    const end=Math.max(0,pane.scrollWidth-pane.clientWidth);
    bar.hidden=!end;
    slider.max=end;slider.value=pane.scrollLeft;
    left.disabled=pane.scrollLeft<=1;right.disabled=pane.scrollLeft>=end-1;
  }
  const step=dir=>{pane.scrollLeft+=dir*Math.max(90,pane.clientWidth-pane.querySelector('th').offsetWidth-32);};
  left.onclick=()=>step(-1);right.onclick=()=>step(1);
  slider.oninput=()=>{pane.scrollLeft=Number(slider.value);};
  pane.addEventListener('scroll',sync,{passive:true});
  const observer=new ResizeObserver(sync);
  observer.observe(pane);observer.observe(pane.querySelector('table'));
  return ()=>observer.disconnect();
}

export function mountPls(root,day,orders,shared){
  root.innerHTML=`
    <div class="toolbar">
      <button type="button" class="btn btn-primary" data-pls-reload>최신 출고자료 조회</button>
      <button type="button" class="btn" data-pls-open>출고관리 엑셀 열기</button>
      <input type="file" accept=".xlsx,.xls" hidden data-pls-file>
      <a class="btn" href="http://gspdi.plscorp.co.kr:8080/jsp/login/main" rel="noreferrer noopener" target="_blank">PLS 열기 · VPN 필요</a>
    </div>
    <details><summary>수집 기준 · 제외 브랜드 · 엑셀 안내</summary>
    <p class="small">매일 06:00~17:00에 30분 간격으로 당일 자료를 자동 수집합니다. 최신 출고자료 조회는 저장된 보고서를 불러옵니다. 출력 후 45분이 지나면 당일 기록은 현재 미확인으로 표시합니다. 렉서스·아우디·토요타·폭스바겐은 제외합니다.</p>
    <p class="small">딜러도착일 ${esc(day)} · 엑셀의 출고일과 시간 기준입니다. 직접 연 엑셀은 이 창에서만 보이며, 최신 출고자료 조회를 누르면 자동 수집 자료로 돌아갑니다.</p></details>
    <div data-pls-scope></div><p role="status" data-pls-msg></p>
    <div data-pls-view hidden>
      <div data-pls-regions></div><div class="toolbar" data-pls-states role="group" aria-label="PLS 출고 상태"></div>
      <div class="toolbar">
        <select class="select" data-pls-match aria-label="기사 대조">
          <option value="all">기사 대조 전체</option><option value="assigned">배차 기사 연결</option>
          <option value="verified">실운송 확인</option><option value="tp">배차·T/P 일치</option>
          <option value="review">재확인 필요</option><option value="diff">T/P 불일치</option><option value="candidate">T/P 기사 후보 있음</option><option value="none">기사 미연결</option>
        </select>
        <select class="select" data-pls-brand aria-label="브랜드"></select>
        <select class="select" data-pls-dest aria-label="도착지"></select>
        <input class="input" type="search" data-pls-find aria-label="PLS 차량 검색" placeholder="기사명·운송차량·차대번호 검색">
        <button class="btn" type="button" data-pls-reset>초기화</button>
        <button class="btn btn-primary" type="button" data-pls-export>조회 결과 엑셀</button>
      </div>
      <p class="small" data-pls-summary></p><p data-pls-count aria-live="polite"></p>
      <div data-pls-nav hidden>
        <button class="btn" type="button" data-pls-left aria-label="표 왼쪽으로 이동">←</button>
        <input data-pls-slider type="range" min="0" value="0" aria-label="표 가로 스크롤">
        <button class="btn" type="button" data-pls-right aria-label="표 오른쪽으로 이동">→</button>
      </div>
      <div class="table-scroll" data-pls-grid tabindex="0" role="region" aria-label="PLS 출고 차량 목록 · 좌우 스크롤 가능">
        <table class="data"><thead><tr>${columns.map(h=>'<th scope="col">'+h+'</th>').join('')}</tr></thead><tbody></tbody></table>
      </div>
      <p class="small">같은 날짜·차대번호의 출고 배차를 대조합니다. 실운송 검증에서 확정한 기사만 실운송 확인 칸에 표시합니다. T/P 후보는 같은 날 출고장 배차의 운송차량 끝 4자리에 해당하는 단일 기사로, 확인이 필요합니다. 배차 변경 후에는 배차판을 새로 열어 주세요.<br>출고일과 시간이 모두 비면 미출고입니다. 출고 시각이 출력 시각보다 늦거나 날짜와 시간 중 하나만 있으면 시각 확인으로 분리합니다. 승인일 공란은 승인 거절을 뜻하지 않습니다.</p>
    </div>`;
  const q=k=>root.querySelector('[data-pls-'+k+']');
  const file=q('file'),msg=q('msg'),view=q('view'),brand=q('brand'),dest=q('dest'),find=q('find');
  const stopScroll=scrollControls(q);
  let rows=[],shown=[],selected=0,lib;
  function options(select,label,field){
    select.replaceChildren(new Option(label,''));
    for(const v of [...new Set(rows.map(r=>r[field]).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ko')))select.add(new Option(v,v));
  }
  let lookupFailed=false;
  async function link(records){
    const wanted=new Set(records.map(r=>String(r.vin).trim().toUpperCase()));
    const scoped=plsBoard(day,orders);
    const ids=[...new Set(scoped.filter(o=>wanted.has(String(o.vin).replace(/[\s-]/g,'').toUpperCase())||inPlsYard(o)).map(o=>o.id).filter(Boolean))];
    let actual=[];
    try{
      for(let i=0;i<ids.length;i+=1000){
        const res=await workspaceRpc('mm_actual_review',{p_from:day,p_to:day,p_action:'list',p_items:ids.slice(i,i+1000).map(id=>({id}))},{timeoutMs:18000});
        if(!Array.isArray(res?.rows))throw Error('driver data');
        actual.push(...res.rows);
      }
    }catch{actual=null;}
    return {records:matchPls(records,scoped,actual),failed:actual===null};
  }
  const matchFilter=q('match');
  const matches={all:()=>true,verified:r=>r.verified,assigned:r=>r.assigned,tp:r=>r.matched,review:r=>r.review,diff:r=>r.mismatch,candidate:r=>r.candidate,none:r=>!r.assigned};
  function draw(){
    shared.info(q('scope'),2);
    const terms=find.value.trim().toUpperCase().split(/\s+/);
    const found=rows.filter(r=>matches[matchFilter.value](r)&&(!brand.value||r.brand===brand.value)&&(!dest.value||r.dest===dest.value)&&
      terms.every(t=>[r.vin,r.model,r.brand,r.dest,r.dealer,r.tp,r.assigned,r.verified,r.plate,r.candidate,r.boardDest,r.match].join(' ').toUpperCase().includes(t)));
    shared.controls(q('regions'),found.filter(filters[selected][1]),draw);
    const base=shared.subset(found);
    q('states').replaceChildren(...filters.map(([label,test],i)=>{
      const b=document.createElement('button');
      b.type='button';b.className='btn'+(selected===i?' btn-primary':'');
      b.setAttribute('aria-pressed',String(selected===i));
      b.textContent=label+' '+base.filter(test).length+'대';
      b.onclick=()=>{selected=i;draw();};return b;
    }));
    shown=base.filter(filters[selected][1]);
    q('summary').textContent=(lookupFailed?'실운송 검증 조회 실패 · 배차판 기준으로 표시합니다. ':'')+
      '표시 차량 중 배차 기사 연결 '+shown.filter(matches.assigned).length+'대 · 배차·T/P 일치 '+shown.filter(matches.tp).length+'대 · 실운송 확인 '+shown.filter(matches.verified).length+'대 · 재확인 필요 '+shown.filter(matches.review).length+'대';
    q('count').textContent=(stale?'이전 기록 · ':'')+filters[selected][0]+' '+shown.length+'대 · 검색 조건 내 '+base.length+'대 / 당사 전체 '+rows.length+'대';
    q('export').disabled=!shown.length||stale||!publishOK;
    root.querySelector('tbody').innerHTML=shown.map(screenRow).join('')||'<tr><td colspan="'+columns.length+'">조건에 맞는 차량이 없습니다.</td></tr>';
  }
  function clearLocal(){selected=0;matchFilter.value='all';brand.value=dest.value=find.value='';}
  function reset(){shared.reset();clearLocal();draw();}
  q('reset').onclick=reset;
  matchFilter.onchange=brand.onchange=dest.onchange=find.oninput=draw;
  q('open').onclick=()=>file.click();
  file.onchange=async()=>{
    const f=file.files[0];if(!f)return;
    shared.publish(2,[],'파일 확인 중');shared.info(q('scope'),2);
    seq++;busy=false;local=true;stale=false;msg.classList.remove('text-red');reload.disabled=q('open').disabled=file.disabled=true;view.hidden=true;rows=[];shown=[];msg.textContent='출고관리 파일 확인 중…';
    try{
      if(f.size>30*1024*1024)throw Error('30MB 이하의 출고관리 파일을 선택하세요.');
      lib=await loadWorkbookLibrary();
      const book=lib.read(await f.arrayBuffer(),{type:'array',cellFormula:false,cellHTML:false,sheets:0});
      const sheet=book.Sheets[book.SheetNames[0]];
      const data=lib.utils.sheet_to_json(sheet,{header:1,raw:false,defval:'',blankrows:true});
      const report=parsePls(data,day);
      const linked=await link(report.list);rows=shared.partition(2,linked.records);lookupFailed=linked.failed;
      options(brand,'브랜드 전체','brand');options(dest,'도착지 전체','dest');
      publishOK=shared.publish(2,rows.filter(isPending),'','','직접 연 엑셀 · '+report.printed);
      clearLocal();draw();view.hidden=false;
      msg.textContent='PLS 출력 '+report.printed+' 기준 · 딜러도착일 '+day+' · 당사 운송 '+rows.length+'대';
    }catch(e){shared.publish(2,[],'파일 확인 필요');shared.info(q('scope'),2);msg.textContent='조회하지 못했습니다. '+e.message;}
    finally{file.value='';reload.disabled=q('open').disabled=file.disabled=false;}
  };
  q('export').onclick=async()=>{
    try{lib??=await loadWorkbookLibrary();}catch{msg.textContent='엑셀 기능을 열지 못했습니다.';return;}
    if(!shown.length||stale||!publishOK)return;
    const book=lib.utils.book_new(),sheet=lib.utils.aoa_to_sheet([headings,...shown.map(cells)]);
    sheet['!cols']=[19,23,18,20,18,9,36,11,19,20,26,16,32,25,15,14,10,15,30,25,15,11].map(wch=>({wch}));
    sheet['!autofilter']={ref:sheet['!ref']};
    lib.utils.book_append_sheet(book,sheet,'PLS 출고관리');
    lib.writeFile(book,'PLS_'+day+'_'+(stale?'이전기록_':'')+filters[selected][0]+'_'+shown.length+'대.xlsx');
  };
  let seq=0,local=false,busy=false,previous='',stale=false,publishOK=false;
  const reload=q('reload');
  const stamp=t=>new Date(new Date(t).getTime()+32400000).toISOString().slice(0,16).replace('T',' ');
  const errors={VPN:'VPN 연결 확인',LOGIN:'전용 창 로그인 필요',DENIED:'재로그인 중단 · 직접 확인 필요',BROWSER:'전용 창 복구 중',NETWORK:'통신 지연',SETTINGS:'검색 조건 확인 필요',REVIEW:'원본 검증 보류',PORTAL:'PLS 화면 확인 필요',STORE:'관제 저장 확인 필요'};
  async function refresh(force=false){
    if(busy||!root.isConnected||(root.hidden&&!shared.visible())||(!force&&(local||document.hidden)))return;
    const n=++seq;
    busy=true;reload.disabled=true;
    if(force||!rows.length)msg.textContent='관제에 저장된 PLS 보고서를 확인하고 있습니다…';
    try{
      const snap=await workspaceRpc('mm_pls_release_view',{p_day:day},{timeoutMs:18000});
      if(n!==seq||!root.isConnected)return;
      if(snap.day!==day||!Array.isArray(snap.records))throw Error('day');
      const today=stamp(snap.now).slice(0,10)===day;
      const health=today&&snap.health&&snap.checked&&stamp(snap.checked).startsWith(day)?errors[snap.health]:'';
      const changed=local||previous!==snap.received;
      local=false;previous=snap.received;
      stale=today&&(!snap.observed||Date.parse(snap.now)-Date.parse(snap.observed)>45*60000||!!health);
      msg.classList.toggle('text-red',stale);
      const warning=health?' · '+health:'';
      if(!snap.observed||!snap.records.length){
        view.hidden=true;rows=[];shown=[];shared.publish(2,[],'자료 없음');shared.info(q('scope'),2);
        msg.textContent='선택한 딜러도착일의 자동 수집 자료가 없습니다. 미출고 0대를 의미하지 않습니다.'+warning;
        return;
      }
      const linked=await link(snap.records);
      if(n!==seq||!root.isConnected)return;
      rows=shared.partition(2,linked.records);lookupFailed=linked.failed;
      if(changed){
        const oldBrand=brand.value,oldDest=dest.value;
        options(brand,'브랜드 전체','brand');options(dest,'도착지 전체','dest');
        if([...brand.options].some(o=>o.value===oldBrand))brand.value=oldBrand;
        if([...dest.options].some(o=>o.value===oldDest))dest.value=oldDest;
      }
      const differs=Number(snap.screen)!==Number(snap.total);
      const detail=' · 원본 화면 '+snap.screen+'건 / 엑셀 '+snap.total+'건 · 제외 브랜드 등 처리 후 '+snap.records.length+'대'+
        (differs?' (원본 건수 차이 확인 · 미출고 합계와 별도)':'');
      msg.textContent=(stale?'현재 출고 미확인 · 이전 기록':today?'자동 수집':'보관 기록')+' · PLS 출력 '+stamp(snap.observed)+' · 관제 수신 '+stamp(snap.received).slice(11)+warning+detail;
      publishOK=shared.publish(2,rows.filter(isPending),stale?'지연 · 이전 자료':'',snap.observed,[lookupFailed&&'기사 대조 지연',differs&&'PLS 원본 화면·엑셀 건수 차이'].filter(Boolean).join(' · '));
      view.hidden=false;if(!root.hidden)draw();
    }catch{
      if(n!==seq)return;
      stale=true;shared.publish(2,[],'조회 실패');
      msg.classList.add('text-red');
      msg.textContent='자동 수집 자료를 읽지 못했습니다. '+(rows.length?(local?'직접 연 파일':'이전 기록')+'을 표시합니다. ':'')+'다시 조회하거나 엑셀을 열어 주세요.';
      if(!view.hidden)draw();else shared.info(q('scope'),2);
    }finally{if(n===seq){busy=false;reload.disabled=false;}}
  }
  reload.onclick=()=>{if(local)clearLocal();refresh(true);};
  const timer=setInterval(()=>refresh(),60000);
  const visible=()=>refresh();
  document.addEventListener('visibilitychange',visible);
  return {load:()=>refresh(),show(fromOverview){
    if(fromOverview)clearLocal();
    if(!view.hidden)draw();else shared.info(q('scope'),2);
    if(!fromOverview||view.hidden||stale)refresh();
  },stop(){stopScroll();seq++;clearInterval(timer);document.removeEventListener('visibilitychange',visible);}};
}
