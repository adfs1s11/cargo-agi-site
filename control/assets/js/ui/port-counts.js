import {workspaceRpc} from '../core/supabase-session.js';
import {esc,nf} from '../core/utils.js';

function renderTable(rows){
 const columns=['remaining','moving','done','total'];
 const total=Object.fromEntries(columns.map(key=>[key,rows.reduce((sum,row)=>sum+Number(row[key]),0)]));
 const cells=row=>columns.map(key=>'<td class="num">'+nf(row[key])+'</td>').join('');
 let body='',previous='';
 for(let i=0;i<rows.length;i++){
  const row=rows[i];
  body+='<tr>';
  if(i===0||row.brand!==previous){
   let end=i+1;
   while(end<rows.length&&rows[end].brand===row.brand)end++;
   body+='<th scope="row" rowspan="'+(end-i)+'">'+esc(row.brand)+'</th>';
  }
  body+='<td>'+esc(row.destination)+'</td>'+cells(row)+'</tr>';previous=row.brand;
 }
 const names={total:'전체 상품차량',remaining:'출발 예정',moving:'운송 중',done:'도착 완료'};
 const summary='<div class="port-metrics">'+['total','remaining','moving','done'].map(key=>'<div class="port-metric '+key+'"><span>'+names[key]+'</span><strong>'+nf(total[key])+'<small> 대</small></strong></div>').join('')+'</div>';
 return summary+'<div class="table-scroll"><table class="data"><thead><tr><th>브랜드</th><th>도착지</th><th>예정</th><th>운송 중</th><th>완료</th><th>합계</th></tr></thead><tbody>'+
  (body||'<tr><td colspan="6">이 기간에 등록된 입항차 운송이 없습니다.</td></tr>')+
  '</tbody><tfoot><tr><th colspan="2">전체 합계</th>'+cells(total)+'</tr></tfoot></table></div>';
}

export function mountPortCounts(host,from,to,onTotals=()=>{}){
 let timer,closed=false,inView=true,interval=5000,reading=false,again=false;
 host.innerHTML='<h3>입항차 보세운송 · 브랜드별 현황</h3><div data-counts></div><small role="status">조회 중…</small>';
 const body=host.querySelector('[data-counts]'),status=host.querySelector('small');
 const observer=globalThis.IntersectionObserver?new IntersectionObserver(entries=>{inView=entries[0].isIntersecting;}):null;
 async function refresh(force=false){
  clearTimeout(timer);
  if(closed||!host.isConnected){observer?.disconnect();return;}
  if(reading){again=again||force;return;}
  if(force||(!document.hidden&&inView)){
   reading=true;
   try{
    const rows=await workspaceRpc('mm_port_brand_totals',{p_from:from,p_to:to});
    if(closed||!host.isConnected)return;
    body.innerHTML=renderTable(rows);interval=5000;onTotals(rows);
    status.textContent='단위: 대 · 예정은 출발 전 차량 · '+new Date().toLocaleTimeString('ko-KR')+' 조회';
   }catch(e){interval=Math.min(60000,interval*2);if(!closed)status.textContent='갱신 지연 · '+e.message+' · '+interval/1000+'초 후 재조회';}
   finally{reading=false;}
  }
  if(!closed&&host.isConnected){
   const immediate=again;again=false;
   timer=setTimeout(()=>refresh(immediate),immediate?0:interval);
  }else observer?.disconnect();
 }
 observer?.observe(host);refresh(true);
 return {refresh:()=>refresh(true),stop(){closed=true;clearTimeout(timer);observer?.disconnect();}};
}

