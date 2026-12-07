import {workspaceRpc} from '../core/supabase-session.js';
import {esc,nf} from '../core/utils.js';

export function mountPortCounts(host,from,to){
 let timer,closed=false,inView=true,interval=5000;
 host.innerHTML='<h3>입항 보세운송 · 구간별 현황</h3><div data-counts></div><small role="status"></small>';
 const body=host.querySelector('[data-counts]'),status=host.querySelector('small');
 async function refresh(){
  if(closed||!host.isConnected){observer?.disconnect();return;}
  if(!document.hidden&&inView){
   try{
    const rows=await workspaceRpc('mm_port_vin_read',{p_from:from,p_to:to,p_totals:true});
    if(closed||!host.isConnected)return;
    const cols=['total','remaining','moving','done'],sum=Object.fromEntries(cols.map(k=>[k,rows.reduce((n,r)=>n+Number(r[k]),0)]));
    const cells=r=>cols.map(k=>'<td>'+nf(r[k])+'</td>').join('');
    body.innerHTML='<div class="table-scroll"><table class="data"><thead><tr><th>출발지 → 도착지</th><th>총 대수</th><th>상차 대기</th><th>운송 중</th><th>도착 완료</th></tr></thead><tbody><tr><th>전체</th>'+cells(sum)+'</tr>'+rows.map(r=>'<tr><td>'+esc(r.origin)+' → '+esc(r.destination)+'</td>'+cells(r)+'</tr>').join('')+'</tbody></table></div>';
    interval=5000;status.textContent='VIN 등록 차량 기준 · '+new Date().toLocaleTimeString('ko-KR')+' 조회 · 5초마다 갱신';
   }catch(e){interval=Math.min(60000,interval*2);if(!closed)status.textContent='갱신 지연 · '+e.message+' · '+interval/1000+'초 후 재조회';}
  }
  if(!closed&&host.isConnected)timer=setTimeout(refresh,interval);else observer?.disconnect();
 }
 const observer=globalThis.IntersectionObserver?new IntersectionObserver(entries=>{inView=entries[0].isIntersecting;}):null;
 observer?.observe(host);refresh();
 return ()=>{closed=true;clearTimeout(timer);observer?.disconnect();};
}

