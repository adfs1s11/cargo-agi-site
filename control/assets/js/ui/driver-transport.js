import {listOrder} from './column-order.js';
import {state} from '../core/data.js';
import {directoryDrivers} from '../core/driver-directory.js';
import {reviewPeriod,shiftReviewPeriod} from '../core/driver-review.js';
import {matchMany} from '../core/multi-search.js';
import {carrierAssigned,countedDispatch} from '../core/dispatch-metrics.js';
import {openModal,esc,nf,todayStr,exportXlsx,toast} from '../core/utils.js';
import {driverWindow} from './driver-review-period.js';

const compare=(a,b)=>a.name.localeCompare(b.name,'ko')||String(a.vehicleNo).localeCompare(String(b.vehicleNo),'ko');
const table=(headers,body)=>`<div class="scroll-x"><table class="data"><thead><tr>${headers.map(h=>'<th>'+h+'</th>').join('')}</tr></thead><tbody>${body||'<tr><td colspan="'+headers.length+'">조건에 맞는 배차가 없습니다.</td></tr>'}</tbody></table></div>`;
const cells=row=>'<tr>'+row.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>';
const summaryHead=['기사','소속','현재 차량','배정 대수','운행일','기록상 회전','회전 미확인 행'];
const detailHead=['운송일','회전','운송차량','거래처','출발지','도착지','차종','VIN / Commission','대수'];
const pageSize=50;

function byMonth(rows,report){
  const months=new Map();
  for(const r of rows){
    const month=r.date.slice(0,7);
    if(!months.has(month))months.set(month,{units:0,days:new Set(),trips:new Set(),missing:0});
    const m=months.get(month),g=report.performance.byOrder.get(r.id);
    m.units+=Number(r.count);
    m.days.add(r.date);
    if(g)m.trips.add(g.key);
    else m.missing++;
  }
  return Array.from(months,([month,m])=>[month,m.units,m.days.size,m.trips.size,m.missing]);
}

export function openDriverTransport(driverId='',initial,existing){
  const today=todayStr(),month=reviewPeriod('month',today);
  let request,report,drivers,download,selected=driverId,page=0,detail=[],sequence=0;
  const range=initial||{from:month.from,to:today};
  openModal({title:'기사별 기간별 운송 현황',sub:'배차 원장과 확정 편성 기준 · 실제 배송 완료 여부는 별도 확인',size:'wide',
    body:`<div class="toolbar layout-flex-wrap-wrap-4d69a7">
      <label>시작일 <input id="dt-from" type="date" class="input" value="${esc(range.from)}"></label>
      <label>종료일 <input id="dt-to" type="date" class="input" value="${esc(range.to)}"></label>
      <button class="btn btn-primary" id="dt-query">기간 조회</button>
      <button class="btn btn-ghost" id="dt-current">이번 달</button>
      <button class="btn btn-ghost" id="dt-prev">지난달</button>
      <button class="btn btn-ghost" id="dt-three">최근 3개월</button>
    </div>
    <div class="toolbar layout-flex-wrap-wrap-4d69a7">
      <input class="input" id="dt-name" type="search" aria-label="기사 검색" placeholder="기사명·소속·차량번호 검색">
      <select class="select" id="dt-driver" aria-label="운송 기사 선택"></select>
      <button class="btn btn-ghost" id="dt-all">전체 기사</button>
    </div>
    <div role="status" id="dt-status" class="small muted"></div>
    <div id="dt-summary" class="card card-pad"></div>
    <div id="dt-tools" class="toolbar layout-flex-wrap-wrap-4d69a7" hidden>
      <input class="input" type="search" id="dt-filter" aria-label="배차 내역 검색" placeholder="차대번호·거래처·도착지·차종">
      <span class="small" id="dt-count"></span>
      <button class="btn btn-sm btn-ghost" id="dt-back">이전</button>
      <button class="btn btn-sm btn-ghost" id="dt-next">다음</button>
    </div><div id="dt-body"></div>`,
    foot:'<button id="dt-export" class="btn btn-primary" disabled>조회 결과 엑셀</button><button class="btn btn-ghost" data-close>닫기</button>',
    onClose:()=>request?.abort(),
    onMount(el){
      el.querySelector('.modal').classList.add('driver-transport');
      const $=key=>el.querySelector('#dt-'+key);
      const status=s=>$('status').textContent=s;
      const visible=()=>drivers.filter(d=>matchMany([d.name,d.company,d.vehicleNo,...d.aliases||[]].join(' '),$('name').value));
      function options(){
        const list=visible();
        $('driver').innerHTML='<option value="">전체 기사 · '+nf(list.length)+'명</option>'+list.map(d=>
          `<option value="${esc(d.id)}">${esc([d.name,d.company,d.vehicleNo||'차량 미등록'].filter(Boolean).join(' · '))}</option>`).join('');
        $('driver').value=selected;
      }
      function showDriver(id){
        selected=id;
        $('driver').value=id;
        page=0;
        $('filter').value='';
        if(!report)return;
        if(id){
          const p=report.performance;
          detail=p.rows.filter(r=>countedDispatch(r)&&!carrierAssigned(r)&&p.resolve(r).key===id)
            .sort((a,b)=>b.date.localeCompare(a.date)||Number(a.turn||0)-Number(b.turn||0)||String(a.vin).localeCompare(String(b.vin)));
        }else detail=[];
        render();
      }
      function render(){
        const {from,to}=report.period;
        const label=from+' ~ '+to;
        const m=report.byDriver.get(selected);
        $('tools').hidden=!m;
        if(!m){
          const rows=visible().map(d=>{
            const x=report.byDriver.get(d.id);
            return {id:d.id,row:[d.name,d.company||'—',x.vehicleNo||'미등록',x.units,x.days,x.trips,x.unknownTurns]};
          }).sort((a,b)=>b.row[3]-a.row[3]||a.row[0].localeCompare(b.row[0],'ko'));
          const active=rows.filter(x=>x.row[3]>0);
          $('summary').innerHTML=`<b>${label} · 운행 기사 ${nf(active.length)}명 · 배정 ${nf(active.reduce((n,r)=>n+r.row[3],0))}대</b>
            <p class="small muted">명부에 연결된 실적만 합산합니다. 기사명을 누르면 배차 내역이 열립니다. 동명 식별 보류 ${nf(report.performance.total.ambiguousDrivers)}행은 전체 기간 기준입니다.</p>`;
          $('body').innerHTML=table(summaryHead,rows.map(({id,row})=>`<tr><td><button class="btn btn-sm btn-ghost" data-person="${esc(id)}">${esc(row[0])}</button></td>${row.slice(1).map(v=>'<td>'+esc(v)+'</td>').join('')}</tr>`).join(''));
          download={'기사별 배정 실적':[summaryHead,...rows.map(x=>x.row)]};
          $('export').disabled=!rows.length;
          return;
        }
        const monthly=byMonth(detail,report);
        const monthHead=['월','배정 대수','운행일','기록상 회전','회전 미확인 행'];
        $('summary').innerHTML=`<h3>${esc(m.name)} · ${label}</h3>
          <b>배정 ${nf(m.units)}대　운행 ${nf(m.days)}일　기록상 ${nf(m.trips)}회전</b>
          <p class="small muted">회전 미확인 ${nf(m.unknownTurns)}행 · 자료 보류 ${nf(m.held)}행 · 차량번호와 회전은 당시 기록만 표시합니다.</p>`+
          (monthly.length>1?table(monthHead,monthly.map(cells).join('')):'');
        renderPage();
      }
      const columnOrder=listOrder();
  function renderPage(){
        const list=detail.filter(r=>matchMany([r.vin,r.date,r.customer,r.vehicleNo,r.origin,r.destination,r.model,r.brand].join(' '),$('filter').value));
        const pages=Math.max(1,Math.ceil(list.length/pageSize));
        page=Math.max(0,Math.min(page,pages-1));
        const row=r=>[r.date,Number(r.turn)>0?r.turn:'미확인',r.vehicleNo||'미기록',r.customer,r.origin,r.destination,r.model,r.vin,Number(r.count)];
        $('count').textContent=`검색 ${nf(list.length)}행 · ${nf(list.reduce((n,r)=>n+Number(r.count),0))}대　${page+1} / ${pages}쪽`;
        $('back').disabled=!page;
        $('next').disabled=page+1>=pages;
        $('body').innerHTML=table(detailHead,columnOrder.rows(list,row).slice(page*pageSize,(page+1)*pageSize).map(r=>cells(row(r))).join(''));
        columnOrder.bind($('body'),()=>{page=0;renderPage();});
  const m=report.byDriver.get(selected);
        download={'배차 내역':[['기사',...detailHead],...list.map(r=>[m.name,...row(r)])]};
        $('export').disabled=!list.length;
      }
      async function load(data){
        const from=$('from').value,to=$('to').value;
        request?.abort();
        const current=request=new AbortController(),ticket=++sequence;
        const active=()=>ticket===sequence&&el.isConnected;
        report=null;detail=[];download=null;
        $('body').replaceChildren();$('summary').replaceChildren();
        $('summary').hidden=true;
        $('tools').hidden=true;$('export').disabled=true;
        if(!from||!to||from>to){status('시작일과 종료일을 확인하세요.');return;}
        status('선택한 기간의 배차를 확인하고 있습니다…');
        try{
          const result=data||await driverWindow({from,to},current.signal,s=>{if(active())status(s);});
          if(!active())return;
          drivers=directoryDrivers(result.drivers).sort(compare);
          if(selected&&!result.report.byDriver.has(selected))throw Error('선택한 기사 정보가 변경되었습니다. 전체 기사에서 다시 선택하세요.');
          report=result.report;
          $('summary').hidden=false;
          options();status('');
          showDriver(selected);
        }catch(error){
          if(!active())return;
          report=null;$('export').disabled=true;
          status(error.message||'실적 조회가 지연됐습니다.');
          $('body').innerHTML='<button class="btn btn-ghost" id="dt-retry">다시 조회</button>';
          $('retry').onclick=()=>load();
        }
      }
      function preset(from,to){$('from').value=from;$('to').value=to;load();}
      drivers=directoryDrivers(state.drivers).sort(compare);
      options();
      $('query').onclick=()=>load();
      $('current').onclick=()=>preset(month.from,today);
      $('prev').onclick=()=>{const p=shiftReviewPeriod(month,-1);preset(p.from,p.to);};
      $('three').onclick=()=>preset(shiftReviewPeriod(month,-2).from,today);
      $('name').oninput=()=>{selected='';options();showDriver('');};
      $('driver').onchange=()=>showDriver($('driver').value);
      $('all').onclick=()=>{$('name').value='';selected='';options();showDriver('');if(!report)load();};
      $('body').addEventListener('click',e=>{const b=e.target.closest('[data-person]');if(b)showDriver(b.dataset.person);});
      $('filter').oninput=()=>{page=0;renderPage();};
      $('next').onclick=()=>{page++;renderPage();};
      $('back').onclick=()=>{page--;renderPage();};
      $('export').onclick=async()=>{
        if(!report||!download)return;
        try{await exportXlsx(download,`기사별_운송현황_${report.period.from}_${report.period.to}.xlsx`);}
        catch(e){toast(e.message,'warn');}
      };
      load(existing);
    }
  });
}
