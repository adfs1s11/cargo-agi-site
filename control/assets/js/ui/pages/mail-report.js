import {esc} from '../../core/utils.js';
import {mailTags,mailTag} from '../../core/mail-tags.js';

const when=t=>t?new Date(Date.parse(t)+32400000).toISOString().slice(0,16).replace('T',' '):'시각 미확인';
const key=x=>JSON.stringify([x.id,x.day,x.vin]);
const actions={match:'배차 연결',ack:'메일 확인',release:'보류 해제',share:'관리자 반영',unshare:'공유 종료',edit:'반영 수정',normal:'정상 배차 가능',review:'추가 확인 필요'};
const sources={personal:'본인 전용',company:'공용',board:'배차판'};
const count=(list,fn)=>new Set(list.map(fn).filter(Boolean)).size;
const tags=arr=>arr.map(t=>'<span class="mr-chip">'+esc(t)+'</span>').join(' ');
const names=['긴급','주의','확인 완료','과거 기록'];
const levels=['stop','warn','ok','past'];
const risk=n=>'<span class="mr-level mr-'+levels[n]+'">'+names[n]+'</span>';
function groupRows(data){
 const map=new Map(),current=new Map(data.orders.map(o=>[key(o),o]));
 for(const e of data.rows){
  const k=key(e);
  if(!map.has(k))map.set(k,{vin:e.vin,day:e.day,order:current.get(k),history:[]});
  map.get(k).history.push(e);
 }
 return [...map.values()].map(g=>{
  const {order:o,history:h}=g,items=o?.items||[],held=items.some(i=>i.held);
  g.active=!!items.length;
  g.level=held?0:!g.active?3:o.verdict==='normal'?2:1;
  g.brand=o?.brand||h.find(e=>e.brand)?.brand||'브랜드 미확인';
  g.tags=mailTags(g.active?items:h.filter(e=>e.op!=='ack'));
  g.judge=o?.verdict==='normal'?'정상 배차 가능':o?.verdict==='review'?'추가 확인 필요':o?.recheck?'재확인 필요':'판단 대기';
  g.issue=held?'문자 중지 · '+g.judge:!g.active?'과거 연결 이력':g.judge;
  g.advice=held?'취소·연기 여부 대조 후 관리자가 보류 유지 또는 해제':!g.active?'최초 연결 기록과 최신 배차 구분':g.level===2?'새 변경 시 재확인':
   g.tags.includes('#일정변경')?'운송일·도착 시각 및 선행 회전 확인':g.tags.includes('#긴급추가')?'추가 물량과 기사 배정·상차 여력 확인':
   g.tags.some(t=>t.includes('도착지'))?'하차지와 현장 담당자 확인':'출발 전 메일 요약과 현재 배차 대조';
  g.search=[g.vin,g.day,g.brand,o?.driver,o?.destination,o?.truck,g.issue,...g.tags,...items.map(i=>i.summary),...h.flatMap(e=>[e.actor,e.summary,actions[e.op],mailTag(e)])].join(' ').toLowerCase();
  return g;
 }).sort((a,b)=>a.level-b.level||a.day.localeCompare(b.day)||a.vin.localeCompare(b.vin));
}
function timeline(g){
 return '<details class="mr-log"><summary>이력 '+g.history.length+'건 · 최근 '+when(g.history[0].at).slice(5)+'</summary><ol>'+g.history.map(e=>
  '<li><time>'+when(e.at)+'</time> <b>'+esc(actions[e.op]||'확인')+'</b> '+esc([sources[e.src],e.actor].filter(Boolean).join(' · '))+
  (e.received?'<small>메일 수신 '+when(e.received)+'</small>':'')+
  (e.summary?'<div>'+(e.op==='ack'?'':tags([mailTag(e)]))+' '+esc(e.summary)+'</div>':'')+'</li>').join('')+'</ol></details>';
}
function card(g){
 const o=g.order||{},route=[o.driver,o.truck,o.turn?o.turn+'회전':'',o.destination].filter(Boolean);
 const jump='#/board?view=manage&date='+encodeURIComponent(g.day)+'&from='+encodeURIComponent(g.day)+'&q='+encodeURIComponent(g.vin);
 return '<article class="mr-entry"><div><div class="mr-line">'+risk(g.level)+' <b>'+esc(g.brand)+'</b> '+tags(g.tags)+'</div>'+
 '<div class="mr-line"><b>'+esc(g.vin)+'</b> <span>운송 '+esc(g.day)+'</span></div>'+
 (route.length?'<div class="mr-dim">현재 배차 · '+esc(route.join(' · '))+'</div>':'')+
 (g.active?'<p>'+esc([...new Set(o.items.map(i=>i.summary).filter(Boolean))].slice(0,2).join(' / '))+'</p>':'')+
 timeline(g)+'</div><div><strong>'+esc(g.issue)+'</strong>'+
 (o.checkedAt?'<small>'+esc(o.actor||'담당자')+' · '+when(o.checkedAt)+'</small>':'')+
 '<p>'+esc(g.advice)+'</p>'+(g.active?'<a class="btn btn-sm btn-outline" href="'+esc(jump)+'">배차 확인 →</a>':'')+'</div></article>';
}
export function showReport(host,data,range,search){
 const all=groupRows(data);
 let limit=30,level='all';
 const tabs=['전체','보류','확인 필요','확인 완료','과거 기록'];
 host.innerHTML='<section class="card card-pad mr-report"><div class="mr-top"><div><h3>배차 특이사항 보고서</h3><p>기록 기간 '+esc(range.since.replace('T',' '))+' ~ '+esc(range.until.replace('T',' '))+' · 종료 시각 직전까지</p><small>자료 기준 '+when(data.at)+' 한국시간 · 배차에 연결된 메일과 담당자 처리 기록</small></div></div>'+
 '<div class="mr-totals"></div><div class="mr-overview"></div><div class="mr-line mr-filters"></div><div class="mr-list"></div></section>';
 const $=s=>host.querySelector('.mr-'+s);
 function draw(){
  const words=search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const pool=all.filter(g=>words.every(w=>g.search.includes(w)));
  const groups=[pool,...names.map((_,i)=>pool.filter(g=>g.level===i))];
  const list=level==='all'?pool:groups[level];
  const active=pool.filter(g=>g.active),hist=pool.flatMap(g=>g.history);
  const tally=new Map();
  for(const g of active)for(const t of g.tags)tally.set(t,(tally.get(t)||0)+1);
  const focus=[...tally].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'ko')).map(([t,n])=>t+' '+n+'건');
  const dates=new Map();
  for(const g of active)dates.set(g.day,(dates.get(g.day)||0)+1);
  const multi=active.filter(g=>parseInt(g.order.turn,10)>1).length;
  const cleared=groups[3].length;
  const overall=pool.length?risk(pool[0].level):'';
  const metric=(label,v)=>'<div><small>'+label+'</small><strong>'+v.toLocaleString('ko-KR')+'</strong></div>';
  $('totals').innerHTML=metric('연결·조치 메일',count(hist,x=>x.flag))+metric('처리 이력',hist.length)+metric('배차 건수',pool.length)+metric('문자 보류',groups[1].length)+metric('확인 필요',groups[2].length);
  $('overview').innerHTML=pool.length?'<div class="mr-line">'+overall+' <b>'+(groups[1].length?'관리자 보류 검토 우선':groups[2].length?'출발 전 배차 확인 필요':cleared?'현재 연결 건 확인 완료':'이전 연결 이력만 있음')+'</b></div>'+
  (focus.length?'<div class="mr-line mr-focus"><strong>핵심 태그</strong>'+tags(focus)+'</div>':'')+
  '<p>현재 연결 '+active.length+'건 중 정상 판단·보류 없음 '+cleared+'건 · 기사명 기준 '+count(active,g=>g.order.driver)+'명 · 운송차량 '+count(active,g=>g.order.truck)+'대 · 도착지 '+count(active,g=>g.order.destination)+'곳</p>'+
  (dates.size?'<p>운송일별 건수　'+[...dates].sort().map(([day,n])=>esc(day)+' '+n+'건').join('　')+'</p>':'')+
  (multi?'<p>2회전 이상 '+multi+'건 · 선행 일정과 적재 여력을 확인하세요.</p>':'')+
  '<small>위험도와 조치는 현재 배차 기준의 권고입니다. 메일 확인이나 정상 판단만으로 문자 보류가 풀리지 않습니다.</small>':
  '<p>'+(words.length?'검색 결과가 없습니다.':'선택한 기간에 배차와 연결된 처리 이력이 없습니다.')+'</p>';
  $('filters').innerHTML=tabs.map((t,i)=>'<button type="button" class="btn btn-sm '+(list===groups[i]?'btn-primary':'btn-outline')+'" data-level="'+i+'" aria-pressed="'+(list===groups[i])+'">'+t+' '+groups[i].length+'</button>').join('');
  $('list').innerHTML=list.slice(0,limit).map(card).join('')+(list.length>limit?'<button type="button" class="btn btn-outline" data-next>더 보기 · '+(list.length-limit)+'건 남음</button>':list.length||!pool.length?'':'<p>이 조건에 해당하는 배차가 없습니다.</p>');
 }
 $('filters').onclick=e=>{const b=e.target.closest('[data-level]');if(b){level=Number(b.dataset.level)||'all';limit=30;draw();}};
 $('list').onclick=e=>{if(e.target.closest('[data-next]')){limit+=30;draw();}};
 search.oninput=()=>{level='all';limit=30;draw();};
 draw();
}
export function period(hours=168){
 const end=Math.floor(Date.now()/60000)*60000+60000;
 const local=t=>when(new Date(t).toISOString()).replace(' ','T');
 return {since:local(end-hours*3600000),until:local(end)};
}
