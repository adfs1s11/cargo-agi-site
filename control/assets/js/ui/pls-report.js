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
      <button type="button" class="btn btn-primary" data-pls-open>출고관리 엑셀 열기</button>
      <input type="file" accept=".xlsx,.xls" hidden data-pls-file>
      <a class="btn" href="http://gspdi.plscorp.co.kr:8080/jsp/login/main" rel="noreferrer noopener" target="_blank">PLS 열기 · VPN 필요</a>
    </div>
    <p class="small">PLS 출고관리에서 딜러도착일 ${esc(day)}, 상태 전체로 내려받은 엑셀을 선택하세요. 렉서스·아우디·토요타·폭스바겐은 제외합니다. 파일은 이 조회 창에서만 사용하며 서버에 저장하지 않습니다.</p>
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
    q('count').textContent=filters[selected][0]+' '+shown.length+'대 · 검색 조건 내 '+base.length+'대 / 당사 전체 '+rows.length+'대';
    q('export').disabled=!shown.length;
    root.querySelector('tbody').innerHTML=shown.map(r=>'<tr>'+cells(r).map((v,i)=>'<td>'+(i===0?'<span class="badge '+(isPending(r)?'amber':r.state==='check'?'red':'gray')+'">'+esc(v)+'</span>':esc(v||'—'))+'</td>').join('')+'</tr>').join('')||'<tr><td colspan="14">조건에 맞는 차량이 없습니다.</td></tr>';
  }
  function reset(){selected=0;brand.value=dest.value=find.value='';draw();}
  q('reset').onclick=reset;
  brand.onchange=dest.onchange=find.oninput=draw;
  q('open').onclick=()=>file.click();
  file.onchange=async()=>{
    const f=file.files[0];if(!f)return;
    q('open').disabled=file.disabled=true;view.hidden=true;rows=[];shown=[];msg.textContent='출고관리 파일 확인 중…';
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
    finally{file.value='';q('open').disabled=file.disabled=false;}
  };
  q('export').onclick=()=>{
    if(!shown.length)return;
    const book=lib.utils.book_new(),sheet=lib.utils.aoa_to_sheet([headings,...shown.map(cells)]);
    sheet['!cols']=[19,23,16,32,25,15,14,10,10,15,30,25,15,11].map(wch=>({wch}));
    sheet['!autofilter']={ref:sheet['!ref']};
    lib.utils.book_append_sheet(book,sheet,'PLS 출고관리');
    lib.writeFile(book,'PLS_'+day+'_'+filters[selected][0]+'_'+shown.length+'대.xlsx');
  };
}
