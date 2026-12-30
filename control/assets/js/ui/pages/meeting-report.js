import {comparePeriod,populated} from './annual-plan.js';
import {units} from './profit-form.js';
import {sheet,months} from './profit-model.js';
import {esc} from '../../core/utils.js';
import {periodTotals} from './simulation-meeting.js';

// Physical order in the supplied template. The GM tables on slide 3 have reversed XML order.
const layout=[
 [[37,'운송사업부 계'],[8,'수입차 계']],
 [[3,'수입차(평택)'],[4,'수입차(테슬라)'],[2,'수입차(화성-MBK)']],
 [[14,'렌터카'],[36,'GM 계'],[31,'GM창원']],
 [[32,'GM평택'],[35,'GM부평']],
 [[18,'KG'],[22,'보세운송-트럭,컨테이너'],[40,'보세운송-일진']],
 [[24,'포워딩']]
];
const subjects=layout.flat(),extra=units.flatMap((name,i)=>subjects.some(([id])=>id===i)||name.includes('공란')?[]:[[i,name]]);
const option=([id,name])=>'<option value="'+id+'">'+esc(name)+'</option>';
export const meetingOptions='<option value="-1">전 부서 · 6장</option><optgroup label="회의자료 부서">'+subjects.map(option).join('')+'</optgroup><optgroup label="기타 부서">'+extra.map(option).join('')+'</optgroup>';
const metrics=[5,16,34,36,64],labels=['매출액','매출원가','매출총이익','판매관리비','영업이익'];
const span=ms=>ms.length===1?ms[0]+'월':ms.at(-1)-ms[0]+1===ms.length?ms[0]+'~'+ms.at(-1)+'월':ms.length+'개월';
// Round a period only once. Halfway values, including losses, round away from zero.
function nearest(x){
 const n=Math.abs(x),floor=Math.floor(n);
 return Math.sign(x)*(floor+Number(n-floor>=.5-Number.EPSILON*n*4))||0;
}
export function displayAmounts(data,method){
 const values=Object.fromEntries(metrics.map(r=>[r,data[r]==null?null:nearest(data[r]/1e6)]));
 if(method==='table'){
  if(values[5]!=null&&values[16]!=null)values[34]=values[5]-values[16];
  if(values[34]!=null&&values[36]!=null)values[64]=values[34]-values[36];
 }
 return values;
}
const amount=(n,delta=false)=>n==null?'—':(delta&&n>0?'+':'')+n.toLocaleString('ko-KR');
function rowsFor(book,y,mode,q,iljin,estimated,[key,name],method){
 const id=key===40?iljin:key;
 const planId=key===40&&book[y]?.plan?.[[40,1,6]]!=null?40:id;
 const end=q?3*q:12,period=months.slice(q?end-3:0,end),cum=months.slice(0,end);
 const part=comparePeriod(book,y,id,period,mode,planId),year=comparePeriod(book,y,id,cum,mode,planId);
 const ms=part.included.length?part.included:period,ys=year.included.length?year.included:cum;
 const a=part.fullPlan?part.plan:{},b=part.actual,c=year.fullPlan?year.plan:{},d=year.actual;
 const e=ys.every(m=>populated(sheet(book,y-1,'actual',id,[m])))?sheet(book,y-1,'actual',id,ys):{};
 const annual=months.every(m=>populated(sheet(book,y,'plan',planId,[m])))?sheet(book,y,'plan',planId):{};
 const what=which=>mode==='forecast'?'예상':which.some(m=>estimated.includes(m))?'전망':'실적';
 const header=['구분',y+' 계획(A)\n'+span(ms),y+' '+what(part.included)+'(B)\n'+span(ms),(q?'분기':'연간')+' 증감\nB-A','계획누계(C)\n'+span(ys),what(year.included)+'누계(D)\n'+span(ys),'누계 증감\nD-C',(y-1)+' 실적(E)\n'+span(ys),'전년 대비\nD-E'];
 const [A,B,C,D,E]=[a,b,c,d,e].map(data=>displayAmounts(data,method));
 const rows=metrics.map((r,i)=>{
  const diff=(x,z)=>x[r]==null||z[r]==null?null:x[r]-z[r];
  const values=[A[r],B[r],diff(B,A),C[r],D[r],diff(D,C),E[r],diff(D,E)];
  return [labels[i]+(r===64?'\n(이익률)':''),...values.map((v,j)=>{
   const rate=[a,b,null,c,d,null,e][j]?.[65];
   return amount(v,[2,5,7].includes(j))+(r===64&&v!=null&&rate!=null?'\n('+(nearest(1000*rate)/10).toFixed(1)+'%)':'');
  })];
 });
 const summary=(title,data)=>{
  const shown=displayAmounts(data,method);
  return title+'   '+metrics.map((r,i)=>labels[i]+' '+amount(shown[r])).join('    ');
 };
 const line=summary('연간 계획',annual);
 const partial=q&&part.included.length>0&&part.included.length<period.length;
 const quarter=partial?summary(q+'분기 계획',period.every(m=>populated(sheet(book,y,'plan',planId,[m])))?part.full:{}):'';
 return {key,name,line,quarter,cells:[header,...rows]};
}
export function meetingDeck(book,y,mode,q,iljin=-1,est=[],unit=-1,method='table'){
 const selected=[...subjects,...extra].find(([id])=>id===unit);
 const estimated=mode==='actual'?est.filter(m=>!q||m<=q*3):[];
 const sources=[y-1,y].filter(n=>n!==y||mode==='actual').map(n=>book[n]?.statement?n+' '+(book[n].statementSource||'손익표'):book[n]?.journal?n+' 전표 기준(배부 전)':'').filter(Boolean);
 if(estimated.length)sources.push(estimated.join('·')+'월 추정(직전 2개월 평균)');
 const table=method==='table';
 sources.push(table?'이익·증감은 표시액 기준':'이익은 원금액 반올림 · 증감은 표시액 기준');
 const pages=(selected?[[selected]]:layout).map(group=>group.map(subject=>rowsFor(book,y,mode,q,iljin,estimated,subject,method)));
 const basis=book[y]?.planLabel;
 const title='■ M&M통운㈜  '+y+'년 '+(q?q+'분기':'연간')+' '+(mode==='forecast'?'예상':'실적')+'회의 - 운송사업부'+(basis?'  ·  '+basis:'');
 return {title,method,note:sources.join(' · '),pages,scope:selected?.[1]||'전 부서'};
}
export function simulationDeck(snapshot,q=0,unit=-1,method='table',iljin=snapshot.iljin??-1){
 const selected=[...subjects,...extra].find(([id])=>id===unit);
 const period=q?months.slice(3*q-3,3*q):months;
 const breakdown=q?[...period.map(m=>[m]),months.slice(0,3*q)]:[0,3,6,9].map(i=>months.slice(i,i+3));
 const periods=q?[...period.map(m=>m+'월'),'누계']:['1분기','2분기','3분기','4분기'];
 const label=q?q+'분기':'연간';
 const pages=(selected?[[selected]]:layout).map(group=>group.map(([key,name])=>{
  const id=key===40?iljin:key,row=snapshot.departments[id];
  const data=[periodTotals(row,period,true),periodTotals(row,period),...breakdown.map(ms=>periodTotals(row,ms))];
  const shown=data.map(v=>displayAmounts(v||{},method)),annual=displayAmounts(row?.plan||{},method);
  const header=['구분','2026 기준\n'+label,'2027 계획\n'+label,'증감','증감률',...periods];
  const rows=metrics.map((k,i)=>{
   const value=j=>amount(shown[j][k])+(k===64&&data[j]?.[65]!=null?'\n('+(nearest(data[j][65]*1000)/10).toFixed(1)+'%)':'');
   const diff=shown[0][k]==null||shown[1][k]==null?null:shown[1][k]-shown[0][k];
   const change=data[0]?.[k]>0&&data[1]?((data[1][k]/data[0][k]-1)*100).toFixed(1)+'%':'—';
   return [labels[i]+(k===64?'\n(이익률)':''),value(0),value(1),amount(diff,true),change,...[2,3,4,5].map(value)];
  });
  const line=!row?'연결 자료 없음':'연간 계획   '+metrics.map((k,i)=>labels[i]+' '+amount(annual[k])).join('    ');
  return {key,unit:id,name,line,quarter:'',cells:[header,...rows]};
 }));
 const hint=snapshot.legacy?'기존 비교표의 부서별 금액은 연간 업무 합계입니다. 월·분기 수치는 운송사업부 전체만 제공됩니다.':'2026 기준은 1~11월 실적과 10·11월 평균으로 추정한 12월입니다. 증감률은 양수인 기준 금액에서 계산합니다.';
 const showIljin=pages.flat().some(t=>t.key===40);
 const basis=showIljin&&snapshot.departments[iljin]?' 일진 표에는 선택한 부서의 전체 금액을 표시합니다. 사업부 합계에는 한 번만 포함됩니다.':'';
 const link=showIljin?' · 일진 '+(units[iljin]?units[iljin]+' 기준':'미연결'):'';
 const note=snapshot.origin+' · '+(snapshot.legacy?'부서별 연간 합계 · 분기별은 사업부 계만':'2026년 12월은 10·11월 평균')+' · '+(method==='table'?'표시액 기준':'원금액 반올림')+link;
 return {iljin,title:'■ M&M통운㈜  2027년 '+label+' 사업계획 시뮬레이션',note,hint:hint+basis,method,pages,scope:selected?.[1]||'전 부서'};
}
function tableHtml(t){
 const tr=(row,i)=>'<tr>'+row.map((s,j)=>{
  const tag=i&&j?'td':'th',scope=j?'col':'row';
  return '<'+tag+(tag==='th'?' scope="'+scope+'"':'')+'>'+esc(s).replaceAll('\n','<br>')+'</'+tag+'>';
 }).join('')+'</tr>';
 return '<section class="mt-block"><div class="mt-band'+(t.quarter?' mt-partial':'')+'"><strong>'+esc(t.name)+'</strong><span>단위  백만원</span><div>'+(t.quarter?esc(t.quarter)+'<br>':'')+esc(t.line)+'</div></div>'+
  '<table aria-label="'+esc(t.name)+'"><thead>'+tr(t.cells[0],0)+'</thead><tbody>'+t.cells.slice(1).map((r,i)=>tr(r,i+1)).join('')+'</tbody></table></section>';
}
export function meetingPreview(host){
 let index=0,zoom=1,continuous=false;
 const get=s=>host.querySelector(s);
 function page(n,move=true){
  const nodes=host.querySelectorAll('.mt-sheet');
  index=Math.max(0,Math.min(n,nodes.length-1));
  nodes.forEach((el,i)=>el.classList.toggle('mt-current',i===index));
  host.querySelectorAll('[data-page]').forEach((el,i)=>el.setAttribute('aria-current',String(i===index)));
  get('[data-count]').textContent=(index+1)+' / '+nodes.length;
  get('[data-prev]').disabled=!index;get('[data-next]').disabled=index===nodes.length-1;
  if(continuous&&move)nodes[index]?.scrollIntoView({block:'start'});
 }
 function zoomTo(z){
  zoom=Math.min(1.5,Math.max(.75,z));
  get('.mt-paper').style.setProperty('--mt-zoom',String(zoom));
  get('[data-scale]').textContent=Math.round(zoom*100)+'%';
  get('[data-plus]').disabled=zoom>=1.5;get('[data-minus]').disabled=zoom<=.75;
 }
 return function render(deck,notice){
  if(!deck){host.innerHTML='<p role="status">'+esc(notice)+'</p>';return;}
  const counts=deck.pages.flat();
  host.innerHTML='<div class="mt-toolbar"><div><b>'+esc(deck.scope)+' · '+counts.length+'개 표</b><span>'+esc(notice)+'</span></div>'+
    '<div class="mt-buttons"><button data-prev aria-label="이전 장">‹</button><b data-count aria-live="polite"></b><button data-next aria-label="다음 장">›</button>'+
    '<button data-minus aria-label="축소">−</button><button data-scale title="원래 크기"></button><button data-plus aria-label="확대">+</button>'+
    '<button data-flow aria-pressed="'+continuous+'">연속 보기</button></div></div>'+
    '<div class="mt-layout"><nav class="mt-index pf-settings" aria-label="회의자료 페이지">'+deck.pages.map((tables,i)=>
     '<button data-page="'+i+'"><b>'+String(i+1).padStart(2,'0')+'</b><span>'+tables.map(t=>esc(t.name)).join('<br>')+'</span></button>').join('')+
    '<p>'+esc(deck.hint||'표의 계획과 전년 실적은 집계된 월에 맞춥니다. 상단 연간 계획은 12개월 전체입니다. 미입력은 — 로 표시합니다.')+'</p><p>'+ (deck.method==='table'?'표시한 매출액에서 원가와 판관비를 차례로 뺍니다.':'이익은 원 단위 손익을 백만원으로 반올림합니다. 표시액의 차감 결과와 다를 수 있습니다.')+' 증감은 표에 보이는 금액의 차이입니다. 이익률은 원금액으로 계산합니다.</p></nav>'+
    '<div class="mt-scroll"><div class="mt-paper">'+deck.pages.map((tables,i)=>
     '<article class="mt-sheet" aria-label="'+(i+1)+'장"><div class="mt-title"><b>'+esc(deck.title)+'</b><div>'+esc(deck.note)+'</div></div><div class="mt-frame">'+tables.map(tableHtml).join('')+'</div></article>').join('')+'</div></div></div>';
  const flow=get('[data-flow]');
  get('.mt-paper').classList.toggle('mt-continuous',continuous);
  flow.onclick=()=>{
   continuous=!continuous;flow.setAttribute('aria-pressed',String(continuous));
   get('.mt-paper').classList.toggle('mt-continuous',continuous);
   page(index);
  };
  for(const el of host.querySelectorAll('[data-page]'))el.onclick=()=>page(+el.dataset.page);
  get('[data-prev]').onclick=()=>page(index-1);get('[data-next]').onclick=()=>page(index+1);
  get('[data-minus]').onclick=()=>zoomTo(zoom-.25);get('[data-plus]').onclick=()=>zoomTo(zoom+.25);
  get('[data-scale]').onclick=()=>zoomTo(1);
  zoomTo(zoom);page(index,false);
 };
}
