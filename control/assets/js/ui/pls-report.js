import {workspaceRpc} from '../core/supabase-session.js';
import {esc,loadWorkbookLibrary} from '../core/utils.js';
import {parsePls,plsStates} from '../core/pls-report.js';

const headings=['구분','차대번호','브랜드','차종','도착지','출고승인일','출고일','시간','T/P','PDI완료일','딜러','외장','딜러도착일','원본 행'];
const cells=r=>[plsStates[r.state],r.vin,r.brand,r.model,r.dest,r.approval,r.release,r.time,r.tp,r.pdi,r.dealer,r.color,r.arrival,r.line];
const isPending=r=>r.state==='pending'||r.state==='noApproval';
const filters=[
  ['미출고',isPending],['승인 후 미출고',r=>r.state==='pending'],['승인일 미기재',r=>r.state==='noApproval'],
  ['당일 출고',r=>r.state==='today'],['이전 출고',r=>r.state==='before'],['시각 확인',r=>r.state==='check'],['전체',()=>true]
];
export function mountPls(root,day){
  root.innerHTML=`
    <div class="toolbar">
      <button type="button" class="btn btn-primary" data-pls-reload>최신 출고자료 조회</button>
      <button type="button" class="btn" data-pls-open>출고관리 엑셀 열기</button>
      <input type="file" accept=".xlsx,.xls" hidden data-pls-file>
      <a class="btn" href="http://gspdi.plscorp.co.kr:8080/jsp/login/main" rel="noreferrer noopener" target="_blank">PLS 열기 · VPN 필요</a>
    </div>
    <p class="small">매일 06:00~17:00에 30분 간격으로 당일 자료를 자동 수집합니다. 최신 출고자료 조회는 저장된 보고서를 불러옵니다. 출력 후 45분이 지나면 당일 기록은 현재 미확인으로 표시합니다. 렉서스·아우디·토요타·폭스바겐은 제외합니다.</p>
    <p class="small">딜러도착일 ${esc(day)} · 엑셀의 출고일과 시간 기준입니다. 직접 연 엑셀은 이 창에서만 보이며, 최신 출고자료 조회를 누르면 자동 수집 자료로 돌아갑니다.</p>
    <p role="status" data-pls-msg></p>
    <div data-pls-view hidden>
      <div class="toolbar" data-pls-states role="group" aria-label="PLS 출고 상태"></div>
      <div class="toolbar">
        <select class="select" data-pls-brand aria-label="브랜드"></select>
        <select class="select" data-pls-dest aria-label="도착지"></select>
        <input class="input" type="search" data-pls-find aria-label="PLS 차량 검색" placeholder="차대번호·차종·딜러·T/P 검색">
        <button class="btn" type="button" data-pls-reset>초기화</button>
        <button class="btn btn-primary" type="button" data-pls-export>조회 결과 엑셀</button>
      </div>
      <p data-pls-count aria-live="polite"></p>
      <div class="table-scroll scroll-x"><table class="data"><thead><tr>${headings.map(h=>'<th>'+h+'</th>').join('')}</tr></thead><tbody></tbody></table></div>
      <p class="small">출고일과 시간이 모두 비면 미출고입니다. 출고 시각이 출력 시각보다 늦거나 날짜와 시간 중 하나만 있으면 시각 확인으로 분리합니다. 승인일 공란은 승인 거절을 뜻하지 않습니다.</p>
    </div>`;
  const q=k=>root.querySelector('[data-pls-'+k+']');
  const file=q('file'),msg=q('msg'),view=q('view'),brand=q('brand'),dest=q('dest'),find=q('find');
  let rows=[],shown=[],selected=0,lib;
  function options(select,label,field){
    select.replaceChildren(new Option(label,''));
    for(const v of [...new Set(rows.map(r=>r[field]).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ko')))select.add(new Option(v,v));
  }
  function draw(){
    const terms=find.value.trim().toUpperCase().split(/\s+/);
    const base=rows.filter(r=>(!brand.value||r.brand===brand.value)&&(!dest.value||r.dest===dest.value)&&
      terms.every(t=>[r.vin,r.model,r.brand,r.dest,r.dealer,r.tp].join(' ').toUpperCase().includes(t)));
    q('states').replaceChildren(...filters.map(([label,test],i)=>{
      const b=document.createElement('button');
      b.type='button';b.className='btn'+(selected===i?' btn-primary':'');
      b.setAttribute('aria-pressed',String(selected===i));
      b.textContent=label+' '+base.filter(test).length+'대';
      b.onclick=()=>{selected=i;draw();};return b;
    }));
    shown=base.filter(filters[selected][1]);
    q('count').textContent=(stale?'이전 기록 · ':'')+filters[selected][0]+' '+shown.length+'대 · 검색 조건 내 '+base.length+'대 / 당사 전체 '+rows.length+'대';
    q('export').disabled=!shown.length;
    root.querySelector('tbody').innerHTML=shown.map(r=>'<tr>'+cells(r).map((v,i)=>'<td>'+(i===0?'<span class="badge '+(isPending(r)?'amber':r.state==='check'?'red':'gray')+'">'+esc(v)+'</span>':esc(v||'—'))+'</td>').join('')+'</tr>').join('')||'<tr><td colspan="14">조건에 맞는 차량이 없습니다.</td></tr>';
  }
  function reset(){selected=0;brand.value=dest.value=find.value='';draw();}
  q('reset').onclick=reset;
  brand.onchange=dest.onchange=find.oninput=draw;
  q('open').onclick=()=>file.click();
  file.onchange=async()=>{
    const f=file.files[0];if(!f)return;
    seq++;busy=false;local=true;stale=false;msg.classList.remove('text-red');reload.disabled=q('open').disabled=file.disabled=true;view.hidden=true;rows=[];shown=[];msg.textContent='출고관리 파일 확인 중…';
    try{
      if(f.size>30*1024*1024)throw Error('30MB 이하의 출고관리 파일을 선택하세요.');
      lib=await loadWorkbookLibrary();
      const book=lib.read(await f.arrayBuffer(),{type:'array',cellFormula:false,cellHTML:false,sheets:0});
      const sheet=book.Sheets[book.SheetNames[0]];
      const data=lib.utils.sheet_to_json(sheet,{header:1,raw:false,defval:'',blankrows:true});
      const report=parsePls(data,day);
      rows=report.list;
      options(brand,'브랜드 전체','brand');options(dest,'도착지 전체','dest');
      reset();view.hidden=false;
      msg.textContent='PLS 출력 '+report.printed+' 기준 · 딜러도착일 '+day+' · 당사 운송 '+rows.length+'대';
    }catch(e){msg.textContent='조회하지 못했습니다. '+e.message;}
    finally{file.value='';reload.disabled=q('open').disabled=file.disabled=false;}
  };
  q('export').onclick=async()=>{
    try{lib??=await loadWorkbookLibrary();}catch{msg.textContent='엑셀 기능을 열지 못했습니다.';return;}
    if(!shown.length)return;
    const book=lib.utils.book_new(),sheet=lib.utils.aoa_to_sheet([headings,...shown.map(cells)]);
    sheet['!cols']=[19,23,16,32,25,15,14,10,10,15,30,25,15,11].map(wch=>({wch}));
    sheet['!autofilter']={ref:sheet['!ref']};
    lib.utils.book_append_sheet(book,sheet,'PLS 출고관리');
    lib.writeFile(book,'PLS_'+day+'_'+(stale?'이전기록_':'')+filters[selected][0]+'_'+shown.length+'대.xlsx');
  };
  let seq=0,local=false,busy=false,previous='',stale=false;
  const reload=q('reload');
  const stamp=t=>new Date(new Date(t).getTime()+32400000).toISOString().slice(0,16).replace('T',' ');
  const errors={VPN:'VPN 연결 확인',LOGIN:'전용 창 로그인 필요',DENIED:'재로그인 중단 · 직접 확인 필요',BROWSER:'전용 창 복구 중',NETWORK:'통신 지연',SETTINGS:'검색 조건 확인 필요',REVIEW:'원본 검증 보류',PORTAL:'PLS 화면 확인 필요',STORE:'관제 저장 확인 필요'};
  async function refresh(force=false){
    if(busy||!root.isConnected||root.hidden||(!force&&(local||document.hidden)))return;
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
        view.hidden=true;rows=[];shown=[];
        msg.textContent='선택한 딜러도착일의 자동 수집 자료가 없습니다. 미출고 0대를 의미하지 않습니다.'+warning;
        return;
      }
      if(changed){
        const oldBrand=brand.value,oldDest=dest.value;
        rows=snap.records;
        options(brand,'브랜드 전체','brand');options(dest,'도착지 전체','dest');
        if([...brand.options].some(o=>o.value===oldBrand))brand.value=oldBrand;
        if([...dest.options].some(o=>o.value===oldDest))dest.value=oldDest;
      }
      const detail=snap.screen!==snap.total?' · PLS 화면 '+snap.screen+'대 / 엑셀 '+snap.total+'대 (집계 기준 차이 확인 필요)':'';
      msg.textContent=(stale?'현재 출고 미확인 · 이전 기록':today?'자동 수집':'보관 기록')+' · PLS 출력 '+stamp(snap.observed)+' · 관제 수신 '+stamp(snap.received).slice(11)+warning+detail;
      view.hidden=false;draw();
    }catch{
      if(n!==seq)return;
      stale=true;
      msg.classList.add('text-red');
      msg.textContent='자동 수집 자료를 읽지 못했습니다. '+(rows.length?(local?'직접 연 파일':'이전 기록')+'을 표시합니다. ':'')+'다시 조회하거나 엑셀을 열어 주세요.';
      if(rows.length)draw();
    }finally{if(n===seq){busy=false;reload.disabled=false;}}
  }
  reload.onclick=()=>{if(local){selected=0;brand.value=dest.value=find.value='';}refresh(true);};
  const timer=setInterval(()=>refresh(),60000);
  const visible=()=>refresh();
  document.addEventListener('visibilitychange',visible);
  return {load:()=>refresh(),stop(){seq++;clearInterval(timer);document.removeEventListener('visibilitychange',visible);}};
}
