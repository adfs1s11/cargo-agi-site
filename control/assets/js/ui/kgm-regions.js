import {matchMany} from '../core/multi-search.js';
import {workspaceRpc} from '../core/supabase-session.js';
import {esc,exportXlsx,todayStr} from '../core/utils.js';
import {listOrder} from './column-order.js';

const zones=['수도권','경상권','호남','기타'];
const headings=['KGM 도착지 코드','KGM 적용 권역','출발 구분','원래 권역','코드 순번'];
const values=r=>[r.code,r.zone,r.external?'외부 출발':'KGM 공장',r.source||'이동·회수',r.seq??''];
const size=50;

export function mountKgmRegions(panel){
 panel.innerHTML=`<h2>KGM 전용 도착 전환표</h2>
 <p>공장 출발은 KGM 도착지 코드로 분류합니다. <b>충청·강원은 수도권</b>에, <b>제주는 호남</b>에 포함합니다.</p>
 <p>외부에서 출발한 이동·회수는 도착지에 관계없이 <b>기타</b>로 분류합니다. 코드를 확인할 수 없으면 분류를 보류합니다.</p>
 <div class="row layout-gap-8px-19678f">
 <input type="search" class="input" data-ui-layout="layout-max-width-390px-24332f" aria-label="KGM 코드 검색" placeholder="도착지 코드·원래 권역 검색">
 <button class="btn" data-read>새로고침</button><button class="btn" data-xlsx disabled>조회 결과 다운로드</button></div>
 <p class="small muted" role="status"></p><div class="row layout-gap-8px-19678f" data-zones aria-label="KGM 적용 권역"></div>
 <p class="small muted">KGM 기준표와 운송 이력에 등록된 코드 수입니다.</p>
 <div class="scroll-x"><table class="data"><thead><tr>${headings.map(h=>'<th>'+h+'</th>').join('')}</tr></thead><tbody></tbody></table></div>
 <div class="row layout-gap-12px-c32df1"><button class="btn" data-prev>이전</button><span data-page></span><button class="btn" data-next>다음</button></div>`;
 const $=s=>panel.querySelector(s),body=$('tbody'),search=$('input'),status=$('[role=status]'),order=listOrder();
 const prev=$('[data-prev]'),next=$('[data-next]'),read=$('[data-read]'),xlsx=$('[data-xlsx]');
 let rows=[],filtered=[],zone='',page=0,loading=false,ready=false;
 function draw(){
  const searched=rows.filter(r=>matchMany(values(r).join(' '),search.value.replaceAll('->','→')));
  filtered=order.rows(searched.filter(r=>!zone||r.zone===zone),values);
  const pages=Math.max(1,Math.ceil(filtered.length/size));
  page=Math.min(page,pages-1);
  $('[data-zones]').innerHTML=['',...zones].map(z=>{
   const count=z?searched.filter(r=>r.zone===z).length:searched.length;
   return `<button type="button" class="btn ${zone===z?'btn-primary':''}" data-zone="${z}" aria-pressed="${zone===z}">${z||'전체'} ${count}</button>`;
  }).join('');
  body.innerHTML=filtered.slice(page*size,page*size+size).map(r=>`<tr><td><b>${esc(r.code)}</b></td><td><span class="badge ${r.external?'amber':'green'}">${esc(r.zone)}</span></td><td>${r.external?'외부 출발':'KGM 공장'}</td><td>${esc(r.source||'이동·회수')}</td><td>${r.seq??'—'}</td></tr>`).join('')||
   '<tr><td colspan="5">'+(loading?'코드를 조회하고 있습니다.':ready?'검색 조건에 맞는 코드가 없습니다.':'전환표를 불러오지 못했습니다.')+'</td></tr>';
  order.bind(body,()=>{page=0;draw();});
  prev.disabled=!page;next.disabled=page+1>=pages;xlsx.disabled=!filtered.length;
  $('[data-page]').textContent=ready?`${page+1} / ${pages} 페이지 · 검색 ${filtered.length}개`:'';
  $('[data-zones]').hidden=!ready;
 }
 async function load(){
  if(loading||!panel.isConnected)return;
  read.disabled=loading=true;ready=false;rows=[];page=0;status.textContent='KGM 기준표 조회 중…';draw();
  try{
   const data=await workspaceRpc('mm_kgm_destination_codes',{}, {timeoutMs:15000});
   if(!panel.isConnected)return;
   if(!Array.isArray(data)||!data.length||data.some(r=>!r||typeof r.code!=='string'||!r.code||!zones.includes(r.zone)||
    typeof r.external!=='boolean'||(r.external?r.zone!=='기타'||r.seq!=null:!Number.isInteger(r.seq)||r.seq<1)))throw Error('invalid');
   ready=true;rows=data;
   const n=rows.filter(r=>r.external).length;
   status.textContent=`공장 출발 ${rows.length-n}개 · 외부 출발 ${n}개`;
  }catch(e){
   status.textContent=e?.code==='42501'||[401,403].includes(e?.status)?'로그인 및 KGM 업무 권한을 확인하세요.':'KGM 기준표 조회 실패 · 새로고침으로 다시 시도하세요.';
  }finally{read.disabled=loading=false;if(panel.isConnected)draw();}
 }
 search.oninput=()=>{page=0;draw();};
 $('[data-zones]').onclick=e=>{const btn=e.target.closest('[data-zone]');if(btn){zone=btn.dataset.zone;page=0;draw();}};
 prev.onclick=()=>{if(page){page--;draw();}};
 next.onclick=()=>{page++;draw();};
 xlsx.onclick=()=>{if(filtered.length)exportXlsx({'KGM 도착 전환표':[headings,...filtered.map(values)]},`KGM_도착전환표_${todayStr()}.xlsx`);};
 read.onclick=load;
 return ()=>{if(!ready)load();};
}
